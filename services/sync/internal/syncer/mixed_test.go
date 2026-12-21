package syncer

import (
	"context"
	"database/sql"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"
)

type mixedFeed struct{ id string }

func (f mixedFeed) Fetch(ctx context.Context, token, cursor string) (Page, error) {
	if token == "mix-0" {
		time.Sleep(5 * time.Millisecond)
	}
	return Page{Accounts: []Account{account()}, Added: []Transaction{txEntry(f.id, "1.25")}, NextCursor: f.id}, nil
}

// Kill a process inside a provider call. Eight other users keep receiving
// duplicate deliveries at fixed deadlines while the ninth lease ages out.
func TestMixedRecovery(t *testing.T) {
	mode := os.Getenv("MF_MIXED")
	if mode != "short" && mode != "wall" {
		t.Skip("disposable mixed PostgreSQL exercise")
	}
	seconds := 150
	if mode == "wall" {
		seconds = 7200
	}
	key := []byte(strings.Repeat("a", 32))
	duration := time.Duration(seconds) * time.Second
	ctx, cancel := context.WithTimeout(context.Background(), duration+60*time.Second)
	defer cancel()
	if path := os.Getenv("MF_MIX_SIGNAL"); path != "" {
		db, err := sql.Open("postgres", os.Getenv("TEST_DATABASE_URL"))
		if err != nil {
			t.Fatal(err)
		}
		defer db.Close()
		child := Service{DB: db, Key: key, Provider: &fake{fn: func(string, int) (Page, error) {
			if err := os.WriteFile(path, []byte("claimed"), 0600); err != nil {
				return Page{}, err
			}
			<-ctx.Done()
			return Page{}, ctx.Err()
		}}}
		t.Fatal("worker returned before kill", child.RecoverOne(ctx))
	}
	db := integrationDB(t)
	db.SetMaxOpenConns(6)
	var items [9]burstItem
	for i := range items {
		name := fmt.Sprintf("mix-%d", i)
		it := &items[i]
		if err := db.QueryRow("INSERT INTO users(email,password_hash) VALUES($1,'test') RETURNING id", name+"@example.test").Scan(&it.User); err != nil {
			t.Fatal(err)
		}
		if err := db.QueryRow("INSERT INTO plaid_items(user_id,plaid_item_id,institution_name,access_token_encrypted) VALUES($1,$2,'test',$3) RETURNING id", it.User, name, encryptTest(t, key, name)).Scan(&it.Item); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec("INSERT INTO sync_state(item_id,cursor,requested) VALUES($1,'persisted',$2)", it.Item, i == 8); err != nil {
			t.Fatal(err)
		}
	}
	signal := filepath.Join(t.TempDir(), "claimed")
	startup, stop := context.WithTimeout(ctx, 20*time.Second)
	defer stop()
	proc := exec.CommandContext(startup, os.Args[0], "-test.run=^TestMixedRecovery$")
	proc.Env = append(os.Environ(), "MF_MIX_SIGNAL="+signal)
	proc.Stderr = os.Stderr
	if err := proc.Start(); err != nil {
		t.Fatal(err)
	}
	if err := waitForFile(startup, signal); err != nil {
		stop()
		_ = proc.Wait()
		t.Fatal(err)
	}
	if err := proc.Process.Kill(); err != nil {
		t.Fatal(err)
	}
	if err := proc.Wait(); err == nil {
		t.Fatal("worker exited normally")
	}
	var lease float64
	if err := db.QueryRow("SELECT extract(epoch FROM lease_until-clock_timestamp()) FROM sync_state WHERE item_id=$1", items[8].Item).Scan(&lease); err != nil || lease <= 0 || lease > 120 {
		t.Fatal(err, lease)
	}
	start := time.Now()
	const rate = 8
	count := rate * seconds
	latency, age := make([]int64, count), make([]int64, count)
	queues := [4]chan int{}
	owner := func(i int) int {
		if i%2 == 0 {
			return 0
		}
		return 1 + (i/2)%7
	}
	due := func(i int) time.Time { return start.Add(time.Duration(i) * time.Second / rate) }
	var wg sync.WaitGroup
	for lane := range queues {
		q := make(chan int, rate*10)
		queues[lane] = q
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := range q {
				// The second half repeats every first-half transaction in order.
				k := i % (count / 2)
				it := items[owner(k)]
				age[i] = time.Since(due(i)).Microseconds()
				svc := Service{DB: db, Key: key, Provider: mixedFeed{fmt.Sprintf("mixed-%d", k)}}
				if _, err := svc.Sync(ctx, it.Item, it.User); err != nil {
					t.Error(i, err)
				}
				latency[i] = time.Since(due(i)).Microseconds()
			}
		}()
	}
	wg.Add(1)
	var recovery time.Duration
	go func() {
		defer wg.Done()
		time.Sleep(time.Duration(lease*1e9) + 150*time.Millisecond)
		// A dedicated retry uses the crashed account's original owner.
		s := Service{DB: db, Key: key, Provider: mixedFeed{"recovered"}}
		if _, err := s.claim(ctx, items[8].Item, items[8].User); err != nil {
			t.Error(err)
		}
		recovery = time.Since(start)
	}()
	for i := 0; i < count; i++ {
		time.Sleep(time.Until(due(i)))
		select {
		case queues[owner(i%(count/2))%4] <- i:
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		}
		if (i+1)%(rate*60) == 0 {
			t.Logf("progress deliveries=%d elapsed=%.2f", i+1, time.Since(start).Seconds())
		}
	}
	for _, q := range queues {
		close(q)
	}
	wg.Wait()
	time.Sleep(time.Until(start.Add(duration)))
	rows, err := db.QueryContext(ctx, "SELECT item_id,user_id,plaid_transaction_id FROM transactions WHERE amount=-1.25 AND removed_at IS NULL")
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	want := map[string]burstItem{"recovered": items[8]}
	for i := 0; i < count/2; i++ {
		want[fmt.Sprintf("mixed-%d", i)] = items[owner(i)]
	}
	for rows.Next() {
		var got burstItem
		var id string
		if err := rows.Scan(&got.Item, &got.User, &id); err != nil {
			t.Fatal(err)
		}
		if it, ok := want[id]; !ok || it != got {
			t.Fatal("unexpected owner or duplicate", id)
		}
		delete(want, id)
	}
	if rows.Err() != nil || len(want) != 0 {
		t.Fatal(rows.Err(), len(want))
	}
	var total, events, pending int
	err = db.QueryRowContext(ctx, "SELECT (SELECT count(*) FROM transactions),(SELECT count(*) FROM ledger_changes),(SELECT count(*) FROM sync_state WHERE requested OR lease_until IS NOT NULL OR failures>0)").Scan(&total, &events, &pending)
	if err != nil || total != count/2+1 || events != total || pending != 0 || db.Stats().InUse != 0 || recovery < time.Duration(lease*1e9) || t.Failed() {
		t.Fatal(err, total, events, pending, recovery)
	}
	for _, v := range [][]int64{latency, age} {
		sort.Slice(v, func(i, j int) bool { return v[i] < v[j] })
	}
	t.Logf("MIXED elapsed_s=%.2f deliveries=%d rate=%d accounts=9 rows=%d changes=%d pending=%d recovery_s=%.2f p95_us=%d p99_us=%d queue_p99_us=%d queue_max_us=%d", time.Since(start).Seconds(), count, rate, total, events, pending, recovery.Seconds(), latency[(95*count-1)/100], latency[(99*count-1)/100], age[(99*count-1)/100], age[count-1])
}
