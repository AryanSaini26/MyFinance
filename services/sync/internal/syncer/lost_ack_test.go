package syncer

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"reflect"
	"strings"
	"testing"
	"time"
)

// TestLostAcknowledgement kills a disposable worker after Sync has returned
// (COMMIT completed), before it can acknowledge delivery to its caller.
// Two successful sync attempts must leave ONE copy of each economic event.
func TestLostAcknowledgement(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	if item := os.Getenv("MF_ACK_ITEM"); item != "" {
		db, err := sql.Open("postgres", os.Getenv("TEST_DATABASE_URL"))
		if err != nil {
			t.Fatal(err)
		}
		cursor := os.Getenv("MF_ACK_CURSOR")
		a := account()
		current := json.Number("95.25")
		a.Balances.Current = &current
		s := Service{DB: db, Key: []byte(strings.Repeat("a", 32)), Pause: noWait, Provider: &fake{fn: func(c string, n int) (Page, error) {
			if c != cursor || n != 1 {
				return Page{}, errors.New("unexpected cursor or extra fetch")
			}
			return Page{Accounts: []Account{a}, Added: []Transaction{txEntry("purchase", "6.00"), txEntry("refund", "-1.25")}, NextCursor: "complete"}, nil
		}}}
		started := time.Now()
		if _, err = s.Sync(ctx, item, os.Getenv("MF_ACK_USER")); err != nil {
			t.Fatal(err)
		}
		if cursor == "persisted" {
			os.Exit(79)
		}
		t.Logf("REDELIVERY sync_us=%d", time.Since(started).Microseconds())
		db.Close()
		return
	}
	db := integrationDB(t)
	user, item, _ := fixture(t, db)
	var before map[string]string
	for i, cursor := range []string{"persisted", "complete"} {
		cmd := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestLostAcknowledgement$", "-test.v")
		cmd.Env = append(os.Environ(), "MF_ACK_ITEM="+item, "MF_ACK_USER="+user, "MF_ACK_CURSOR="+cursor)
		start := time.Now()
		output, err := cmd.CombinedOutput()
		elapsed := time.Since(start)
		var exit *exec.ExitError
		if i == 0 && (!errors.As(err, &exit) || exit.ExitCode() != 79) || i == 1 && err != nil {
			t.Fatalf("worker %d: %v %s", i, err, output)
		}
		if i == 1 {
			t.Logf("restart through process exit (includes test harness) %v %s", elapsed, output)
		}
		if c, n := state(t, db, item); c != "complete" || n != 2 {
			t.Fatalf("cursor=%q count=%d", c, n)
		}
		var balance, net, publications int
		if err = db.QueryRow(`SELECT (SELECT (current_balance*100)::int FROM accounts WHERE item_id=$1 AND currency='CAD'),
 (SELECT (sum(amount)*100)::int FROM transactions WHERE item_id=$1 AND removed_at IS NULL),
 (SELECT count(*) FROM sync_publications WHERE item_id=$1)`, item).Scan(&balance, &net, &publications); err != nil {
			t.Fatal(err)
		}
		if balance != 9525 || net != -475 || 10000+net != balance || publications != i+1 {
			t.Fatalf("balance=%d net=%d publications=%d", balance, net, publications)
		}
		ids := map[string]string{}
		for id, want := range map[string]int{"purchase": -600, "refund": 125} {
			var canonical string
			var cents int
			if err = db.QueryRow(`SELECT canonical_id,(amount*100)::int FROM transactions WHERE item_id=$1 AND user_id=$2 AND plaid_transaction_id=$3 AND currency='CAD' AND NOT pending AND removed_at IS NULL`, item, user, id).Scan(&canonical, &cents); err != nil || cents != want || canonical == "" {
				t.Fatalf("%s: %d %v", id, cents, err)
			}
			ids[id] = canonical
		}
		if ids["purchase"] == ids["refund"] || i > 0 && !reflect.DeepEqual(before, ids) {
			t.Fatal("unstable or colliding ledger identities")
		}
		before = ids
	}
	t.Log("ACK_LOSS attempts=2 rows=2 net_cents=-475 balance_cents=9525 cursor=complete")
}
