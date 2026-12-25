package syncer

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strings"
	"sync"
	"testing"
	"time"
)

var errProviderDown = errors.New("simulated provider outage")

type outageFeed struct {
	retryAfter time.Duration
}

func (p outageFeed) Fetch(ctx context.Context, token, cursor string) (Page, error) {
	if p.retryAfter > 0 && strings.HasPrefix(token, "down-") {
		return Page{}, errors.Join(errProviderDown, &APIError{
			Code: "RATE_LIMIT", Retryable: true, RetryAfter: p.retryAfter,
		})
	}
	return Page{Accounts: []Account{account()}, Added: []Transaction{txEntry("tx-"+token, "1.25")}, NextCursor: "ok-" + token}, nil
}

// Exercise real PostgreSQL retry deadlines. Each phase discards both service
// objects and their pressure counters. The only work queue is sync_state.
func TestPartialProviderOutage(t *testing.T) {
	if os.Getenv("MF_RECOVERY_DRILL") != "wall" {
		t.Skip("opt-in 45 second recovery drill on a disposable database")
	}
	db := integrationDB(t)
	db.SetMaxOpenConns(4)
	key := []byte(strings.Repeat("a", 32))
	for n := 0; n < 100; n++ {
		prefix := "up"
		if n%4 == 0 {
			prefix = "down"
		}
		name := fmt.Sprintf("%s-%03d", prefix, n)
		var user, item string
		if err := db.QueryRow("INSERT INTO users(email,password_hash) VALUES($1,'test') RETURNING id", name+"@example.test").Scan(&user); err != nil {
			t.Fatal(err)
		}
		if err := db.QueryRow("INSERT INTO plaid_items(user_id,plaid_item_id,institution_name,access_token_encrypted) VALUES($1,$2,'test',$3) RETURNING id", user, name, encryptTest(t, key, name)).Scan(&item); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec("INSERT INTO sync_state(item_id,cursor) VALUES($1,'persisted')", item); err != nil {
			t.Fatal(err)
		}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 110*time.Second)
	defer cancel()
	poller := Service{DB: db, Key: key}
	start := time.Now()
	if n, err := poller.ScheduleDue(ctx, time.Hour); err != nil || n != 100 {
		t.Fatal(n, err)
	}
	for phase := 1; phase <= 3; phase++ {
		if phase > 1 {
			// No clock manipulation. Let every pending item reach its real deadline.
			var wait float64
			if err := db.QueryRowContext(ctx, "SELECT extract(epoch FROM max(retry_at)-clock_timestamp()) FROM sync_state WHERE requested").Scan(&wait); err != nil {
				t.Fatal(err)
			}
			if wait <= 0 || wait > 31 {
				t.Fatal("unexpected backoff", wait)
			}
			time.Sleep(time.Duration(wait*1e9) + 30*time.Millisecond)
		}
		// A full-jitter retry may fire immediately. Model explicit provider
		// minimums for this real-time test, then clear the outage in phase 3.
		delay := [...]time.Duration{15 * time.Second, 30 * time.Second, 0}[phase-1]
		var wg sync.WaitGroup
		for i := 0; i < 2; i++ {
			wg.Add(1)
			go func() {
				defer wg.Done()
				s := Service{DB: db, Key: key, Provider: outageFeed{retryAfter: delay}, Pressure: NewPressure()}
				for ctx.Err() == nil {
					var due bool
					if err := db.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM sync_state WHERE requested AND retry_at<=now())").Scan(&due); err != nil {
						t.Error(err)
						return
					}
					if !due {
						return
					}
					err := s.RecoverOne(ctx)
					if err != nil && !errors.Is(err, errProviderDown) && !errors.Is(err, ErrBusy) {
						t.Error(err)
						return
					}
				}
			}()
		}
		wg.Wait()
		if t.Failed() || ctx.Err() != nil {
			t.Fatal("worker failed", ctx.Err())
		}
		if n, err := poller.ScheduleDue(ctx, time.Hour); err != nil || n != 0 {
			t.Fatal("scheduler bypassed retry or recency", n, err)
		}
		var clean, delayed, rows, events, active, publications, assigned int
		err := db.QueryRowContext(ctx, `SELECT
 (SELECT count(*) FROM sync_state s JOIN plaid_items i ON i.id=s.item_id
  WHERE cursor='ok-'||i.plaid_item_id AND NOT requested AND failures=0 AND last_error IS NULL),
 (SELECT count(*) FROM sync_state s JOIN plaid_items i ON i.id=s.item_id
  WHERE i.plaid_item_id LIKE 'down-%' AND cursor='persisted' AND requested
  AND failures=$1 AND retry_at>now() AND last_error='SYNC_FAILED'),
 (SELECT count(*) FROM transactions),
 (SELECT count(*) FROM ledger_changes),
 (SELECT count(*) FROM sync_state WHERE lease_until IS NOT NULL),
 (SELECT count(*) FROM sync_publications),
 (SELECT count(DISTINCT i.id) FROM transactions t JOIN plaid_items i ON i.id=t.item_id
  WHERE t.user_id=i.user_id AND t.plaid_transaction_id='tx-'||i.plaid_item_id AND t.amount=-1.25)`, phase).Scan(&clean, &delayed, &rows, &events, &active, &publications, &assigned)
		if err != nil {
			t.Fatal(err)
		}
		t.Logf("OUTAGE phase=%d elapsed=%.3f clean=%d deferred=%d rows=%d events=%d active=%d publications=%d correct_owners=%d", phase, time.Since(start).Seconds(), clean, delayed, rows, events, active, publications, assigned)
		want := 75
		if phase == 3 {
			want = 100
		}
		if clean != want || delayed != 100-want || rows != want || events != want || active != 0 || publications != want || assigned != want {
			t.Fatal("reconciliation failure")
		}
	}
	if time.Since(start) < 45*time.Second {
		t.Fatal("recovery bypassed backoff")
	}
}
