package syncer

import (
	"context"
	"errors"
	"os"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestAdmission(t *testing.T) {
	p := NewPressure()
	for i := 0; i < 64; i++ {
		if !p.enter() {
			t.Fatal("healthy claim rejected")
		}
		p.leave(time.Millisecond, nil)
	}
	if p.Stats().Limit != 4 {
		t.Fatal(p.Stats())
	}
	var wg sync.WaitGroup
	for i := 0; i < 1000; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			p.enter()
		}()
	}
	wg.Wait()
	if s := p.Stats(); s.Active != 4 || s.Peak != 4 || s.Deferred != 996 {
		t.Fatal(s)
	}
	p.leave(time.Second*2, nil)
	p.leave(time.Millisecond, ErrBusy)
	p.leave(time.Millisecond, errors.New("offline"))
	p.leave(time.Millisecond, nil)
	if s := p.Stats(); s.Active != 0 || s.Limit != 1 || s.Errors != 1 || s.Slow != 1 || s.Busy != 1 {
		t.Fatal(s)
	}
	t.Logf("saturation: %+v", p.Stats())
}

func TestPressureDurableIntent(t *testing.T) {
	if os.Getenv("TEST_DATABASE_URL") == "" {
		t.Skip("requires disposable database")
	}
	db := integrationDB(t)
	user, item, _ := fixture(t, db)
	p := NewPressure()
	p.enter()
	p.enter()
	svc := Service{DB: db, Key: []byte(strings.Repeat("a", 32)), Pressure: p, Provider: burstProvider{1, false}}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if _, err := svc.Sync(ctx, item, user); err != ErrBusy {
		t.Fatal(err)
	}
	var requested bool
	if err := db.QueryRow("SELECT requested FROM sync_state WHERE item_id=$1", item).Scan(&requested); err != nil || !requested {
		t.Fatal(err, requested)
	}
	p.leave(time.Millisecond, nil)
	p.leave(time.Millisecond, nil)
	if err := svc.RecoverOne(ctx); err != nil {
		t.Fatal(err)
	}
	if c, n := state(t, db, item); c != "seen-burst-001" || n != 1 {
		t.Fatal(c, n)
	}
}
