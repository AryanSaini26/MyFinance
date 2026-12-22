package syncer

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

const restoreCount = 12

// First page commits a private checkpoint. The worker dies on the second call.
// After a cold restore, even one repeated first-page fetch fails the drill.
type restoreFeed struct {
	stage bool
	calls atomic.Int32
}

func (f *restoreFeed) Fetch(_ context.Context, token, cursor string) (Page, error) {
	f.calls.Add(1)
	if f.stage {
		if cursor == "persisted" {
			return Page{Accounts: []Account{account()}, Added: []Transaction{txEntry(token+"-1", "12.50")}, HasMore: true, NextCursor: "more-" + token}, nil
		}
		if cursor == "more-"+token {
			proc, e := os.FindProcess(os.Getpid())
			if e != nil {
				return Page{}, e
			}
			return Page{}, proc.Kill()
		}
	} else if cursor == "more-"+token {
		return Page{Added: []Transaction{txEntry(token+"-2", "5.50")}, NextCursor: "done-" + token}, nil
	}
	return Page{}, errors.New("unexpected provider cursor")
}

// Each phase runs against a different disposable PostgreSQL cluster.
// No time or queue state is manipulated on either side of the backup.
func TestColdRestore(t *testing.T) {
	phase := os.Getenv("MF_RESTORE")
	if phase == "" {
		t.Skip("opt-in disposable cold restore")
	}
	if phase != "stage" && phase != "restore" {
		t.Fatal("unknown phase")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 190*time.Second)
	defer cancel()
	db, e := sql.Open("postgres", os.Getenv("TEST_DATABASE_URL"))
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	var name string
	if err := db.QueryRowContext(ctx, "SELECT current_database()").Scan(&name); err != nil || name != "myfinance_restore_test" {
		t.Fatal("requires isolated myfinance_restore_test database", err)
	}
	key := []byte(strings.Repeat("a", 32))
	feed := &restoreFeed{stage: phase == "stage"}
	s := Service{DB: db, Key: key, Provider: feed, Pressure: NewPressure()}
	if phase == "stage" {
		if os.Getenv("MF_RESTORE_CHILD") == "yes" {
			t.Fatal("expected process termination on second fetch", s.RecoverOne(ctx))
		}
		var empty bool
		if err := db.QueryRowContext(ctx, "SELECT NOT EXISTS(SELECT 1 FROM users)").Scan(&empty); err != nil || !empty {
			t.Fatal("requires empty migrated cluster", err)
		}
		for i := 0; i < restoreCount; i++ {
			id := fmt.Sprintf("restore-%02d", i)
			_, e = db.ExecContext(ctx, `WITH u AS (INSERT INTO users(email,password_hash) VALUES($1,'test') RETURNING id),
    i AS (INSERT INTO plaid_items(user_id,plaid_item_id,institution_name,access_token_encrypted) SELECT id,$2,'demo',$3 FROM u RETURNING id)
    INSERT INTO sync_state(item_id,cursor,requested) SELECT id,'persisted',true FROM i`, id+"@example.test", id, encryptTest(t, key, id))
			if e != nil {
				t.Fatal(e)
			}
			cmd := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestColdRestore$")
			cmd.Env = append(os.Environ(), "MF_RESTORE_CHILD=yes")
			out, err := cmd.CombinedOutput()
			var exit *exec.ExitError
			if !errors.As(err, &exit) || exit.ExitCode() != -1 || ctx.Err() != nil {
				t.Fatalf("stage %d: %v %s", i, err, out)
			}
		}
	}
	var n int
	e = db.QueryRowContext(ctx, `SELECT count(*) FROM sync_state s JOIN sync_checkpoints c ON s.item_id=c.item_id
 WHERE c.page_number=1 AND s.fence=1 AND s.cursor='persisted' AND s.lease_until IS NOT NULL
 AND NOT EXISTS(SELECT 1 FROM transactions) AND NOT EXISTS(SELECT 1 FROM ledger_changes)
 AND NOT EXISTS(SELECT 1 FROM sync_publications)`).Scan(&n)
	if e != nil || n != restoreCount {
		t.Fatal("incomplete backup or premature publication", n, e)
	}
	t.Logf("RESTORE phase=%s staged=%d visible=0", phase, n)
	if phase == "stage" {
		return
	}
	start := time.Now()
	run, stop := context.WithCancel(ctx)
	done := make(chan struct{})
	go func() {
		defer close(done)
		s.RunRecoveryPool(run, 2, "", func(err error) { t.Errorf("claim: %v", err) })
	}()
	defer func() { stop(); <-done }()
	for {
		if err := db.QueryRowContext(ctx, "SELECT count(*) FROM sync_publications").Scan(&n); err != nil {
			t.Fatal(err)
		}
		if n >= restoreCount {
			break
		}
		time.Sleep(25 * time.Millisecond)
	}
	// Leave the worker alive for a second poll, then check persistent invariants.
	elapsed := time.Since(start)
	time.Sleep(250 * time.Millisecond)
	stop()
	<-done
	if err := s.RecoverOne(ctx); err != nil {
		t.Fatal(err)
	}
	var valid bool
	e = db.QueryRowContext(ctx, `SELECT count(*)=$1 AND count(distinct i.user_id)=$1
 AND (SELECT count(*) FROM transactions)=2*$1
 AND (SELECT count(*) FROM ledger_changes)=2*$1
 AND (SELECT count(*) FROM sync_publications)=$1
 AND (SELECT count(DISTINCT e.transaction_id) FROM ledger_changes e
 JOIN transactions t ON t.id=e.transaction_id WHERE t.user_id=e.user_id AND t.amount=e.amount
 AND t.currency=e.currency AND t.removed_at IS NULL AND NOT t.pending)=2*$1
 AND NOT EXISTS(SELECT 1 FROM sync_checkpoints)
 FROM plaid_items i JOIN sync_state s ON s.item_id=i.id
 WHERE s.cursor='done-'||i.plaid_item_id AND s.fence=2 AND NOT s.requested AND s.lease_until IS NULL
 AND (SELECT count(*) FROM sync_publications p WHERE p.item_id=i.id)=1
 AND (SELECT count(*) FROM transactions t WHERE t.item_id=i.id AND t.user_id=i.user_id AND
 ((t.amount=-12.50 AND t.plaid_transaction_id=i.plaid_item_id||'-1') OR
 (t.amount=-5.50 AND t.plaid_transaction_id=i.plaid_item_id||'-2')))=2`, restoreCount).Scan(&valid)
	if e != nil || !valid || feed.calls.Load() != restoreCount {
		t.Fatalf("reconciliation failed: %v %v calls=%d", valid, e, feed.calls.Load())
	}
	t.Logf("RESTORE publications=%d rows=%d events=%d provider_calls=%d recovery_ms=%d", n, 2*n, 2*n, feed.calls.Load(), elapsed.Milliseconds())
}
