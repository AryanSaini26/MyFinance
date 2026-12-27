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

	"github.com/jackc/pgx/v5/stdlib"
)

// Exercise the deployed statement SQL on owned synthetic accounts, with one
// read-only observer outside the four-connection application pool.
func TestStatementSkew(t *testing.T) {
	dir := os.Getenv("MF_SKEW_DIR")
	if dir == "" {
		t.Skip("requires MF_SKEW_DIR and a migrated disposable test database")
	}
	dsn := os.Getenv("TEST_DATABASE_URL")
	u, err := url.Parse(dsn)
	if err != nil || u.Hostname() != "127.0.0.1" || !strings.HasSuffix(u.Path, "_test") {
		t.Fatal("only loopback *_test databases")
	}
	must := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Minute)
	defer cancel()
	db, err := sql.Open("pgx", dsn)
	must(err)
	defer db.Close()
	db.SetMaxOpenConns(4)
	db.SetMaxIdleConns(4)
	observer, err := sql.Open("pgx", dsn)
	must(err)
	defer observer.Close()
	observer.SetMaxOpenConns(1)
	var version string
	must(observer.QueryRowContext(ctx, "SHOW server_version").Scan(&version))
	t.Logf("%s PG %s logical CPUs %d", runtime.Version(), version, runtime.NumCPU())
	sizes := []int{25, 250, 2500, 10000}
	tenants := make([]statementRequest, len(sizes))
	var zero int64
	for i, n := range sizes {
		s := &tenants[i]
		*s = statementRequest{From: "2024-01-01", To: "2024-12-31", Currency: "CAD", Opening: &zero, Closing: &zero}
		must(db.QueryRowContext(ctx, "INSERT INTO users(email,password_hash) VALUES(gen_random_uuid()::text||'@example.test','disabled') RETURNING id").Scan(&s.User))
		defer func(owner string) {
			_, e := db.Exec("DELETE FROM users WHERE id=$1", owner)
			if e != nil {
				t.Error(e)
			}
		}(s.User)
		must(db.QueryRowContext(ctx, "INSERT INTO accounts(user_id,name,type,currency) VALUES($1,'Study','manual','CAD') RETURNING id", s.User).Scan(&s.Account))
		_, err = db.ExecContext(ctx, `INSERT INTO transactions(user_id,account_id,source,description,date,amount,currency)
     SELECT $1,$2,'manual','Practice','2024-01-01'::date+(i%180),-1,'CAD' FROM generate_series(1,$3::int) i`, s.User, s.Account, n)
		must(err)
	}
	_, err = db.ExecContext(ctx, "ANALYZE transactions")
	must(err)
	for _, s := range tenants {
		_, err = s.report(ctx, db)
		must(err)
	}
	type observation struct {
		tenant                      int
		queue, pool, service, total int64
		lock                        atomic.Int64
		retried                     bool
	}
	type run struct {
		workers int
		exit    bool
	}
	for round := 1; round <= 2; round++ {
		r := rand.New(rand.NewSource(int64(2700 + round)))
		var runs []run
		for _, w := range []int{1, 2, 4, 8} {
			runs = append(runs, run{w, false}, run{w, true})
		}
		r.Shuffle(len(runs), func(i, j int) { runs[i], runs[j] = runs[j], runs[i] })
		jobs := r.Perm(400)
		for order, cfg := range runs {
			values := make([]observation, len(jobs))
			queue := make(chan int, len(jobs))
			for i, k := range jobs {
				values[i].tenant = k % len(sizes)
				queue <- i
			}
			close(queue)
			var active sync.Map
			stop := make(chan struct{})
			sampled := make(chan error, 1)
			go func() {
				tick := time.NewTicker(2 * time.Millisecond)
				defer tick.Stop()
				for {
					select {
					case <-stop:
						sampled <- nil
						return
					case <-tick.C:
						rows, e := observer.QueryContext(ctx, `SELECT pid, (extract(epoch from clock_timestamp()-waitstart)*1000000)::bigint
             FROM pg_locks WHERE NOT granted AND waitstart IS NOT NULL`)
						if e != nil {
							sampled <- e
							return
						}
						for rows.Next() {
							var pid uint32
							var us int64
							if e = rows.Scan(&pid, &us); e != nil {
								rows.Close()
								sampled <- e
								return
							}
							if ptr, ok := active.Load(pid); ok {
								v := ptr.(*observation)
								if us > v.lock.Load() {
									v.lock.Store(us)
								}
							}
						}
						rows.Close()
						if rows.Err() != nil {
							sampled <- rows.Err()
							return
						}
					}
				}
			}()
			var wg sync.WaitGroup
			errs := make(chan error, len(jobs))
			start := time.Now()
			var work func(int)
			work = func(retry int) {
				defer wg.Done()
				for {
					i := retry
					if i < 0 {
						var ok bool
						i, ok = <-queue
						if !ok {
							return
						}
					}
					retry = -1
					v := &values[i]
					if !v.retried {
						v.queue = time.Since(start).Microseconds()
					}
					before := time.Now()
					conn, e := db.Conn(ctx)
					v.pool += time.Since(before).Microseconds()
					if e != nil {
						errs <- e
						return
					}
					// Model one worker goroutine exiting after checkout, before an answer.
					// Its replacement reclaims that same request and drains the queue.
					if cfg.exit && i == len(jobs)/3 && !v.retried {
						v.retried = true
						conn.Close()
						wg.Add(1)
						go work(i)
						return
					}
					var pid uint32
					e = conn.Raw(func(c any) error { pid = c.(*stdlib.Conn).Conn().PgConn().PID(); return nil })
					if e != nil {
						conn.Close()
						errs <- e
						return
					}
					active.Store(pid, v)
					at := time.Now()
					report, e := tenants[v.tenant].report(ctx, conn)
					v.service = time.Since(at).Microseconds()
					active.Delete(pid)
					conn.Close()
					v.total = time.Since(start).Microseconds()
					if e != nil || report.Count != int64(sizes[v.tenant]) || report.Computed != -100*report.Count {
						errs <- fmt.Errorf("incorrect tenant %d totals: %v", v.tenant, e)
						return
					}
				}
			}
			wg.Add(cfg.workers)
			for range cfg.workers {
				go work(-1)
			}
			wg.Wait()
			close(stop)
			must(<-sampled)
			close(errs)
			for e := range errs {
				must(e)
			}
			name := fmt.Sprintf("r%d-%d-w%d-exit%t.csv", round, order, cfg.workers, cfg.exit)
			file, err := os.Create(filepath.Join(dir, name))
			must(err)
			out := csv.NewWriter(file)
			must(out.Write([]string{"rows", "queue_us", "pool_us", "service_us", "total_us", "lock_observed_us", "reassigned"}))
			for i := range values {
				v := &values[i]
				if v.total == 0 {
					t.Fatal("lost request")
				}
				must(out.Write(strings.Fields(fmt.Sprintln(sizes[v.tenant], v.queue, v.pool, v.service, v.total, v.lock.Load(), v.retried))))
			}
			out.Flush()
			must(out.Error())
			must(file.Close())
			t.Log(name)
		}
	}
}
