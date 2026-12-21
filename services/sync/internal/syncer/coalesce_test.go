package syncer

import (
	"context"
	"testing"
	"time"
)

// Row versions distinguish one pending bit from dozens of redundant UPDATEs.
// Holding a real lease also isolates submission from provider and publication I/O.
func TestCoalescePendingSync(t *testing.T) {
	db := integrationDB(t)
	user, item, key := fixture(t, db)
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	if _, err := db.ExecContext(ctx, "UPDATE sync_state SET requested=false,lease_until=now()+interval '2 minutes' WHERE item_id=$1", item); err != nil {
		t.Fatal(err)
	}
	s := Service{DB: db, Key: key, Pressure: NewPressure(), Provider: burstProvider{1, false}}
	if _, err := s.Sync(ctx, item, user); err != ErrBusy {
		t.Fatal("expected a queued follow-up", err)
	}
	version := func() string {
		t.Helper()
		var v string
		if err := db.QueryRowContext(ctx, "SELECT xmin::text FROM sync_state WHERE item_id=$1 AND requested", item).Scan(&v); err != nil {
			t.Fatal(err)
		}
		return v
	}
	before := version()
	const duplicates = 64
	errs := make(chan error, duplicates)
	for i := 0; i < duplicates; i++ {
		go func() {
			_, err := s.Sync(ctx, item, user)
			errs <- err
		}()
	}
	for i := 0; i < duplicates; i++ {
		if err := <-errs; err != ErrBusy {
			t.Errorf("expected busy, got %v", err)
		}
	}
	if after := version(); before != after {
		t.Fatalf("duplicate trigger rewrote pending intent: %s -> %s", before, after)
	}
	if st := s.Pressure.Stats(); st.Completed != 0 || st.Peak != 0 {
		t.Fatalf("leased duplicates reached claim admission: %+v", st)
	}
	if _, err := s.Sync(ctx, item, "00000000-0000-0000-0000-000000000000"); err != ErrNotFound {
		t.Fatal("foreign owner observed lease state", err)
	}
	if _, err := db.ExecContext(ctx, "UPDATE sync_state SET lease_until=NULL WHERE item_id=$1", item); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		if err := s.RecoverOne(ctx); err != nil {
			t.Fatal(err)
		}
	}
	var count int
	if err := db.QueryRowContext(ctx, "SELECT count(*) FROM sync_publications WHERE item_id=$1", item).Scan(&count); err != nil || count != 1 {
		t.Fatal("expected exactly one follow-up publication", count, err)
	}
	t.Logf("%d simultaneous retries, unchanged pending row version, one follow-up", duplicates)
}

func TestCoalesceExplicitRetry(t *testing.T) {
	db := integrationDB(t)
	user, item, key := fixture(t, db)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if _, err := db.ExecContext(ctx, "UPDATE sync_state SET requested=true,failures=5,retry_at=now()+interval '1 hour' WHERE item_id=$1", item); err != nil {
		t.Fatal(err)
	}
	s := Service{DB: db, Key: key, Provider: burstProvider{1, false}}
	if err := s.RecoverOne(ctx); err != nil {
		t.Fatal(err)
	}
	if c, n := state(t, db, item); c != "persisted" || n != 0 {
		t.Fatal("automatic recovery bypassed backoff", c, n)
	}
	if _, err := s.Sync(ctx, item, user); err != nil {
		t.Fatal(err)
	}
	if c, n := state(t, db, item); c != "seen-burst-001" || n != 1 {
		t.Fatal("explicit retry did not publish", c, n)
	}
}
