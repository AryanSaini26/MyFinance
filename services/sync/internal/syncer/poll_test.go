package syncer

import (
	"context"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestScheduleDue(t *testing.T) {
	db := integrationDB(t)
	_, item, key := fixture(t, db)
	ctx := context.Background()
	provider := &fake{fn: func(c string, n int) (Page, error) {
		return Page{Accounts: []Account{account()}, Added: []Transaction{txEntry("p", "9.50")}, NextCursor: "poll"}, nil
	}}
	svc := Service{DB: db, Key: key, Provider: provider, Pause: noWait}
	if _, e := svc.ScheduleDue(ctx, time.Minute); e == nil {
		t.Fatal("unsafe poll interval accepted")
	}
	var wg sync.WaitGroup
	var total atomic.Int64
	for i := 0; i < 4; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			n, e := svc.ScheduleDue(ctx, time.Hour)
			if e != nil {
				t.Error(e)
			}
			total.Add(n)
		}()
	}
	wg.Wait()
	if total.Load() != 1 {
		t.Fatalf("queued %d duplicate or lost jobs", total.Load())
	}
	if e := svc.RecoverOne(ctx); e != nil {
		t.Fatal(e)
	}
	if c, n := state(t, db, item); n != 1 || c != "poll" {
		t.Fatal("worker did not publish")
	}
	check := func(want int64) {
		t.Helper()
		n, e := svc.ScheduleDue(ctx, time.Hour)
		if e != nil || n != want {
			t.Fatalf("scheduled %d want %d %v", n, want, e)
		}
	}
	check(0)
	update := func(sql string) {
		t.Helper()
		if _, e := db.Exec(sql+" WHERE item_id=$1", item); e != nil {
			t.Fatal(e)
		}
	}
	update("UPDATE sync_state SET last_synced_at=now()-interval '2 hours', failures=5")
	check(0)
	update("UPDATE sync_state SET failures=0, retry_at=now()+interval '1 hour'")
	check(0)
	update("UPDATE sync_state SET retry_at=now(), lease_until=now()+interval '1 hour'")
	check(0)
	update("UPDATE sync_state SET lease_until=NULL")
	check(1)
	check(0)
}
