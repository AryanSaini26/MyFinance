package main

import (
	"context"
	"database/sql"
	"encoding/csv"
	"fmt"
	"math/rand"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// Opt-in study. The production handler does not install either queue.
const (
	admissionHot      = 11
	admissionSlow     = 4
	admissionWorkers  = 4
	admissionBuffer   = 24
	admissionLimit    = 4
	admissionDuration = 2 * time.Second
)

var admissionSizes = [...]int{25, 250, 2500, 10000}

type admissionSample struct {
	tenant                                     int
	refused                                    bool
	lag, queue, pool, service, total, recovery time.Duration
}

// Shuffle each block independently. One noisy account supplies 5/16 of the
// offered work. Every other account supplies exactly 1/16, including the slow one.
func admissionTrace(seed, rate int) []admissionSample {
	r := rand.New(rand.NewSource(int64(seed)))
	trace := make([]admissionSample, rate*int(admissionDuration/time.Second))
	for i := 0; i < len(trace); i += 16 {
		for j, k := range r.Perm(16) {
			trace[i+j].tenant = min(k, admissionHot)
		}
	}
	return trace
}

func TestStatementAdmissionTrace(t *testing.T) {
	for _, rate := range []int{240, 960} {
		trace := admissionTrace(471, rate)
		replay := admissionTrace(471, rate)
		var count [12]int
		for i, s := range trace {
			if replay[i] != s {
				t.Fatal("trace changed")
			}
			count[s.tenant]++
		}
		for tenant, got := range count {
			want := len(trace) / 16
			if tenant == admissionHot {
				want *= 5
			}
			if got != want {
				t.Fatalf("account %d offered %d, want %d", tenant, got, want)
			}
		}
	}
}

func admissionRun(ctx context.Context, db *sql.DB, requests []statementRequest, trace []admissionSample, rate int, capped, replace bool) error {
	// The sole producer never waits for a completion. Decrement the admission
	// count on dispatch, so a running query does not occupy a waiting slot.
	pending := make(chan int, admissionBuffer)
	var waiting [12]atomic.Int32
	var replaced atomic.Bool
	var wg sync.WaitGroup
	failures := make(chan error, admissionWorkers)
	start := time.Now().Add(10 * time.Millisecond)
	arrival := func(i int) time.Time { return start.Add(time.Duration(i) * time.Second / time.Duration(rate)) }

	var run func(int, time.Time)
	run = func(retry int, lostAt time.Time) {
		defer wg.Done()
		for {
			i := retry
			if i < 0 {
				var ok bool
				i, ok = <-pending
				if !ok {
					return
				}
				waiting[trace[i].tenant].Add(-1)
				trace[i].queue = time.Since(arrival(i))
			} else {
				// Replacement resumes the same logical request after 25 ms.
				time.Sleep(25 * time.Millisecond)
				retry = -1
			}
			s := &trace[i]
			begin := time.Now()
			conn, err := db.Conn(ctx)
			s.pool += time.Since(begin)
			if err != nil {
				failures <- err
				return
			}
			if replace && time.Since(start) >= admissionDuration/2 && replaced.CompareAndSwap(false, true) {
				conn.Close()
				wg.Add(1)
				go run(i, time.Now())
				return
			}
			query := time.Now()
			if s.tenant == admissionSlow {
				time.Sleep(12 * time.Millisecond)
			}
			report, err := requests[s.tenant].report(ctx, conn)
			conn.Close()
			end := time.Now()
			s.service = end.Sub(query)
			s.total = end.Sub(arrival(i))
			if !lostAt.IsZero() {
				s.recovery = end.Sub(lostAt)
				lostAt = time.Time{}
			}
			if err != nil || report.Count != int64(admissionSizes[s.tenant/3]) || !report.Matched {
				failures <- fmt.Errorf("incorrect statement for account %d, count %d, difference %d: %v", s.tenant, report.Count, report.Difference, err)
				return
			}
		}
	}
	wg.Add(admissionWorkers)
	for range admissionWorkers {
		go run(-1, time.Time{})
	}
	for i := range trace {
		target := arrival(i)
		time.Sleep(time.Until(target))
		s := &trace[i]
		s.lag = time.Since(target)
		w := &waiting[s.tenant]
		if capped && w.Load() >= admissionLimit {
			s.refused = true
			continue
		}
		w.Add(1)
		select {
		case pending <- i:
		default:
			w.Add(-1)
			s.refused = true
		}
	}
	close(pending)
	wg.Wait()
	close(failures)
	for err := range failures {
		return err
	}
	if replace != replaced.Load() {
		return fmt.Errorf("replacement count does not match run")
	}
	return nil
}

func TestStatementAdmission(t *testing.T) {
	dir := os.Getenv("MF_ADMISSION_DIR")
	if dir == "" {
		t.Skip("requires an empty output directory and migrated disposable test database")
	}
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	files, err := os.ReadDir(dir)
	must(err)
	if len(files) != 0 {
		t.Fatal("set MF_ADMISSION_DIR to an empty directory")
	}
	dsn := os.Getenv("TEST_DATABASE_URL")
	u, err := url.Parse(dsn)
	if err != nil || u.Hostname() != "127.0.0.1" || !strings.HasSuffix(u.Path, "_test") {
		t.Fatal("only loopback *_test databases")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Minute)
	defer cancel()
	db, err := sql.Open("pgx", dsn)
	must(err)
	defer db.Close()
	db.SetMaxOpenConns(admissionWorkers)
	db.SetMaxIdleConns(admissionWorkers)
	var version string
	must(db.QueryRowContext(ctx, "SHOW server_version").Scan(&version))
	t.Logf("%s PG %s logical CPUs %d", runtime.Version(), version, runtime.NumCPU())
	requests := make([]statementRequest, 12)
	for i := range requests {
		n := admissionSizes[i/3]
		// A distinct debit per owner catches accidental swaps within one size.
		zero, closeCents := int64(0), -int64(n*(i+1)*100)
		s := &requests[i]
		*s = statementRequest{From: "2024-01-01", To: "2024-12-31", Currency: "CAD", Opening: &zero, Closing: &closeCents}
		must(db.QueryRowContext(ctx, "INSERT INTO users(email,password_hash) VALUES(gen_random_uuid()::text||'@example.test','disabled') RETURNING id").Scan(&s.User))
		defer func(owner string) {
			if _, err := db.Exec("DELETE FROM users WHERE id=$1", owner); err != nil {
				t.Error(err)
			}
		}(s.User)
		must(db.QueryRowContext(ctx, "INSERT INTO accounts(user_id,name,type,currency) VALUES($1,'Admission','manual','CAD') RETURNING id", s.User).Scan(&s.Account))
		_, err = db.ExecContext(ctx, `INSERT INTO transactions(user_id,account_id,source,description,date,amount,currency)
			SELECT $1,$2,'manual','Admission','2024-01-01'::date+(i%180),$4::int,'CAD' FROM generate_series(1,$3::int) i`, s.User, s.Account, n, -(i + 1))
		must(err)
	}
	_, err = db.ExecContext(ctx, "ANALYZE transactions")
	must(err)
	// Warm all four pooled connections before comparing policies.
	func() {
		for range admissionWorkers {
			c, err := db.Conn(ctx)
			must(err)
			defer c.Close()
			for _, s := range requests {
				_, err = s.report(ctx, c)
				must(err)
			}
		}
	}()
	for seed := 471; seed <= 476; seed++ {
		r := rand.New(rand.NewSource(int64(seed)))
		for pair, k := range r.Perm(4) {
			rate, replace := []int{240, 960}[k/2], k%2 == 1
			trace := admissionTrace(seed, rate)
			for pos, m := range r.Perm(2) {
				measurements := append([]admissionSample(nil), trace...)
				must(admissionRun(ctx, db, requests, measurements, rate, m == 1, replace))
				name := fmt.Sprintf("%d-%d-%d-%d-%t-%s.csv", seed, pair, pos, rate, replace, []string{"fifo", "cap"}[m])
				f, err := os.OpenFile(filepath.Join(dir, name), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
				must(err)
				w := csv.NewWriter(f)
				must(w.Write([]string{"tenant", "rejected", "lag_us", "queue_us", "pool_us", "service_us", "total_us", "recovery_us"}))
				for _, s := range measurements {
					if !s.refused && s.total <= 0 {
						t.Fatal("lost request")
					}
					must(w.Write(strings.Fields(fmt.Sprintln(s.tenant, s.refused, s.lag.Microseconds(), s.queue.Microseconds(), s.pool.Microseconds(), s.service.Microseconds(), s.total.Microseconds(), s.recovery.Microseconds()))))
				}
				w.Flush()
				must(w.Error())
				must(f.Close())
				t.Log(name)
			}
		}
	}
}
