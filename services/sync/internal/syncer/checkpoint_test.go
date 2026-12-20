package syncer

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"
)

func checkpointStart() Page {
	return Page{Accounts: []Account{account()}, Added: []Transaction{txEntry("first-private", "12.50")}, HasMore: true, NextCursor: "private-page-two"}
}

// Exercise an abrupt exit without executing any of the service's deferred cleanup.
func TestWorkerProcessResume(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
	defer cancel()
	if item := os.Getenv("MF_TEST_CHILD_ITEM"); item != "" {
		db, err := sql.Open("postgres", os.Getenv("TEST_DATABASE_URL"))
		if err != nil {
			t.Fatal(err)
		}
		s := Service{DB: db, Key: []byte(strings.Repeat("a", 32)), Pause: noWait, Provider: &fake{fn: func(c string, n int) (Page, error) {
			if c == "persisted" {
				return checkpointStart(), nil
			}
			if c == "private-page-two" {
				os.Exit(77)
			}
			return Page{}, errors.New("bad cursor")
		}}}
		_, err = s.Sync(ctx, item, os.Getenv("MF_TEST_CHILD_USER"))
		t.Fatalf("child did not stop between pages: %v", err)
	}
	db := integrationDB(t)
	user, item, key := fixture(t, db)
	cmd := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestWorkerProcessResume$")
	cmd.Env = append(os.Environ(), "MF_TEST_CHILD_ITEM="+item, "MF_TEST_CHILD_USER="+user)
	out, err := cmd.CombinedOutput()
	var exit *exec.ExitError
	if !errors.As(err, &exit) || exit.ExitCode() != 77 {
		t.Fatalf("worker %v: %s", err, out)
	}
	if c, n := state(t, db, item); c != "persisted" || n != 0 {
		t.Fatal("partial ledger visible")
	}
	var raw []byte
	if e := db.QueryRow("SELECT payload FROM sync_checkpoints WHERE item_id=$1", item).Scan(&raw); e != nil || len(raw) == 0 || bytes.Contains(raw, []byte("first-private")) || bytes.Contains(raw, []byte("private-page-two")) {
		t.Fatal("checkpoint missing or plain")
	}
	if _, err = db.Exec("UPDATE sync_state SET lease_until=now()-interval '1 minute' WHERE item_id=$1", item); err != nil {
		t.Fatal(err)
	}
	svc := Service{DB: db, Key: key, Pause: noWait, Provider: &fake{fn: func(c string, n int) (Page, error) {
		if c != "private-page-two" || n != 1 {
			return Page{}, errors.New("re-fetched a staged page")
		}
		return Page{Added: []Transaction{txEntry("second", "5.50")}, NextCursor: "published"}, nil
	}}}
	start := time.Now()
	if err = svc.RecoverOne(ctx); err != nil {
		t.Fatal(err)
	}
	t.Logf("RECOVERY after_forced_expiry_us=%d", time.Since(start).Microseconds())
	if err = svc.RecoverOne(ctx); err != nil {
		t.Fatal(err)
	}
	if c, n := state(t, db, item); c != "published" || n != 2 {
		t.Fatal("incomplete recovery")
	}
	var pages, pubs int
	if err = db.QueryRow("SELECT (SELECT count(*) FROM sync_checkpoints WHERE item_id=$1),(SELECT count(*) FROM sync_publications WHERE item_id=$1)", item).Scan(&pages, &pubs); err != nil || pages != 0 || pubs != 1 {
		t.Fatal("expected zero retained pages and one publication")
	}
	t.Log("one staged page, zero visible rows, one remaining fetch, two rows published once")
}

func TestDiscardInvalidCheckpoint(t *testing.T) {
	for _, scenario := range []string{"expired", "corrupt", "disconnect", "mutation", "cycle"} {
		t.Run(scenario, func(t *testing.T) {
			db := integrationDB(t)
			user, item, key := fixture(t, db)
			ctx := context.Background()
			s := Service{DB: db, Key: key, Pause: noWait, Provider: &fake{fn: func(c string, n int) (Page, error) {
				if c == "persisted" {
					return checkpointStart(), nil
				}
				if scenario == "cycle" {
					return Page{HasMore: true, NextCursor: "persisted"}, nil
				}
				return Page{}, errors.New("interruption")
			}}}
			if _, e := s.Sync(ctx, item, user); e == nil {
				t.Fatal("interrupted import succeeded")
			}
			update := func(q string) {
				t.Helper()
				if _, e := db.Exec(q+" WHERE item_id=$1", item); e != nil {
					t.Fatal(e)
				}
			}
			switch scenario {
			case "expired":
				update("UPDATE sync_checkpoints SET staged_at=now()-interval '2 hours'")
			case "corrupt":
				update("UPDATE sync_checkpoints SET payload='bad'")
			case "disconnect":
				if _, e := db.Exec("UPDATE plaid_items SET status='disconnecting' WHERE id=$1", item); e != nil {
					t.Fatal(e)
				}
			}
			if scenario != "disconnect" {
				s.Provider = &fake{fn: func(c string, n int) (Page, error) {
					if scenario == "mutation" && c == "private-page-two" {
						return Page{}, &APIError{Code: MutationCode}
					}
					if c != "persisted" {
						return Page{}, errors.New("expected clean restart")
					}
					return Page{NextCursor: "fresh"}, nil
				}}
				if _, e := s.Sync(ctx, item, user); e != nil {
					t.Fatal(e)
				}
				if c, n := state(t, db, item); c != "fresh" || n != 0 {
					t.Fatal("discarded activity leaked")
				}
			}
			var left int
			if e := db.QueryRow("SELECT count(*) FROM sync_checkpoints WHERE item_id=$1", item).Scan(&left); e != nil || left != 0 {
				t.Fatal("retained invalid checkpoint")
			}
		})
	}
}
