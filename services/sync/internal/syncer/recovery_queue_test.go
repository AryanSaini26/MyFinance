package syncer

import (
	"context"
	"os"
	"strings"
	"testing"
	"time"
)

func TestRecoverySkipsLockedHead(t *testing.T) {
	if os.Getenv("TEST_DATABASE_URL") == "" {
		t.Skip("requires a disposable PostgreSQL database")
	}
	db := integrationDB(t)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	key := []byte(strings.Repeat("a", 32))
	var items [2]string
	for i, name := range []string{"first@example.test", "second@example.test"} {
		var user string
		if err := db.QueryRowContext(ctx, "INSERT INTO users(email,password_hash) VALUES($1,'test') RETURNING id", name).Scan(&user); err != nil {
			t.Fatal(err)
		}
		if err := db.QueryRowContext(ctx, "INSERT INTO plaid_items(user_id,plaid_item_id,institution_name,access_token_encrypted) VALUES($1,$2,'test',$3) RETURNING id", user, name, encryptTest(t, key, name)).Scan(&items[i]); err != nil {
			t.Fatal(err)
		}
		if _, err := db.ExecContext(ctx, "INSERT INTO sync_state(item_id,cursor,requested,retry_at) VALUES($1,'persisted',true,now()-$2::int*interval '1 minute')", items[i], 2-i); err != nil {
			t.Fatal(err)
		}
	}
	lock, err := db.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer lock.Rollback()
	if _, err = lock.ExecContext(ctx, "SELECT item_id FROM sync_state WHERE item_id=$1 FOR UPDATE", items[0]); err != nil {
		t.Fatal(err)
	}
	s := Service{DB: db, Key: key, Pressure: NewPressure(), Provider: burstProvider{1, false}}
	poll := func() {
		t.Helper()
		if err := s.RecoverOne(ctx); err != nil {
			t.Fatal(err)
		}
	}
	poll()
	if c, n := state(t, db, items[1]); c != "seen-burst-001" || n != 1 {
		t.Fatal("unlocked item did not progress", c, n)
	}
	for i := 0; i < 20; i++ {
		poll()
	}
	if p := s.Pressure.Stats(); p.Active != 0 || p.Completed != 1 || p.Limit != 2 {
		t.Fatalf("idle polls skewed admission: %+v", p)
	}
	if err := lock.Rollback(); err != nil {
		t.Fatal(err)
	}
	poll()
	poll()
	var count, distinct int
	if err := db.QueryRowContext(ctx, "SELECT count(*),count(DISTINCT item_id) FROM sync_publications").Scan(&count, &distinct); err != nil || count != 2 || distinct != 2 {
		t.Fatal("expected one publication per item", count, distinct, err)
	}
}

// A recently served owner has an older due row, but their other, idle item
// was just synced. The owner with no prior success must still go first.
func TestRecoveryIncludesIdleSiblingHistory(t *testing.T) {
	if os.Getenv("TEST_DATABASE_URL") == "" {
		t.Skip("requires a disposable PostgreSQL database")
	}
	db := integrationDB(t)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	key := []byte(strings.Repeat("a", 32))
	var items [2]string
	for i, name := range []string{"first@example.test", "second@example.test"} {
		var user string
		if err := db.QueryRowContext(ctx, "INSERT INTO users(email,password_hash) VALUES($1,'test') RETURNING id", name).Scan(&user); err != nil {
			t.Fatal(err)
		}
		if err := db.QueryRowContext(ctx, "INSERT INTO plaid_items(user_id,plaid_item_id,institution_name,access_token_encrypted) VALUES($1,$2,'test',$3) RETURNING id", user, name, encryptTest(t, key, name)).Scan(&items[i]); err != nil {
			t.Fatal(err)
		}
		if _, err := db.ExecContext(ctx, "INSERT INTO sync_state(item_id,cursor,requested,retry_at) VALUES($1,'persisted',true,now()-$2::int*interval '1 minute')", items[i], 2-i); err != nil {
			t.Fatal(err)
		}
	}
	_, err := db.ExecContext(ctx, `WITH sibling AS (
 INSERT INTO plaid_items(user_id,plaid_item_id,institution_name,access_token_encrypted)
 SELECT user_id,'idle-sibling','test',access_token_encrypted FROM plaid_items WHERE id=$1
 RETURNING id
 ) INSERT INTO sync_state(item_id,last_synced_at,requested) SELECT id,now(),false FROM sibling`, items[0])
	if err != nil {
		t.Fatal(err)
	}
	s := Service{DB: db, Key: key, Provider: burstProvider{1, false}}
	if err := s.RecoverOne(ctx); err != nil {
		t.Fatal(err)
	}
	if c, n := state(t, db, items[1]); c != "seen-burst-001" || n != 1 {
		t.Fatal("unserved owner did not go first", c, n)
	}
	if c, n := state(t, db, items[0]); c != "persisted" || n != 0 {
		t.Fatal("recently served owner jumped the queue", c, n)
	}
}
