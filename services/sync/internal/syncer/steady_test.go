package syncer

import (
	"context"
	"fmt"
	"os"
	"runtime"
	"sort"
	"testing"
	"time"
)

// This provider redelivers every ID once on the same account.
type steadyFeed int

func (i steadyFeed) Fetch(ctx context.Context, token, cursor string) (Page, error) {
	id := fmt.Sprintf("load-%04d", int(i)%3600)
	return Page{Accounts: []Account{account()}, Added: []Transaction{txEntry(id, "1.25")}, NextCursor: id}, nil
}

// TestSteadyReplay requires the same disposable test database as TestContendedSync.
// Set MF_STEADY=wall for a two-hour wall-clock soak, or fast for a compressed replay.
func TestSteadyReplay(t *testing.T) {
	mode := os.Getenv("MF_STEADY")
	if mode != "fast" && mode != "wall" {
		t.Skip("opt-in disposable replay")
	}
	db := integrationDB(t)
	user, item, key := fixture(t, db)
	p := NewPressure()
	db.SetMaxOpenConns(4)
	ctx, cancel := context.WithTimeout(context.Background(), 130*time.Minute)
	defer cancel()
	start := time.Now()
	var latencies []int64
	var peak uint64
	for i := 0; i < 7200; i++ {
		if mode == "wall" {
			time.Sleep(time.Until(start.Add(time.Duration(i) * time.Second)))
		}
		s := Service{DB: db, Key: key, Provider: steadyFeed(i), Pressure: p}
		begin := time.Now()
		if _, err := s.Sync(ctx, item, user); err != nil {
			t.Fatal(i, err)
		}
		latencies = append(latencies, time.Since(begin).Microseconds())
		if (i+1)%600 == 0 {
			var mem runtime.MemStats
			runtime.ReadMemStats(&mem)
			if mem.HeapAlloc > peak {
				peak = mem.HeapAlloc
			}
			t.Logf("sample completed=%d elapsed_s=%.2f heap=%d goroutines=%d pool=%d", i+1, time.Since(start).Seconds(), mem.HeapAlloc, runtime.NumGoroutine(), db.Stats().InUse)
		}
	}
	if mode == "wall" {
		time.Sleep(time.Until(start.Add(2 * time.Hour)))
		if time.Since(start) < 2*time.Hour {
			t.Fatal("Wall-clock replay ended early")
		}
	}
	var total, events, pending, correct int
	err := db.QueryRowContext(ctx, `SELECT (SELECT count(*) FROM transactions),
 (SELECT count(*) FROM ledger_changes), (SELECT count(*) FROM sync_state WHERE requested OR lease_until IS NOT NULL),
 (SELECT count(DISTINCT plaid_transaction_id) FROM transactions WHERE amount=-1.25 AND removed_at IS NULL AND item_id=$1)`, item).Scan(&total, &events, &pending, &correct)
	if err != nil || total != 3600 || events != total || pending != 0 || correct != total {
		t.Fatal(err, total, events, pending, correct)
	}
	sort.Slice(latencies, func(i, j int) bool { return latencies[i] < latencies[j] })
	stats := p.Stats()
	t.Logf("SUSTAINED mode=%s elapsed_s=%.2f p95_us=%d p99_us=%d sampled_heap_max=%d rows=%d events=%d outstanding=%d stats=%+v", mode, time.Since(start).Seconds(), latencies[6839], latencies[7127], peak, total, events, pending, stats)
	if stats.Completed != 7200 || stats.Errors != 0 || stats.Active != 0 || db.Stats().InUse != 0 || latencies[6839] > 1000000 {
		t.Fatal("Replay exceeded the one-second arrival interval at p95 or leaked resources")
	}
}
