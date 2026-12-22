package syncer

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"sort"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestFairQueue(t *testing.T) {
	q := NewFairQueue[int, int](4)
	for _, v := range []int{11, 12, 21, 13} {
		if !q.Offer(v/10, v) {
			t.Fatal("early backpressure")
		}
	}
	_, first, _ := q.Next()
	if first != 11 || q.Offer(3, 31) {
		t.Fatal("running work must reserve its slot")
	}
	q.Release(1)
	if !q.Offer(3, 31) {
		t.Fatal("slot was not returned")
	}
	for _, v := range []int{21, 12, 31} {
		k, n, ok := q.Next()
		if !ok || n != v || k != v/10 {
			t.Fatal(k, n, ok)
		}
	}
	if _, _, ok := q.Next(); ok {
		t.Fatal("overlap")
	}
	q.Release(1)
	if _, n, _ := q.Next(); n != 13 {
		t.Fatal(n)
	}
}

type delivery struct {
	ID, Owner, Retries int
	Item               burstItem
	Failure            string
}
type delayedFeed struct{ delivery }

func (f delayedFeed) Fetch(ctx context.Context, token, cursor string) (Page, error) {
	n, err := strconv.Atoi(cursor)
	if err != nil {
		return Page{}, err
	}
	if f.ID == 0 {
		select {
		case <-ctx.Done():
			return Page{}, ctx.Err()
		case <-time.After(80 * time.Millisecond):
		}
	}
	page, err := (burstProvider{f.ID, f.Owner == 0}).Fetch(ctx, token, cursor)
	page.NextCursor = strconv.Itoa(n + 1)
	return page, err
}

// Each child owns a two-connection pool. Only the parent resets fixtures.
func TestFairProcess(t *testing.T) {
	if os.Getenv("MF_FAIR_CHILD") != "1" {
		t.Skip("child only")
	}
	db, err := sql.Open("postgres", os.Getenv("TEST_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(2)
	if err = db.Ping(); err != nil {
		t.Fatal(err)
	}
	out := json.NewEncoder(os.Stdout)
	in := json.NewDecoder(os.Stdin)
	var wg sync.WaitGroup
	var mu sync.Mutex
	if err = out.Encode(delivery{ID: -1}); err != nil {
		t.Fatal(err)
	}
	for {
		var j delivery
		if err = in.Decode(&j); err != nil {
			break
		}
		wg.Add(1)
		go func(d delivery) {
			defer wg.Done()
			ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
			defer cancel()
			s := Service{DB: db, Key: []byte(strings.Repeat("a", 32)), Provider: delayedFeed{d}}
			for {
				_, e := s.Sync(ctx, d.Item.Item, d.Item.User)
				if !errors.Is(e, ErrBusy) {
					if e != nil {
						d.Failure = e.Error()
					}
					break
				}
				d.Retries++
				time.Sleep(time.Duration(min(32, 1<<min(5, d.Retries))+d.ID%3) * time.Millisecond)
			}
			mu.Lock()
			defer mu.Unlock()
			if e := out.Encode(d); e != nil {
				t.Error(e)
			}
		}(j)
	}
	wg.Wait()
}

func TestFairReplay(t *testing.T) {
	if os.Getenv("MF_FAIR") != "disposable" {
		t.Skip("destructive test fixture")
	}
	for trial := 0; trial < 3; trial++ {
		for _, hot := range []int{0, 50, 75, 95} {
			for _, fair := range []bool{trial%2 == 1, trial%2 == 0} {
				t.Run(fmt.Sprintf("%d/%d/%t", trial, hot, fair), func(t *testing.T) { runFair(t, trial, hot, fair) })
			}
		}
	}
}

func runFair(t *testing.T, trial, hot int, fair bool) {
	db := integrationDB(t)
	var items [8]burstItem
	for i := range items {
		it := &items[i]
		name := fmt.Sprintf("fair%d@example.test", i)
		if err := db.QueryRow("INSERT INTO users(email,password_hash) VALUES($1,'test') RETURNING id", name).Scan(&it.User); err != nil {
			t.Fatal(err)
		}
		if err := db.QueryRow("INSERT INTO plaid_items(user_id,plaid_item_id,institution_name,access_token_encrypted) VALUES($1,$2,'test',$3) RETURNING id", it.User, name, encryptTest(t, []byte(strings.Repeat("a", 32)), name)).Scan(&it.Item); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec("INSERT INTO sync_state(item_id,cursor) VALUES($1,'0')", it.Item); err != nil {
			t.Fatal(err)
		}
	}
	owner := func(id int) int {
		i := id % (burstSize / 2)
		if (i*7)%20 < hot/5 {
			return 0
		}
		return 1 + i%7
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	type reply struct {
		lane int
		d    delivery
		err  error
	}
	done := make(chan reply, 6)
	var send [2]*json.Encoder
	var closeLane [2]func() error
	for lane := 0; lane < 2; lane++ {
		cmd := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestFairProcess$")
		cmd.Env = append(os.Environ(), "MF_FAIR_CHILD=1")
		cmd.Stderr = os.Stderr
		in, err := cmd.StdinPipe()
		if err != nil {
			t.Fatal(err)
		}
		out, err := cmd.StdoutPipe()
		if err != nil {
			t.Fatal(err)
		}
		if err = cmd.Start(); err != nil {
			t.Fatal(err)
		}
		send[lane] = json.NewEncoder(in)
		closeLane[lane] = func() error { in.Close(); return cmd.Wait() }
		dec := json.NewDecoder(out)
		var ready delivery
		if err := dec.Decode(&ready); err != nil || ready.ID != -1 {
			t.Fatal("start", err)
		}
		go func(lane int) {
			for {
				var d delivery
				e := dec.Decode(&d)
				select {
				case done <- reply{lane, d, e}:
				case <-ctx.Done():
					return
				}
				if e != nil {
					return
				}
			}
		}(lane)
	}
	load := func() int64 {
		var n int64
		if err := db.QueryRow("SELECT xact_commit+xact_rollback FROM pg_stat_database WHERE datname=current_database()").Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	before := load()
	q := NewFairQueue[int, int](burstSize)
	var local [2][]int
	var active [2][8]bool
	var busy [2]int
	var all, cold []int64
	var oldest int64
	next, retries, peak := 0, 0, 0
	start := time.Now()
	due := func(i int) time.Time { return start.Add(time.Duration(i) * time.Millisecond) }
	for len(all) < burstSize {
		for next < burstSize && !time.Now().Before(due(next)) {
			if fair {
				if !q.Offer(owner(next), next) {
					t.Fatal("capacity")
				}
			} else {
				local[next%2] = append(local[next%2], next)
			}
			next++
		}
		peak = max(peak, next-len(all)-busy[0]-busy[1])
		for lane := 0; lane < 2; lane++ {
			for busy[lane] < 2 {
				id := -1
				if fair {
					_, v, ok := q.Next()
					if ok {
						id = v
					}
				} else {
					for k, v := range local[lane] {
						if active[lane][owner(v)] {
							continue
						}
						id = v
						local[lane] = append(local[lane][:k], local[lane][k+1:]...)
						break
					}
				}
				if id < 0 {
					break
				}
				o := owner(id)
				oldest = max(oldest, time.Since(due(id)).Microseconds())
				active[lane][o] = true
				busy[lane]++
				if err := send[lane].Encode(delivery{ID: id, Owner: o, Item: items[o]}); err != nil {
					t.Fatal(err)
				}
			}
		}
		var arrival <-chan time.Time
		if next < burstSize {
			arrival = time.After(time.Until(due(next)))
		}
		select {
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		case <-arrival:
		case r := <-done:
			d := r.d
			if r.err != nil || d.Failure != "" {
				t.Fatal("worker", d.ID, r.err, d.Failure)
			}
			busy[r.lane]--
			active[r.lane][d.Owner] = false
			if fair {
				q.Release(d.Owner)
			}
			retries += d.Retries
			us := time.Since(due(d.ID)).Microseconds()
			all = append(all, us)
			if d.Owner != 0 && d.ID != 0 {
				cold = append(cold, us)
			}
		}
	}
	elapsed := time.Since(start)
	for _, finish := range closeLane {
		if err := finish(); err != nil {
			t.Fatal(err)
		}
	}
	txs := load() - before
	var valid bool
	if err := db.QueryRow(`SELECT (SELECT count(*) FROM transactions)=160 AND (SELECT count(*) FROM ledger_changes)=160 AND (SELECT count(*) FROM sync_publications)=320 AND NOT EXISTS (SELECT 1 FROM sync_state WHERE lease_until IS NOT NULL OR requested)`).Scan(&valid); err != nil || !valid {
		t.Fatal("invalid totals", err)
	}
	var cursors [8]int
	for i := 0; i < burstSize/2; i++ {
		it := items[owner(i)]
		cursors[owner(i)] += 2
		if err := db.QueryRow("SELECT EXISTS(SELECT 1 FROM transactions WHERE user_id=$1 AND item_id=$2 AND plaid_transaction_id=$3 AND amount=-1.25 AND removed_at IS NULL)", it.User, it.Item, fmt.Sprintf("burst-%03d", i)).Scan(&valid); err != nil || !valid {
			t.Fatal("ledger mismatch", i, err)
		}
	}
	for i, it := range items {
		var got int
		if err := db.QueryRow("SELECT cursor::int FROM sync_state WHERE item_id=$1", it.Item).Scan(&got); err != nil || got != cursors[i] {
			t.Fatal("cursor mismatch", i, got, cursors[i], err)
		}
	}
	pct := func(s []int64, p int) int64 {
		sort.Slice(s, func(i, j int) bool { return s[i] < s[j] })
		return s[(len(s)*p+99)/100-1]
	}
	t.Logf("FAIR %d,%d,%t,%d,%d,%d,%d,%d,%d,%d,%d,%.2f,%d", trial, hot, fair, len(cold), pct(cold, 95), pct(cold, 99), pct(all, 95), pct(all, 99), oldest, peak, retries, burstSize/elapsed.Seconds(), txs)
}
