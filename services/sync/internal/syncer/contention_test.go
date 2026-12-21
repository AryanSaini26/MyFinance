package syncer

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

// The parent owns the database fixture. Subprocesses connect independently
// and never call integrationDB (which resets the test tables).
const burstSize = 320

type burstItem struct{ User, Item string }
type burstJob struct {
	Number       int
	Queue, Total int64
	Retries      int
}
type burstConfig struct {
	Items                    []burstItem
	Lane, Processes, Workers int
}
type burstProvider struct {
	id   int
	slow bool
}

func (p burstProvider) Fetch(ctx context.Context, token, cursor string) (Page, error) {
	if p.slow {
		select {
		case <-ctx.Done():
			return Page{}, ctx.Err()
		case <-time.After(5 * time.Millisecond):
		}
	}
	// Redeliver the same ID for the second half of the run.
	id := fmt.Sprintf("burst-%03d", p.id%(burstSize/2))
	return Page{Accounts: []Account{account()}, Added: []Transaction{txEntry(id, "1.25")}, NextCursor: "seen-" + id}, nil
}
func burstOwner(i int) int {
	if i%4 < 2 {
		return 0
	}
	return 1 + (i%(burstSize/2))%7
}
func burstWait(ctx context.Context, path string) error {
	for {
		if _, err := os.Stat(path); err == nil {
			return nil
		} else if !os.IsNotExist(err) {
			return err
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(time.Millisecond):
		}
	}
}
func runBurstChild(t *testing.T, dir string, conf burstConfig) {
	ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
	defer cancel()
	db, err := sql.Open("postgres", os.Getenv("TEST_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(4 / conf.Processes)
	if err = db.PingContext(ctx); err != nil {
		t.Fatal(err)
	}
	lane := filepath.Join(dir, strconv.Itoa(conf.Lane))
	if err = os.WriteFile(lane+".ready", nil, 0600); err != nil {
		t.Fatal(err)
	}
	if err = burstWait(ctx, filepath.Join(dir, "go")); err != nil {
		t.Fatal(err)
	}
	q := make(chan int, burstSize)
	for i := conf.Lane; i < burstSize; i += conf.Processes {
		q <- i
	}
	close(q)
	var pressure *Pressure
	if os.Getenv("MF_POLICY") == "adaptive" {
		pressure = NewPressure()
	}
	results := make([]burstJob, burstSize/conf.Processes)
	var wg sync.WaitGroup
	start := time.Now()
	for w := 0; w < conf.Workers; w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := range q {
				owner := burstOwner(i)
				it := conf.Items[owner]
				s := Service{Pressure: pressure, DB: db, Key: []byte(strings.Repeat("a", 32)), Provider: burstProvider{i, owner == 0}}
				j := burstJob{Number: i, Queue: time.Since(start).Microseconds()}
				for {
					_, err := s.Sync(ctx, it.Item, it.User)
					if err == nil {
						break
					}
					if !errors.Is(err, ErrBusy) || ctx.Err() != nil {
						t.Errorf("job %d: %v", i, err)
						return
					}
					j.Retries++
					time.Sleep(time.Duration(2+i%5) * time.Millisecond)
				}
				j.Total = time.Since(start).Microseconds()
				results[i/conf.Processes] = j
			}
		}()
	}
	wg.Wait()
	data, err := json.Marshal(results)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(lane+".json", data, 0600); err != nil {
		t.Fatal(err)
	}
}
func TestContendedSync(t *testing.T) {
	if v := os.Getenv("MF_BURST_CONFIG"); v != "" {
		var conf burstConfig
		if err := json.Unmarshal([]byte(v), &conf); err != nil {
			t.Fatal(err)
		}
		runBurstChild(t, os.Getenv("MF_BURST_DIR"), conf)
		return
	}
	if os.Getenv("TEST_DATABASE_URL") == "" {
		t.Skip("requires a migrated disposable database")
	}
	schedule := []int{1, 2, 4, 8, 8, 4, 2, 1, 2, 8, 1, 4}
	if os.Getenv("MF_COMPARE") == "1" {
		schedule = []int{1, 2, 4, 8, 16, 0, 0, 16, 8, 4, 2, 1, 4, 0, 2, 16, 1, 8}
	}
	for _, workers := range schedule {
		t.Run(fmt.Sprint(workers), func(t *testing.T) {
			policy := "fixed"
			if workers == 0 {
				policy = "adaptive"
				workers = 16
			}
			t.Setenv("MF_POLICY", policy)
			db := integrationDB(t)
			items := make([]burstItem, 8)
			key := []byte(strings.Repeat("a", 32))
			for i := range items {
				it := &items[i]
				name := fmt.Sprintf("burst%d@example.test", i)
				if err := db.QueryRow("INSERT INTO users(email,password_hash) VALUES($1,'test') RETURNING id", name).Scan(&it.User); err != nil {
					t.Fatal(err)
				}
				if err := db.QueryRow("INSERT INTO plaid_items(user_id,plaid_item_id,institution_name,access_token_encrypted) VALUES($1,$2,'test',$3) RETURNING id", it.User, name, encryptTest(t, key, name)).Scan(&it.Item); err != nil {
					t.Fatal(err)
				}
				if _, err := db.Exec("INSERT INTO sync_state(item_id,cursor) VALUES($1,'persisted')", it.Item); err != nil {
					t.Fatal(err)
				}
			}
			db.SetMaxIdleConns(0)
			processes := 2
			if workers == 1 {
				processes = 1
			}
			dir := t.TempDir()
			ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
			defer cancel()
			done := make(chan error, processes)
			for lane := 0; lane < processes; lane++ {
				cfg, err := json.Marshal(burstConfig{items, lane, processes, workers / processes})
				if err != nil {
					t.Fatal(err)
				}
				cmd := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestContendedSync$")
				cmd.Env = append(os.Environ(), "MF_BURST_CONFIG="+string(cfg), "MF_BURST_DIR="+dir, "GORACE=atexit_sleep_ms=0")
				go func() {
					out, err := cmd.CombinedOutput()
					if err != nil {
						err = fmt.Errorf("child: %w %s", err, out)
					}
					done <- err
				}()
			}
			for i := 0; i < processes; i++ {
				if err := burstWait(ctx, filepath.Join(dir, fmt.Sprint(i)+".ready")); err != nil {
					t.Fatal(err)
				}
			}
			if err := os.WriteFile(filepath.Join(dir, "go"), nil, 0600); err != nil {
				t.Fatal(err)
			}
			var waits, totals []int64
			retries := 0
			for i := 0; i < processes; i++ {
				if err := <-done; err != nil {
					t.Fatal(err)
				}
			}
			for i := 0; i < processes; i++ {
				data, err := os.ReadFile(filepath.Join(dir, fmt.Sprint(i)+".json"))
				if err != nil {
					t.Fatal(err)
				}
				var rows []burstJob
				if err = json.Unmarshal(data, &rows); err != nil {
					t.Fatal(err)
				}
				for n, r := range rows {
					if r.Number != n*processes+i || r.Total <= 0 || r.Total < r.Queue {
						t.Fatal("missing observation")
					}
					waits = append(waits, r.Queue)
					totals = append(totals, r.Total)
					retries += r.Retries
				}
			}
			if len(totals) != burstSize {
				t.Fatal("missing jobs")
			}
			p95 := func(x []int64) float64 {
				sort.Slice(x, func(i, j int) bool { return x[i] < x[j] })
				return float64(x[(95*len(x)+99)/100-1]) / 1000
			}
			var count, events, published, locked int
			if err := db.QueryRow("SELECT (SELECT count(*) FROM transactions),(SELECT count(*) FROM ledger_changes),(SELECT count(*) FROM sync_publications),(SELECT count(*) FROM sync_state WHERE lease_until IS NOT NULL OR requested)").Scan(&count, &events, &published, &locked); err != nil {
				t.Fatal(err)
			}
			if count != burstSize/2 || events != count || published != burstSize || locked != 0 {
				t.Fatalf("rows=%d events=%d publications=%d open=%d", count, events, published, locked)
			}
			for i := 0; i < burstSize/2; i++ {
				it := items[burstOwner(i)]
				var ok bool
				if err := db.QueryRow("SELECT EXISTS(SELECT 1 FROM transactions WHERE user_id=$1 AND item_id=$2 AND plaid_transaction_id=$3 AND amount=-1.25 AND removed_at IS NULL)", it.User, it.Item, fmt.Sprintf("burst-%03d", i)).Scan(&ok); err != nil || !ok {
					t.Fatalf("lost or misassigned record %d: %v", i, err)
				}
			}
			p95(totals)
			if totals[316] > 12000000 {
				t.Fatal("p99 completion exceeded the 12s burst budget")
			}
			t.Logf("POLICY name=%s workers=%d retries=%d p50_us=%d p95_us=%d p99_us=%d jobs_s=%.2f", policy, workers, retries, totals[159], totals[303], totals[316], 320e6/float64(totals[319]))
			t.Logf("BURST workers=%d processes=%d jobs=%d retries=%d queue_p95_ms=%.3f completion_p95_ms=%.3f rows=%d events=%d mismatches=0", workers, processes, len(totals), retries, p95(waits), p95(totals), count, events)
		})
	}
}
