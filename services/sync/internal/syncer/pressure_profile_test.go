package syncer

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"
)

// Two independent process-local controllers and two two-connection pools.
// Profile each job's first successful attempt separately from client retries.
// No mutable clock or bypass of admission, provider delay or SQL checks.
type profileJob struct {
	queue, retry, claim, provider, publish, total time.Duration
	retries, throttles                            int
}

type profileFeed struct {
	burstProvider
	throttle    bool
	first, last time.Time
}

func (f *profileFeed) Fetch(ctx context.Context, token, cursor string) (Page, error) {
	if f.first.IsZero() {
		f.first = time.Now()
		if f.throttle {
			return Page{}, &APIError{Code: "RATE_LIMIT", Throttled: true, Retryable: true, RetryAfter: 100 * time.Millisecond}
		}
	}
	page, err := f.burstProvider.Fetch(ctx, token, cursor)
	f.last = time.Now()
	return page, err
}

func TestPressureProfile(t *testing.T) {
	if os.Getenv("MF_PRESSURE_PROFILE") != "disposable" {
		t.Skip("opt-in disposable workload")
	}
	dsn := os.Getenv("TEST_DATABASE_URL")
	u, err := url.Parse(dsn)
	if err != nil || u.Hostname() != "127.0.0.1" || !strings.HasSuffix(u.Path, "_test") {
		t.Fatal("only local *_test databases")
	}
	for _, mode := range []string{"adaptive", "throttled"} {
		t.Run(mode, func(t *testing.T) {
			db := integrationDB(t)
			key := []byte(strings.Repeat("a", 32))
			items := tenants(t, db, key, 8, false)
			if _, err := db.Exec("UPDATE sync_state SET requested=false"); err != nil {
				t.Fatal(err)
			}
			ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
			defer cancel()
			var pools [2]*sql.DB
			var pressure [2]*Pressure
			var results [burstSize]profileJob
			var wg sync.WaitGroup
			ready := make(chan struct{})
			var start time.Time
			for lane := range pools {
				pool, err := sql.Open("pgx", dsn)
				if err != nil {
					t.Fatal(err)
				}
				defer pool.Close()
				pool.SetMaxOpenConns(2)
				if err := pool.PingContext(ctx); err != nil {
					t.Fatal(err)
				}
				pools[lane] = pool
				pressure[lane] = NewPressure()
				queue := make(chan int, burstSize)
				for i := lane; i < burstSize; i += 2 {
					queue <- i
				}
				close(queue)
				for range 8 {
					wg.Add(1)
					go func() {
						defer wg.Done()
						<-ready
						for i := range queue {
							owner := burstOwner(i)
							it := items[owner]
							j := &results[i]
							feed := &profileFeed{burstProvider: burstProvider{i, owner == 0}, throttle: mode == "throttled" && (i%40 == 2 || i%40 == 3)}
							svc := Service{DB: pool, Key: key, Provider: feed, Pressure: pressure[lane]}
							j.queue = time.Since(start)
							for {
								attempt := time.Now()
								_, err := svc.Sync(ctx, it.item, it.user)
								ended := time.Now()
								if err == nil {
									j.total = ended.Sub(start)
									j.retry = attempt.Sub(start) - j.queue
									j.claim = feed.first.Sub(attempt)
									j.provider = feed.last.Sub(feed.first)
									j.publish = ended.Sub(feed.last)
									if feed.throttle {
										j.throttles++
									}
									break
								}
								if !errors.Is(err, ErrBusy) || ctx.Err() != nil {
									t.Errorf("job %d: %v", i, err)
									return
								}
								j.retries++
								time.Sleep(time.Duration(2+i%5) * time.Millisecond)
							}
						}
					}()
				}
			}
			start = time.Now()
			close(ready)
			wg.Wait()
			if t.Failed() {
				return
			}
			var ok bool
			if err := db.QueryRowContext(ctx, `SELECT (SELECT count(*) FROM transactions)=160
 AND (SELECT count(*) FROM ledger_changes)=160 AND (SELECT count(*) FROM sync_publications)=320
 AND NOT EXISTS(SELECT 1 FROM sync_state WHERE lease_until IS NOT NULL OR requested)`).Scan(&ok); err != nil || !ok {
				t.Fatal("totals or outstanding work", err)
			}
			for i := 0; i < burstSize/2; i++ {
				it := items[burstOwner(i)]
				if err := db.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM transactions WHERE item_id=$1 AND user_id=$2 AND plaid_transaction_id=$3 AND amount=-1.25 AND removed_at IS NULL)", it.item, it.user, fmt.Sprintf("burst-%03d", i)).Scan(&ok); err != nil || !ok {
					t.Fatal("ownership or amount", i, err)
				}
			}
			stats := map[string]int64{}
			for lane, pool := range pools {
				dbStats := pool.Stats()
				p := pressure[lane].Stats()
				if p.Active+p.Reserved+p.PendingWrites != 0 || dbStats.InUse != 0 || p.Completed != 160 || p.Errors != 0 || p.Deferred != p.ItemDeferred+p.CapacityDeferred {
					t.Fatalf("lane %d leaked or failed: %+v", lane, p)
				}
				stats["joined"] += int64(p.Joined)
				stats["pool_wait_us"] += dbStats.WaitDuration.Microseconds()
				stats["pool_waits"] += dbStats.WaitCount
				stats["item_deferred"] += int64(p.ItemDeferred)
				stats["limit_deferred"] += int64(p.CapacityDeferred)
				stats["observed_429"] += int64(p.Throttles)
			}
			var hot, cold, totals []time.Duration
			for i, r := range results {
				if min(r.queue, r.retry, r.claim, r.provider, r.publish) < 0 || r.total != r.queue+r.retry+r.claim+r.provider+r.publish {
					t.Fatal("invalid phase durations", i)
				}
				stats["retries"] += int64(r.retries)
				stats["injected_429"] += int64(r.throttles)
				totals = append(totals, r.total)
				if burstOwner(i) == 0 {
					hot = append(hot, r.total)
				} else {
					cold = append(cold, r.total)
				}
			}
			if stats["injected_429"] != stats["observed_429"] || (mode == "throttled" && stats["injected_429"] != 16) {
				t.Fatal("missing provider signal")
			}
			p99 := func(v []time.Duration) time.Duration {
				sort.Slice(v, func(a, b int) bool { return v[a] < v[b] })
				return v[(99*len(v)+99)/100-1]
			}
			tail := p99(totals)
			stats["p99_us"] = tail.Microseconds()
			stats["hot_p99_us"] = p99(hot).Microseconds()
			stats["cold_p99_us"] = p99(cold).Microseconds()
			stats["db_busy"] = stats["retries"] - stats["item_deferred"] - stats["limit_deferred"]
			for _, r := range results {
				if r.total == tail {
					stats["queue_us"] = r.queue.Microseconds()
					stats["retry_us"] = r.retry.Microseconds()
					stats["claim_us"] = r.claim.Microseconds()
					stats["provider_us"] = r.provider.Microseconds()
					stats["publish_us"] = r.publish.Microseconds()
					break
				}
			}
			out, err := json.Marshal(stats)
			if err != nil {
				t.Fatal(err)
			}
			t.Logf("PROFILE %s %s", mode, out)
			if tail > 12*time.Second {
				t.Fatal("p99 exceeded the 12s budget")
			}
		})
	}
}
