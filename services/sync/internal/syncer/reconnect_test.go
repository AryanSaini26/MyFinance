package syncer

import (
	"context"
	"database/sql"
	"errors"
	"os"
	"testing"
	"time"
)

// The runner restarts only the disposable CI service. This client stays alive.
func TestDatabaseReturn(t *testing.T) {
	dir := os.Getenv("MF_RECONNECT_DIR")
	if dir == "" {
		t.Skip("requires external CI database restart")
	}
	db := integrationDB(t)
	user, item, key := fixture(t, db)
	s := Service{DB: db, Provider: burstProvider{1, false}, Key: key, Pressure: NewPressure()}
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	if _, err := s.Sync(ctx, item, user); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec("UPDATE sync_state SET requested=true,retry_at=now() WHERE item_id=$1", item); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(dir+"/ready", []byte("ready"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := burstWait(ctx, dir+"/offline"); err != nil {
		t.Fatal(err)
	}
	if err := s.RecoverOne(ctx); err == nil {
		t.Fatal("offline database accepted a claim")
	}
	if err := burstWait(ctx, dir+"/online"); err != nil {
		t.Fatal(err)
	}
	start := time.Now()
	if err := s.RecoverOne(ctx); err != nil {
		t.Fatal(err)
	}
	var pending bool
	if err := db.QueryRow("SELECT requested FROM sync_state WHERE item_id=$1", item).Scan(&pending); err != nil || pending {
		t.Fatal(err, pending)
	}
	if _, n := state(t, db, item); n != 1 {
		t.Fatal("redelivery duplicated a row", n)
	}
	t.Logf("RETURN replay_ms=%d rows=1 pending=0", time.Since(start).Milliseconds())
}

func TestSlowLockCancelsAndRecovers(t *testing.T) {
	db := integrationDB(t)
	user, item, key := fixture(t, db)
	ctx := context.Background()
	s := Service{DB: db, Key: key, Provider: burstProvider{2, false}}
	lock, err := db.BeginTx(ctx, &sql.TxOptions{})
	if err != nil {
		t.Fatal(err)
	}
	defer lock.Rollback()
	if _, err := lock.Exec("SELECT item_id FROM sync_state FOR UPDATE"); err != nil {
		t.Fatal(err)
	}
	short, cancel := context.WithTimeout(ctx, 120*time.Millisecond)
	defer cancel()
	if _, err = s.Sync(short, item, user); err == nil || !errors.Is(short.Err(), context.DeadlineExceeded) {
		t.Fatal("expected blocked write to time out", err)
	}
	if err = lock.Rollback(); err != nil {
		t.Fatal(err)
	}
	if _, err = s.Sync(ctx, item, user); err != nil {
		t.Fatal(err)
	}
	if _, n := state(t, db, item); n != 1 {
		t.Fatal("replay after cancelled write", n)
	}
}
