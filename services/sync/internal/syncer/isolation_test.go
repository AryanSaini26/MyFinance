package syncer

import (
	"context"
	"database/sql"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestPoolBounds(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	failures := 0
	for _, n := range []int{-1, 0, 1, 2, MaxRecoveryWorkers, MaxRecoveryWorkers + 1} {
		new(Service).RunRecoveryPool(ctx, n, "", func(error) { failures++ })
	}
	if failures != 3 {
		t.Fatal(failures)
	}
}

type isolatedFeed struct{}

func (isolatedFeed) Fetch(ctx context.Context, token, cursor string) (Page, error) {
	if token == "slot-00" {
		select {
		case <-time.After(1500 * time.Millisecond):
		case <-ctx.Done():
			return Page{}, ctx.Err()
		}
	}
	return Page{Accounts: []Account{account()}, Added: []Transaction{txEntry(token, "1.25")}, NextCursor: "seen-" + token}, nil
}

func runIsolated(t *testing.T, ctx context.Context, dir string) {
	db, err := sql.Open("postgres", os.Getenv("TEST_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err = db.PingContext(ctx); err != nil {
		t.Fatal(err)
	}
	n, err := strconv.Atoi(os.Getenv("MF_POOL_SIZE"))
	if err != nil {
		t.Fatal(err)
	}
	s := Service{DB: db, Key: []byte(strings.Repeat("a", 32)), Pressure: NewPressure(), Provider: isolatedFeed{}}
	if err = os.WriteFile(filepath.Join(dir, os.Getenv("MF_POOL_LANE")), nil, 0600); err != nil {
		t.Fatal(err)
	}
	if err = burstWait(ctx, filepath.Join(dir, "start")); err != nil {
		t.Fatal(err)
	}
	work, cancel := context.WithCancel(ctx)
	defer cancel()
	done := make(chan struct{})
	go func() { defer close(done); s.RunRecoveryPool(work, n, "", func(e error) { t.Errorf("claim: %v", e) }) }()
	err = burstWait(ctx, filepath.Join(dir, "stop"))
	cancel()
	<-done
	if err != nil || s.Pressure.Stats().Active != 0 {
		t.Fatalf("shutdown: %v %+v", err, s.Pressure.Stats())
	}
}

// Only the parent initializes the disposable DB. An older ready time makes
// the stalled item first. Each child owns its pool and a separate SQL client.
func TestRecoveryIsolation(t *testing.T) {
	if os.Getenv("MF_ISOLATION") != "disposable" {
		t.Skip("requires disposable migrated database")
	}
	if dir := os.Getenv("MF_POOL_DIR"); dir != "" {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		runIsolated(t, ctx, dir)
		return
	}
	for round := 0; round < 5; round++ {
		for i := 0; i < 3; i++ {
			cfg := [][2]int{{1, 1}, {1, 2}, {2, 1}}[(round+i)%3]
			processes, n := cfg[0], cfg[1]
			t.Run(fmt.Sprintf("%d/%d/%d", round, processes, n), func(t *testing.T) {
				db := integrationDB(t)
				ctx, cancel := context.WithTimeout(context.Background(), 16*time.Second)
				defer cancel()
				dir := t.TempDir()
				for j := 0; j <= 24; j++ {
					id := fmt.Sprintf("slot-%02d", j)
					_, err := db.ExecContext(ctx, `WITH u AS (INSERT INTO users(email,password_hash) VALUES($1,'test') RETURNING id),
     i AS (INSERT INTO plaid_items(user_id,plaid_item_id,institution_name,access_token_encrypted) SELECT id,$2,'demo',$3 FROM u RETURNING id)
     INSERT INTO sync_state(item_id,cursor,requested,retry_at) SELECT id,'persisted',true,now()-interval '2 minutes'+$4::int*interval '1 second' FROM i`,
						id+"@example.test", id, encryptTest(t, []byte(strings.Repeat("a", 32)), id), j)
					if err != nil {
						t.Fatal(err)
					}
				}
				exits := make(chan error, processes)
				for j := 0; j < processes; j++ {
					lane := strconv.Itoa(j)
					cmd := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestRecoveryIsolation$")
					cmd.Env = append(os.Environ(), "MF_POOL_DIR="+dir, "MF_POOL_SIZE="+strconv.Itoa(n), "MF_POOL_LANE="+lane)
					go func() {
						out, e := cmd.CombinedOutput()
						if e != nil {
							e = fmt.Errorf("child: %w %s", e, out)
						}
						exits <- e
					}()
					if err := burstWait(ctx, filepath.Join(dir, lane)); err != nil {
						t.Fatal(err)
					}
				}
				start := time.Now()
				if err := os.WriteFile(filepath.Join(dir, "start"), nil, 0600); err != nil {
					t.Fatal(err)
				}
				var samples []int64
				before := 0
				for {
					var other, slow int
					if err := db.QueryRowContext(ctx, `SELECT count(*) FILTER (WHERE plaid_transaction_id<>'slot-00'),
      count(*) FILTER (WHERE plaid_transaction_id='slot-00') FROM transactions`).Scan(&other, &slow); err != nil {
						t.Fatal(err)
					}
					if slow == 0 {
						before = other
					}
					if other > 24 || slow > 1 || other < len(samples) {
						t.Fatal("unexpected transaction count")
					}
					for len(samples) < other {
						samples = append(samples, time.Since(start).Milliseconds())
					}
					if other+slow == 25 {
						break
					}
					time.Sleep(5 * time.Millisecond)
				}
				if err := os.WriteFile(filepath.Join(dir, "stop"), nil, 0600); err != nil {
					t.Fatal(err)
				}
				for j := 0; j < processes; j++ {
					if err := <-exits; err != nil {
						t.Fatal(err)
					}
				}
				var ok bool
				err := db.QueryRowContext(ctx, `SELECT count(DISTINCT i.id)=25 AND (SELECT count(*) FROM ledger_changes)=25
     AND (SELECT count(*) FROM sync_publications)=25 AND (SELECT count(*) FROM transactions)=25
     FROM plaid_items i JOIN sync_state s ON s.item_id=i.id JOIN transactions t ON t.item_id=i.id AND t.user_id=i.user_id
     WHERE t.plaid_transaction_id=i.plaid_item_id AND t.amount=-1.25 AND s.cursor='seen-'||i.plaid_item_id
      AND NOT s.requested AND s.lease_until IS NULL AND s.fence=1`).Scan(&ok)
				if err != nil || !ok {
					t.Fatalf("reconciliation: %t %v", ok, err)
				}
				t.Logf("POOL round=%d processes=%d workers=%d p95_ms=%d before_slow=%d reconciled=25", round, processes, n, samples[22], before)
			})
		}
	}
}
