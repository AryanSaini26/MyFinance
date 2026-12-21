package syncer

import (
	"context"
	"errors"
	"fmt"
	"os"
	"sort"
	"strings"
	"testing"
	"time"
)

// Fixed-rate arrivals independent of service time. One process, four clients,
// four database connections, eight items. Both policies use identical backoff.
func TestArrivalPolicies(t *testing.T) {
	if os.Getenv("MF_ARRIVALS") != "disposable" {
		t.Skip("open workload experiment")
	}
	for trial := 0; trial < 3; trial++ {
		for _, gap := range []int{1, 6} {
			for _, hot := range []int{2, 3} {
				for _, keyed := range []bool{trial%2 == 0, trial%2 != 0} {
					t.Run(fmt.Sprintf("%d/%d/%d/%t", trial, gap, hot, keyed), func(t *testing.T) {
						db := integrationDB(t)
						db.SetMaxOpenConns(4)
						var items [8]burstItem
						key := []byte(strings.Repeat("a", 32))
						for i := range items {
							it := &items[i]
							name := fmt.Sprintf("slot%d@example.test", i)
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
						owner := func(i int) int {
							if i%4 < hot {
								return 0
							}
							return 1 + (i%(burstSize/2))%7
						}
						type sample struct {
							id, retries int
							wait, total time.Duration
							err         error
						}
						ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
						defer cancel()
						done := make(chan sample, 4)
						active := [8]int{}
						start := time.Now()
						due := func(i int) time.Time { return start.Add(time.Duration(i*gap) * time.Millisecond) }
						run := func(i int) {
							o := owner(i)
							it := items[o]
							s := Service{DB: db, Key: key, Provider: burstProvider{i, o == 0}}
							r := sample{id: i, wait: time.Since(due(i))}
							for {
								_, r.err = s.Sync(ctx, it.Item, it.User)
								if !errors.Is(r.err, ErrBusy) || ctx.Err() != nil {
									break
								}
								r.retries++
								time.Sleep(time.Duration(min(32, 1<<min(5, r.retries))+i%3) * time.Millisecond)
							}
							r.total = time.Since(due(i))
							done <- r
						}
						var pending []int
						var totals []time.Duration
						var oldest time.Duration
						next, running, retries := 0, 0, 0
						for len(totals) < burstSize {
							for next < burstSize && !time.Now().Before(due(next)) {
								pending = append(pending, next)
								next++
							}
							for j := 0; j < len(pending) && running < 4; {
								i := pending[j]
								o := owner(i)
								if keyed && active[o] > 0 {
									j++
									continue
								}
								pending = append(pending[:j], pending[j+1:]...)
								active[o]++
								running++
								go run(i)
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
								if r.err != nil {
									t.Fatal(r.err)
								}
								running--
								active[owner(r.id)]--
								oldest = max(oldest, r.wait)
								totals = append(totals, r.total)
								retries += r.retries
							}
						}
						drain := time.Since(due(burstSize - 1))
						sort.Slice(totals, func(i, j int) bool { return totals[i] < totals[j] })
						var valid bool
						err := db.QueryRow(`SELECT (SELECT count(*) FROM transactions)=160 AND (SELECT count(*) FROM ledger_changes)=160 AND (SELECT count(*) FROM sync_publications)=320 AND NOT EXISTS (SELECT 1 FROM sync_state WHERE lease_until IS NOT NULL OR requested)`).Scan(&valid)
						if err != nil || !valid {
							t.Fatal("invariant", err)
						}
						for i := 0; i < burstSize/2; i++ {
							it := items[owner(i)]
							err = db.QueryRow("SELECT EXISTS(SELECT 1 FROM transactions WHERE user_id=$1 AND item_id=$2 AND plaid_transaction_id=$3 AND amount=-1.25 AND removed_at IS NULL)", it.User, it.Item, fmt.Sprintf("burst-%03d", i)).Scan(&valid)
							if err != nil || !valid {
								t.Fatal(i, err)
							}
						}
						t.Logf("ARRIVAL %d,%d,%d,%t,%d,%d,%d,%d", trial, gap, hot*25, keyed, totals[316].Microseconds(), oldest.Microseconds(), retries, drain.Microseconds())
					})
				}
			}
		}
	}
}
