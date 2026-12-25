package syncer

import (
	"context"
	"errors"
	"net/http"
	"testing"
	"time"
)

func TestReleaseLifecycle(t *testing.T) {
	db := integrationDB(t)
	user, item, key := fixture(t, db)
	ctx := context.Background()
	service := Service{DB: db, Key: key, Provider: burstProvider{1, false}}
	for _, tc := range []struct {
		name         string
		err          error
		prior, after int
		terminal     bool
		label        string
	}{
		{"shutdown", context.Canceled, 2, 2, false, ""},
		{"deferred", &APIError{Code: "RATE_LIMIT", Retryable: true, RetryAfter: time.Minute}, 0, 1, false, "SYNC_FAILED"},
		{"reauth", &APIError{Code: "ITEM_LOGIN_REQUIRED"}, 0, 1, true, "REAUTH_REQUIRED"},
		{"limit", ErrBatchLimit, 0, 1, true, "BATCH_LIMIT"},
		{"exhausted", errors.New("upstream"), 4, 5, true, "SYNC_FAILED"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if _, e := db.Exec(`UPDATE sync_state SET fence=42,requested=false,last_error=NULL,failures=$1,dead_lettered_at=NULL,lease_until=now()+interval '2 minutes' WHERE item_id=$2`, tc.prior, item); e != nil {
				t.Fatal(e)
			}
			for _, fence := range []int64{41, 42, 42} {
				if err := service.releaseFailed(ctx, item, fence, tc.err, false); err != nil {
					t.Fatal(err)
				}
			}
			var ok bool
			err := db.QueryRow(`SELECT lease_until IS NULL AND requested<>$1 AND (dead_lettered_at IS NOT NULL)=$1 AND failures=$2 AND coalesce(last_error,'')=$3 AND
     CASE WHEN $4='shutdown' THEN retry_at<=now() WHEN $4='deferred' THEN retry_at>now()+interval '55 seconds' ELSE TRUE END FROM sync_state WHERE item_id=$5`, tc.terminal, tc.after, tc.label, tc.name, item).Scan(&ok)
			if err != nil || !ok {
				t.Fatal("invalid lifecycle", err)
			}
		})
	}
	for _, fence := range []int64{41, 42} {
		queued, err := service.Requeue(ctx, item, user, fence)
		if err != nil || queued != (fence == 42) {
			t.Fatal("stale or duplicate requeue", err)
		}
		if queued {
			queuedAgain, e := service.Requeue(ctx, item, user, fence)
			if e != nil || queuedAgain {
				t.Fatal("duplicate requeue")
			}
			break
		}
	}
	if _, e := db.Exec(`UPDATE sync_state SET requested=false,failures=5,dead_lettered_at=now() WHERE item_id=$1`, item); e != nil {
		t.Fatal(e)
	}
	if _, err := service.Sync(ctx, item, user); err != nil {
		t.Fatal(err)
	}
	var ready bool
	if err := db.QueryRow("SELECT failures=0 AND dead_lettered_at IS NULL FROM sync_state WHERE item_id=$1", item).Scan(&ready); err != nil || !ready {
		t.Fatal("explicit resume", err)
	}
}
func TestDirectClaimCancelledDuringRetry(t *testing.T) {
	db := integrationDB(t)
	user, item, key := fixture(t, db)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	p := &fake{fn: func(string, int) (Page, error) {
		return Page{}, &APIError{Code: "NETWORK", Retryable: true}
	}}
	service := Service{DB: db, Key: key, Provider: p, Pause: func(context.Context, time.Duration) error {
		cancel()
		return nil // simulate a timer firing concurrently with shutdown
	}}
	if _, err := service.Sync(ctx, item, user); !errors.Is(err, context.Canceled) || len(p.cursors) != 1 {
		t.Fatalf("unexpected retry after cancellation: %v, %v", err, p.cursors)
	}
	var released bool
	err := db.QueryRow(`SELECT lease_until IS NULL AND requested AND failures=0 AND last_error IS NULL
 AND cursor='persisted' AND dead_lettered_at IS NULL FROM sync_state WHERE item_id=$1`, item).Scan(&released)
	if err != nil || !released {
		t.Fatal("cancelled claim failed to return to queue intact", err)
	}
}

func TestProviderDelaysAndBudget(t *testing.T) {
	now := time.Unix(100000, 0).UTC()
	for raw, want := range map[string]time.Duration{"22": 22 * time.Second, now.Add(time.Minute).Format(http.TimeFormat): time.Minute, "bad": 0, "-2": 0, "86401": 24 * time.Hour} {
		if retryDelay(raw, now) != want {
			t.Error(raw)
		}
	}
	p := &fake{fn: func(string, int) (Page, error) {
		return Page{}, &APIError{Code: "RATE_LIMIT", Retryable: true, RetryAfter: time.Minute}
	}}
	_, cursor, err := Collect(context.Background(), p, "", "start", func(context.Context, time.Duration) error { t.Fatal("long retry held worker"); return nil })
	if err == nil || cursor != "start" {
		t.Fatal("lost original cursor")
	}
	for _, b := range []batchBudget{{bytes: maxBatchBytes}, {records: maxBatchRecords}} {
		if !errors.Is(b.add(Page{Removed: []Removed{{ID: "x"}}}), ErrBatchLimit) {
			t.Error("batch limit")
		}
	}
}
