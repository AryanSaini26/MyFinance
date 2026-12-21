package syncer

import (
	"context"
	"database/sql"
	"errors"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"
)

func TestRecoveryDelay(t *testing.T) {
	d := 25 * time.Millisecond
	for _, want := range []time.Duration{1, 2, 4, 5, 5} {
		d = recoveryDelay(d, false, nil)
		if d != want*time.Second {
			t.Fatal(d)
		}
	}
	if recoveryDelay(d, true, nil) != 25*time.Millisecond || recoveryDelay(d, false, ErrBusy) != time.Second || recoveryDelay(12*time.Second, true, errors.New("failed")) != 15*time.Second {
		t.Fatal("invalid backoff")
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	new(Service).RunRecovery(ctx, "", nil)
}

// Run in a disposable database only. Kill the child on a committed lease or
// immediately after publication. No fixture updates or direct retries follow.
func TestAutomaticRestart(t *testing.T) {
	if os.Getenv("MF_AUTO_RESTART") != "wall" {
		t.Skip("two minute crash drill")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 165*time.Second)
	defer cancel()
	if phase := os.Getenv("MF_AUTO_CHILD"); phase != "" {
		db, err := sql.Open("postgres", os.Getenv("TEST_DATABASE_URL"))
		if err != nil {
			t.Fatal(err)
		}
		defer db.Close()
		s := Service{DB: db, Key: []byte(strings.Repeat("a", 32)), Provider: burstProvider{1, false}}
		if phase == "before" {
			s.Provider = &fake{fn: func(string, int) (Page, error) { os.Exit(36); return Page{}, nil }}
		} else if phase != "after" {
			t.Fatal("bad phase")
		}
		if err = s.RecoverOne(ctx); err != nil {
			t.Fatal(err)
		}
		os.Exit(37)
	}
	for _, phase := range []string{"after", "before"} {
		t.Run(phase, func(t *testing.T) {
			db := integrationDB(t)
			user, item, key := fixture(t, db)
			if _, err := db.Exec("UPDATE sync_state SET requested=true WHERE item_id=$1", item); err != nil {
				t.Fatal(err)
			}
			cmd := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestAutomaticRestart$")
			cmd.Env = append(os.Environ(), "MF_AUTO_CHILD="+phase)
			out, err := cmd.CombinedOutput()
			var exit *exec.ExitError
			want := 37
			if phase == "before" {
				want = 36
			}
			if !errors.As(err, &exit) || exit.ExitCode() != want {
				t.Fatalf("child %s %v", out, err)
			}
			started := time.Now()
			s := Service{DB: db, Key: key, Provider: burstProvider{1, false}, Pressure: NewPressure()}
			run, stop := context.WithCancel(ctx)
			done := make(chan struct{})
			go func() { defer close(done); s.RunRecovery(run, "", func(err error) { t.Errorf("worker: %v", err) }) }()
			defer func() { stop(); <-done }()
			var recovered time.Duration
			for {
				var ok bool
				if err := db.QueryRowContext(ctx, `SELECT cursor='seen-burst-001' AND NOT requested AND lease_until IS NULL
 AND (SELECT count(*) FROM sync_publications)=1 AND (SELECT count(*) FROM ledger_changes)=1
 AND (SELECT count(*) FROM transactions)=1 AND EXISTS(SELECT 1 FROM transactions WHERE item_id=$1 AND user_id=$2 AND plaid_transaction_id='burst-001' AND amount=-1.25)
 FROM sync_state WHERE item_id=$1`, item, user).Scan(&ok); err != nil {
					t.Fatal(err)
				}
				if ok {
					if recovered == 0 {
						recovered = time.Since(started)
					}
					if time.Since(started)-recovered >= 2500*time.Millisecond {
						break
					}
				} else if recovered > 0 {
					t.Fatal("changed after recovery")
				}
				time.Sleep(50 * time.Millisecond)
			}
			stop()
			<-done
			expected := uint64(0)
			if phase == "before" {
				expected = 1
			}
			if stats := s.Pressure.Stats(); stats.Completed != expected || stats.Active != 0 {
				t.Fatalf("%+v", stats)
			}
			t.Logf("AUTO phase=%s observation_s=%.3f successor_writes=%d rows=1 events=1 publications=1", phase, recovered.Seconds(), expected)
		})
	}
}
