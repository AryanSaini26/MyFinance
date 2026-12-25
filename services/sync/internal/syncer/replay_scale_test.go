package syncer

import (
	"bytes"
	"context"
	"database/sql"
	"fmt"
	"os"
	"runtime"
	"sort"
	"strconv"
	"testing"
	"time"
)

// The opt-in workload uses the same disposable, migrated database as the
// integration suite. Only the provider is synthetic. No network calls or sleeps.
const scaleItems, scaleRows = 20, 500

type scaleItem struct {
	user, item string
	index      int
}
type replayFeed struct{ index int }

func (f replayFeed) Fetch(ctx context.Context, token, cursor string) (Page, error) {
	if token != fmt.Sprintf("fixture-%d", f.index) {
		return Page{}, fmt.Errorf("wrong item token")
	}
	id := func(i int) string { return fmt.Sprintf("row-%03d", i) }
	entry := func(i, delta int) Transaction {
		n := 1000*(f.index+1) + i + delta
		return txEntry(id(i), fmt.Sprintf("%d.%02d", n/100, n%100))
	}
	if cursor == "loaded" || cursor == "corrected" {
		// Identical redelivery includes updates, removals and unchanged upserts.
		p := Page{NextCursor: "corrected"}
		for i := 0; i < 50; i++ {
			p.Modified = append(p.Modified, entry(i, 123))
		}
		for i := 50; i < 75; i++ {
			p.Removed = append(p.Removed, Removed{ID: id(i)})
		}
		for i := 75; i < 100; i++ {
			p.Added = append(p.Added, entry(i, 0))
		}
		return p, nil
	}
	start, err := strconv.Atoi(cursor)
	if err != nil || start < 0 || start >= scaleRows || start%100 != 0 {
		return Page{}, fmt.Errorf("bad page %q", cursor)
	}
	p := Page{HasMore: start+100 < scaleRows, NextCursor: strconv.Itoa(start + 100)}
	if !p.HasMore {
		p.NextCursor = "loaded"
	}
	if start == 0 {
		p.Accounts = []Account{account()}
	}
	for i := start; i < start+100; i++ {
		p.Added = append(p.Added, entry(i, 0))
	}
	return p, nil
}

// Check every owner, item, account, external ID, signed cent amount, removal,
// published cursor and transaction identity, independently of the provider code.
func reconcileScale(t *testing.T, db *sql.DB, items []scaleItem, changed bool, identities map[string]string) {
	t.Helper()
	rows, err := db.Query(`SELECT t.user_id,t.item_id,a.plaid_account_id,t.plaid_transaction_id,
 (t.amount*100)::bigint,t.removed_at IS NOT NULL,t.canonical_id,s.cursor,s.lease_until IS NULL
 FROM transactions t JOIN accounts a ON a.id=t.account_id JOIN sync_state s ON s.item_id=t.item_id
 ORDER BY t.item_id,t.plaid_transaction_id`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	sorted := append([]scaleItem(nil), items...)
	sort.Slice(sorted, func(i, j int) bool { return sorted[i].item < sorted[j].item })
	cursor := "loaded"
	if changed {
		cursor = "corrected"
	}
	count := 0
	for rows.Next() {
		var user, item, accountID, external, canonical, progress string
		var cents int
		var removed, free bool
		if err = rows.Scan(&user, &item, &accountID, &external, &cents, &removed, &canonical, &progress, &free); err != nil {
			t.Fatal(err)
		}
		if count >= scaleItems*scaleRows {
			t.Fatal("extra row")
		}
		owner := sorted[count/scaleRows]
		pos := count % scaleRows
		want := -1000*(owner.index+1) - pos
		if changed && pos < 50 {
			want -= 123
		}
		if user != owner.user || item != owner.item || accountID != "a" || external != fmt.Sprintf("row-%03d", pos) || cents != want || removed != (changed && pos >= 50 && pos < 75) || progress != cursor || !free {
			t.Fatalf("projection mismatch at row %d, item %d", pos, owner.index)
		}
		key := item + "/" + external
		if changed && identities[key] != canonical {
			t.Fatal("canonical identity changed")
		}
		identities[key] = canonical
		count++
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	if count != scaleItems*scaleRows {
		t.Fatalf("expected %d rows, got %d", scaleItems*scaleRows, count)
	}
	var events int
	if err := db.QueryRow("SELECT count(*) FROM ledger_changes").Scan(&events); err != nil {
		t.Fatal(err)
	}
	wantEvents := count
	if changed {
		wantEvents += 75 * scaleItems
	}
	if events != wantEvents {
		t.Fatalf("expected %d ledger events, got %d", wantEvents, events)
	}
}

func TestSyncReplayWorkload(t *testing.T) {
	if os.Getenv("MYFINANCE_SCALE") != "1" {
		t.Skip("set MYFINANCE_SCALE=1 with a disposable migrated test database")
	}
	if os.Getenv("TEST_DATABASE_URL") == "" {
		t.Fatal("missing TEST_DATABASE_URL")
	}
	order := []int{1, 4}
	if os.Getenv("MYFINANCE_FOUR_FIRST") == "1" {
		order = []int{4, 1}
	}
	for _, workers := range order {
		t.Run(fmt.Sprintf("workers-%d", workers), func(t *testing.T) {
			db := integrationDB(t)
			db.SetMaxOpenConns(4)
			db.SetMaxIdleConns(4)
			var pg string
			if err := db.QueryRow("SHOW server_version").Scan(&pg); err != nil {
				t.Fatal(err)
			}
			t.Logf("Go %s, postgres %s, CPUs %d, pool limit 4", runtime.Version(), pg, runtime.NumCPU())
			key := bytes.Repeat([]byte("z"), 32)
			items := make([]scaleItem, scaleItems)
			for i := range items {
				x := &items[i]
				x.index = i
				if err := db.QueryRow("INSERT INTO users(email,password_hash) VALUES($1,'test-only') RETURNING id", fmt.Sprintf("fixture-%d@example.test", i)).Scan(&x.user); err != nil {
					t.Fatal(err)
				}
				token := fmt.Sprintf("fixture-%d", i)
				if err := db.QueryRow("INSERT INTO plaid_items(user_id,plaid_item_id,institution_name,access_token_encrypted) VALUES($1,$2,'test',$3) RETURNING id", x.user, token, encryptTest(t, key, token)).Scan(&x.item); err != nil {
					t.Fatal(err)
				}
				if _, err := db.Exec("INSERT INTO sync_state(item_id,cursor) VALUES($1,'0')", x.item); err != nil {
					t.Fatal(err)
				}
			}
			identities := make(map[string]string)
			for phase, name := range []string{"load", "correct", "replay"} {
				ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
				jobs := make(chan scaleItem, scaleItems)
				for _, x := range items {
					jobs <- x
				}
				close(jobs)
				type observation struct {
					index    int
					duration time.Duration
					queued   time.Duration
					err      error
				}
				results := make(chan observation, scaleItems)
				stop := make(chan struct{})
				done := make(chan activity, 1)
				go sampleActivity(ctx, stop, done)
				before := db.Stats()
				start := time.Now()
				for w := 0; w < workers; w++ {
					go func() {
						for x := range jobs {
							svc := Service{DB: db, Provider: replayFeed{x.index}, Key: key, Pause: noWait}
							at := time.Now()
							r, err := svc.Sync(ctx, x.item, x.user)
							elapsed := time.Since(at)
							want := Result{Pages: 5, Added: scaleRows}
							if name != "load" {
								want = Result{Pages: 1, Added: 25, Modified: 50, Removed: 25}
							}
							if err == nil && r != want {
								err = fmt.Errorf("counts %+v, want %+v", r, want)
							}
							results <- observation{x.index, elapsed, at.Sub(start), err}
						}
					}()
				}
				samples := make([]int64, scaleItems)
				queue := make([]int64, scaleItems)
				for range items {
					s := <-results
					if s.err != nil {
						t.Errorf("%s item %d: %v", name, s.index, s.err)
					}
					samples[s.index] = s.duration.Microseconds()
					queue[s.index] = s.queued.Microseconds()
				}
				elapsed := time.Since(start)
				close(stop)
				trace := <-done
				cancel()
				if trace.err != nil {
					t.Fatal(trace.err)
				}
				after := db.Stats()
				t.Logf("activity workers=%d phase=%s polls=%d active=%d lock=%d io=%d lw=%d other=%d runnable=%d pool_us=%d queue_us=%v", workers, name, trace.polls, trace.active, trace.locks, trace.io, trace.lw, trace.other, trace.runnable, (after.WaitDuration - before.WaitDuration).Microseconds(), queue)
				if t.Failed() {
					return
				}
				reconcileScale(t, db, items, phase > 0, identities)
				t.Logf("samples_us workers=%d phase=%s by_item=%v", workers, name, samples)
				sort.Slice(samples, func(i, j int) bool { return samples[i] < samples[j] })
				messages := scaleRows * scaleItems
				if phase != 0 {
					messages = 100 * scaleItems
				}
				t.Logf("verified workers=%d phase=%s records=%d elapsed_ms=%.2f records_per_sec=%.1f p50_us=%d p95_us=%d pool_waits=%d mismatches=0", workers, name, messages, elapsed.Seconds()*1000, float64(messages)/elapsed.Seconds(), samples[9], samples[18], after.WaitCount-before.WaitCount)
			}
		})
	}
}
