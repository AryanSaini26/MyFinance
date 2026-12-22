package syncer

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"
)

// Replay both provider events after restoring a post-commit snapshot.
// Each delivery is a new successful sync but must leave the economic facts intact.
type restoredPages struct{ calls int }

func (p *restoredPages) Fetch(_ context.Context, token, cursor string) (Page, error) {
	p.calls++
	if cursor != "done-"+token {
		return Page{}, errors.New("completed sync did not retain its cursor")
	}
	return Page{Accounts: []Account{account()}, Added: []Transaction{
		txEntry(token+"-1", "12.50"), txEntry(token+"-2", "5.50"),
	}, NextCursor: cursor}, nil
}

func TestRestoredRedelivery(t *testing.T) {
	if os.Getenv("MF_RESTORE") != "redeliver" {
		t.Skip("requires post-recovery backup")
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	db, err := sql.Open("postgres", os.Getenv("TEST_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var name string
	if err = db.QueryRowContext(ctx, "SELECT current_database()").Scan(&name); err != nil || name != "myfinance_restore_test" {
		t.Fatal("use an isolated restore database", err)
	}
	fingerprint := func(fence int) string {
		t.Helper()
		var snapshot string
		var valid bool
		err := db.QueryRowContext(ctx, `SELECT string_agg(
        concat_ws(':',t.id,t.canonical_id,t.user_id,t.item_id,t.plaid_transaction_id,t.amount,t.currency,l.sequence),
        ',' ORDER BY t.id), count(*)=2*$1 AND count(DISTINCT t.canonical_id)=2*$1
        AND count(DISTINCT t.user_id)=$1 AND count(DISTINCT t.item_id)=$1
        AND (SELECT count(*) FROM transactions)=2*$1
        AND (SELECT count(*) FROM ledger_changes)=2*$1
        AND (SELECT count(*) FROM sync_publications)=$1*($2-1)
        AND NOT EXISTS (SELECT 1 FROM sync_checkpoints)
        FROM transactions t JOIN plaid_items i ON i.id=t.item_id AND i.user_id=t.user_id
        JOIN sync_state s ON s.item_id=i.id
        JOIN ledger_changes l ON l.transaction_id=t.id AND l.amount=t.amount AND l.user_id=t.user_id
        WHERE s.cursor='done-'||i.plaid_item_id AND s.fence=$2 AND s.failures=0
        AND s.lease_until IS NULL AND NOT s.requested AND NOT t.pending AND t.removed_at IS NULL
        AND (SELECT count(*) FROM sync_publications p WHERE p.item_id=i.id)=$2-1
        AND ((t.amount=-12.50 AND t.plaid_transaction_id=i.plaid_item_id||'-1') OR
             (t.amount=-5.50 AND t.plaid_transaction_id=i.plaid_item_id||'-2'))`,
			restoreCount, fence).Scan(&snapshot, &valid)
		if err != nil || !valid {
			t.Fatal("invalid restore", fence, err)
		}
		return snapshot
	}
	before := fingerprint(2)
	feed := &restoredPages{}
	service := Service{DB: db, Key: []byte(strings.Repeat("a", 32)), Provider: feed}
	for j := 0; j < restoreCount; j++ {
		var item, user string
		if err = db.QueryRowContext(ctx, "SELECT id,user_id FROM plaid_items WHERE plaid_item_id=$1", fmt.Sprintf("restore-%02d", j)).Scan(&item, &user); err != nil {
			t.Fatal(err)
		}
		if _, err = service.Sync(ctx, item, user); err != nil {
			t.Fatal(err)
		}
	}
	if fingerprint(3) != before || feed.calls != restoreCount {
		t.Fatal("redelivery changed the ledger or repeated a fetch")
	}
	t.Logf("REDELIVER tenants=%d provider_calls=%d repeated_events=%d new_rows=0 new_events=0", restoreCount, feed.calls, 2*restoreCount)
}
