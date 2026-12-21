package syncer

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"
)

func waitForFile(ctx context.Context, path string) error {
	for {
		if _, err := os.Stat(path); err == nil {
			return nil
		} else if !os.IsNotExist(err) {
			return err
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(20 * time.Millisecond):
		}
	}
}

// TestProcessTakeover parks a real OS process inside a provider call, then
// resumes it only after another worker has published using a newer fence.
func TestProcessTakeover(t *testing.T) {
	if os.Getenv("MF_TAKEOVER") != "wall" {
		t.Skip("two-minute PostgreSQL takeover drill")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 170*time.Second)
	defer cancel()
	if dir := os.Getenv("MF_PARKED_WORKER"); dir != "" {
		db, err := sql.Open("postgres", os.Getenv("TEST_DATABASE_URL"))
		if err != nil {
			t.Fatal(err)
		}
		defer db.Close()
		var key []byte
		if err = json.Unmarshal([]byte(os.Getenv("MF_FIXTURE_KEY")), &key); err != nil {
			t.Fatal(err)
		}
		stalled := Service{DB: db, Key: key, Pause: noWait, Provider: &fake{fn: func(c string, n int) (Page, error) {
			if err := os.WriteFile(filepath.Join(dir, "parked"), []byte("ready"), 0600); err != nil {
				return Page{}, err
			}
			if err := waitForFile(ctx, filepath.Join(dir, "published")); err != nil {
				return Page{}, err
			}
			return Page{Accounts: []Account{account()}, Added: []Transaction{txEntry("stale", "99.00")}, NextCursor: "stale"}, nil
		}}}
		if err := stalled.RecoverOne(ctx); !errors.Is(err, ErrBusy) {
			t.Fatalf("late worker result: %v", err)
		}
		t.Log("late publication rejected")
		return
	}
	db := integrationDB(t)
	user, item, key := fixture(t, db)
	if _, err := db.ExecContext(ctx, "UPDATE sync_state SET requested=true WHERE item_id=$1", item); err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	encoded, err := json.Marshal(key)
	if err != nil {
		t.Fatal(err)
	}
	cmd := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestProcessTakeover$", "-test.v")
	cmd.Env = append(os.Environ(), "MF_PARKED_WORKER="+dir, "MF_FIXTURE_KEY="+string(encoded))
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	started := time.Now()
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() {
		if cmd.ProcessState == nil {
			cancel()
			_ = cmd.Wait()
		}
	}()
	if err := waitForFile(ctx, filepath.Join(dir, "parked")); err != nil {
		t.Fatal(err)
	}
	var fence int64
	var remaining float64
	if err := db.QueryRowContext(ctx, "SELECT fence,extract(epoch FROM lease_until-clock_timestamp()) FROM sync_state WHERE item_id=$1", item).Scan(&fence, &remaining); err != nil || remaining <= 0 || remaining > 120 {
		t.Fatal("lease", remaining, err)
	}
	calls := 0
	successor := Service{DB: db, Key: key, Pause: noWait, Provider: &fake{fn: func(c string, n int) (Page, error) {
		calls++
		return Page{Accounts: []Account{account()}, Added: []Transaction{txEntry("successor", "1.25")}, NextCursor: "published"}, nil
	}}}
	if err := successor.RecoverOne(ctx); err != nil || calls != 0 {
		t.Fatal("early takeover", err, calls)
	}
	time.Sleep(time.Duration(remaining*1e9) + 100*time.Millisecond)
	if err := successor.RecoverOne(ctx); err != nil || calls != 1 {
		t.Fatal("missing takeover", err, calls)
	}
	if err := os.WriteFile(filepath.Join(dir, "published"), []byte("done"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := cmd.Wait(); err != nil {
		t.Fatal(err)
	}
	var valid bool
	err = db.QueryRowContext(ctx, `SELECT fence=$2+1 AND cursor='published' AND failures=0 AND NOT requested AND lease_until IS NULL
 AND (SELECT count(*) FROM sync_publications)=1 AND (SELECT count(*) FROM ledger_changes)=1
 AND (SELECT count(*) FROM transactions)=1 AND EXISTS(SELECT 1 FROM transactions WHERE item_id=$1 AND user_id=$3 AND plaid_transaction_id='successor' AND amount=-1.25)
 FROM sync_state WHERE item_id=$1`, item, fence, user).Scan(&valid)
	if err != nil || !valid {
		t.Fatal("published state changed", err)
	}
	t.Logf("TAKEOVER elapsed_s=%.2f processes=2 stale_rejected=1 publications=1 ledger_changes=1", time.Since(started).Seconds())
}
