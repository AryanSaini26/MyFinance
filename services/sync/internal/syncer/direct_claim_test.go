package syncer

import (
	"context"
	"errors"
	"testing"
	"time"
)

// A direct claim must not expose a pending-only intermediate update. A second
// trigger arriving during Fetch must survive publication and be taken once.
func TestDirectClaimAndFollowUp(t *testing.T) {
	db := integrationDB(t)
	user, item, key := fixture(t, db)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if _, err := db.ExecContext(ctx, `
 CREATE OR REPLACE FUNCTION test_reject_split_claim() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN RAISE EXCEPTION 'idle request queued separately from claim'; END $$;
 CREATE TRIGGER test_reject_split_claim BEFORE UPDATE ON sync_state FOR EACH ROW
 WHEN (OLD.lease_until IS NULL AND NEW.requested)
 EXECUTE FUNCTION test_reject_split_claim()`); err != nil {
		t.Fatal(err)
	}
	defer db.Exec("DROP TRIGGER test_reject_split_claim ON sync_state; DROP FUNCTION test_reject_split_claim()")

	p := NewPressure()
	s := Service{DB: db, Key: key, Pressure: p}
	check := func(fence int, live, pending bool) {
		t.Helper()
		var ok bool
		if err := db.QueryRowContext(ctx, `SELECT fence=$2 AND coalesce(lease_until>now(),false)=$3 AND requested=$4
 FROM sync_state WHERE item_id=$1`, item, fence, live, pending).Scan(&ok); err != nil || !ok {
			t.Fatalf("expected fence=%d live=%t pending=%t: %v", fence, live, pending, err)
		}
	}
	s.Provider = &fake{fn: func(cursor string, call int) (Page, error) {
		if call == 1 {
			check(1, true, false)
			if _, err := s.Sync(ctx, item, user); err != ErrBusy {
				t.Fatalf("follow-up: %v", err)
			}
			check(1, true, true)
			if st := p.Stats(); st.Active != 1 || st.Completed != 0 || st.Peak != 1 {
				t.Fatalf("duplicate trained admission: %+v", st)
			}
		}
		return (burstProvider{1, false}).Fetch(ctx, "", cursor)
	}}
	if _, err := s.Sync(ctx, item, user); err != nil {
		t.Fatal(err)
	}
	check(1, false, true)
	for i := 0; i < 2; i++ {
		if err := s.RecoverOne(ctx); err != nil {
			t.Fatal(err)
		}
	}
	check(2, false, false)
	var publications, events int
	if err := db.QueryRowContext(ctx, `SELECT (SELECT count(*) FROM sync_publications WHERE item_id=$1),
 (SELECT count(*) FROM ledger_changes)`, item).Scan(&publications, &events); err != nil || publications != 2 || events != 1 {
		t.Fatalf("publications=%d events=%d: %v", publications, events, err)
	}
	if st := p.Stats(); st.Active != 0 || st.Completed != 2 || st.Limit != 2 {
		t.Fatalf("admission after recovery: %+v", st)
	}
}

// Reservations cover SQL in progress, never train the controller on a miss,
// and compete with recovery for the same bounded capacity.
func TestDirectClaimReservation(t *testing.T) {
	db := integrationDB(t)
	user, item, key := fixture(t, db)
	p := NewPressure()
	s := Service{DB: db, Key: key, Pressure: p, Provider: burstProvider{1, false}}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := s.Sync(ctx, item, user); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
	if _, err := s.Sync(context.Background(), item, "00000000-0000-0000-0000-000000000000"); err != ErrNotFound {
		t.Fatal(err)
	}
	if st := p.Stats(); st.Active != 0 || st.Peak != 0 || st.Completed != 0 || !p.reserve(item) || p.reserve(item) || !p.reserve("other") || p.enter() {
		t.Fatalf("leaked or oversubscribed admission: %+v", st)
	}
	p.resolve("other", false)
	if !p.enter() {
		t.Fatal("release did not restore recovery capacity")
	}
	p.resolve(item, true)
	if p.reserve("third") || p.enter() || p.Stats().Active != 2 {
		t.Fatal(p.Stats())
	}
	p.leave(time.Millisecond, nil)
	p.leave(time.Millisecond, nil)
}

// Both direct requests begin before a competing lease commits. PostgreSQL
// must recheck the post-lock row. Only one reservation may be tied up on
// that key, leaving the second slot for recovery of another owner.
func TestDirectClaimWaitersRespectNewLease(t *testing.T) {
	db := integrationDB(t)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	user, item, key := fixture(t, db)
	other := tenants(t, db, key, 1, false)[0]
	lock, err := db.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer lock.Rollback()
	if _, err = lock.ExecContext(ctx, `UPDATE sync_state SET requested=false, fence=41, lease_until=now()+interval '2 minutes' WHERE item_id=$1`, item); err != nil {
		t.Fatal(err)
	}
	s := Service{DB: db, Key: key, Pressure: NewPressure(), Provider: burstProvider{1, false}}
	done := make(chan error, 2)
	for range 2 {
		go func() { _, err := s.Sync(ctx, item, user); done <- err }()
	}
	// Wait for real database blocking rather than assuming a sleep is long enough.
	for {
		var blocked int
		if err := db.QueryRowContext(ctx, `SELECT count(*) FROM pg_stat_activity WHERE datname=current_database()
 AND cardinality(pg_blocking_pids(pid))>0`).Scan(&blocked); err != nil {
			t.Fatal(err)
		}
		if blocked >= 2 {
			break
		}
		time.Sleep(5 * time.Millisecond)
	}
	if err := s.RecoverOne(ctx); err != nil {
		t.Fatal(err)
	}
	if _, n := state(t, db, other.item); n != 1 {
		t.Fatal("quiet owner did not progress")
	}
	if err := lock.Commit(); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err := <-done; err != ErrBusy {
			t.Fatalf("superseded a live lease: %v", err)
		}
	}
	var ok bool
	if err := db.QueryRowContext(ctx, `SELECT fence=41 AND lease_until>now() AND requested FROM sync_state WHERE item_id=$1`, item).Scan(&ok); err != nil || !ok {
		t.Fatal("lost follow-up or changed competing lease", err)
	}
}
