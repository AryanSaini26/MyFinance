package syncer

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func waitForPressure(t *testing.T, ctx context.Context, p *Pressure, ready func(Snapshot) bool) {
	t.Helper()
	for !ready(p.Stats()) {
		select {
		case <-ctx.Done():
			t.Fatalf("admission state timed out: %+v", p.Stats())
		case <-time.After(time.Millisecond):
		}
	}
}

func TestIntentSharing(t *testing.T) {
	for _, cancelFirst := range []bool{false, true} {
		name := "committed"
		if cancelFirst {
			name = "canceled_writer"
		}
		t.Run(name, func(t *testing.T) {
			db := integrationDB(t)
			user, item, key := fixture(t, db)
			ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()
			db.SetMaxOpenConns(1)
			held, err := db.Conn(ctx)
			if err != nil {
				t.Fatal(err)
			}
			defer held.Close()
			p := NewPressure()
			if !p.enter() || !p.enter() {
				t.Fatal("expected two active claims")
			}
			svc := Service{Pressure: p, DB: db, Key: key, Provider: burstProvider{1, false}}
			submit := func(ctx context.Context, owner string) <-chan error {
				done := make(chan error, 1)
				go func() { _, err := svc.Sync(ctx, item, owner); done <- err }()
				return done
			}
			first, stop := context.WithCancel(ctx)
			defer stop()
			writer := submit(first, user)
			waitForPressure(t, ctx, p, func(s Snapshot) bool { return s.PendingWrites == 1 })
			live := submit(ctx, user)
			aborted, leave := context.WithCancel(ctx)
			departed := submit(aborted, user)
			waitForPressure(t, ctx, p, func(s Snapshot) bool { return s.Joined == 2 })
			leave()
			if e := <-departed; !errors.Is(e, context.Canceled) {
				t.Fatalf("canceled follower: %v", e)
			}
			// The foreign caller must run its own authorization check.
			foreign := submit(ctx, "00000000-0000-0000-0000-000000000000")
			waitForPressure(t, ctx, p, func(s Snapshot) bool { return s.PendingWrites == 2 })
			if cancelFirst {
				stop()
				if err := <-writer; !errors.Is(err, context.Canceled) {
					t.Fatalf("canceled leader: %v", err)
				}
			}
			select {
			case <-live:
				t.Fatal("follower returned before durable write")
			default:
			}
			if err := held.Close(); err != nil {
				t.Fatal(err)
			}
			if !cancelFirst {
				if err := <-writer; err != ErrBusy {
					t.Fatal(err)
				}
			}
			if err := <-live; err != ErrBusy {
				t.Fatalf("live follower lost intent: %v", err)
			}
			if err := <-foreign; err != ErrNotFound {
				t.Fatalf("shared a foreign decision: %v", err)
			}
			if s := p.Stats(); s.Joined != 2 || s.PendingWrites != 0 || s.CapacityDeferred != 4 || s.Active != 2 {
				t.Fatal(s)
			}
			p.leave(time.Millisecond, nil)
			p.leave(time.Millisecond, nil)
			if err := svc.RecoverOne(ctx); err != nil {
				t.Fatal(err)
			}
			if err := svc.RecoverOne(ctx); err != nil {
				t.Fatal(err)
			}
			var valid bool
			if err := db.QueryRowContext(ctx, `SELECT fence=1 AND NOT requested AND lease_until IS NULL AND
 (SELECT count(*) FROM sync_publications)=1 AND (SELECT count(*) FROM ledger_changes)=1
 FROM sync_state WHERE item_id=$1`, item).Scan(&valid); err != nil || !valid {
				t.Fatal("expected one durable follow-up", err)
			}
		})
	}
}

func TestIntentClosesBeforeSQL(t *testing.T) {
	db := integrationDB(t)
	user, item, _ := fixture(t, db)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	key := intentKey{db, item, user}
	p := NewPressure()
	// Nested arrival at the boundary of the first SQL call must execute its
	// own write. A lease may already have consumed the earlier pending bit.
	calls := 0
	err := p.queueOnly(ctx, key, func(*sql.Conn) error {
		calls++
		return p.queueOnly(ctx, key, func(*sql.Conn) error { calls++; return nil })
	})
	if err != nil || calls != 2 || p.Stats().Joined != 0 {
		t.Fatal("joined after SQL began", calls, err)
	}
}

func TestRateLimitObservation(t *testing.T) {
	db := integrationDB(t)
	user, item, key := fixture(t, db)
	p := NewPressure()
	for _, delay := range []string{"1", "60"} {
		t.Run(delay, func(t *testing.T) {
			calls := 0
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				calls++
				if calls == 1 {
					w.Header().Set("Retry-After", delay)
					w.WriteHeader(http.StatusTooManyRequests)
					return
				}
				_, _ = w.Write([]byte(`{"next_cursor":"recovered"}`))
			}))
			defer server.Close()
			svc := Service{DB: db, Key: key, Pressure: p, Provider: &Client{URL: server.URL, HTTP: server.Client()}, Pause: noWait}
			ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
			defer cancel()
			_, err := svc.Sync(ctx, item, user)
			if delay == "1" {
				if err != nil || p.Stats().Throttles != 1 || p.Stats().Errors != 0 {
					t.Fatal("short throttle not observed", err, p.Stats())
				}
				return
			}
			var api *APIError
			if !errors.As(err, &api) || !api.Throttled || p.Stats().Throttles != 2 || p.Stats().Limit != 1 {
				t.Fatal("lost long throttle", err, p.Stats())
			}
			if err := svc.RecoverOne(ctx); err != nil {
				t.Fatal(err)
			}
			var held bool
			if err := db.QueryRowContext(ctx, `SELECT requested AND failures=1 AND retry_at>now()+interval '50 seconds'
  AND lease_until IS NULL AND (SELECT count(*) FROM sync_publications)=1 FROM sync_state WHERE item_id=$1`, item).Scan(&held); err != nil || !held {
				t.Fatal("long retry not deferred", err)
			}
		})
	}
}

// A failed writer is not evidence that a follow-up was recorded. Every
// waiting caller must see a failure, never an optimistic busy response.
func TestIntentWriteFailure(t *testing.T) {
	db := integrationDB(t)
	user, item, _ := fixture(t, db)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	db.SetMaxOpenConns(1)
	held, err := db.Conn(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer held.Close()
	p := NewPressure()
	done := make(chan error, 2)
	submit := func() {
		done <- p.queueOnly(ctx, intentKey{db, item, user}, func(c *sql.Conn) error {
			_, err := c.ExecContext(ctx, "SELECT 1/0")
			return err
		})
	}
	go submit()
	waitForPressure(t, ctx, p, func(s Snapshot) bool { return s.PendingWrites == 1 })
	go submit()
	waitForPressure(t, ctx, p, func(s Snapshot) bool { return s.Joined == 1 })
	if err := held.Close(); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		var failure interface{ SQLState() string }
		if err := <-done; !errors.As(err, &failure) || failure.SQLState() != "22012" {
			t.Fatalf("expected the SQL failure, got %v", err)
		}
	}
	if p.Stats().PendingWrites != 0 {
		t.Fatal("write retained after failure")
	}
}
