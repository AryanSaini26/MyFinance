package main

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"myfinance/sync/internal/syncer"
	"net/http"
	"os"
	"regexp"
	"sync/atomic"
	"time"
)

const checkInterval = 15 * time.Minute

// Apply the same ordered SQL as the web migrator, strictly inside the pilot schema.
// The advisory lock serializes rolling deployments. No user schema is on the path.
func migratePilot(ctx context.Context, db *sql.DB, files fs.FS) error {
	names, err := fs.Glob(files, "*.sql")
	if err != nil || len(names) == 0 {
		return errors.New("missing pilot migrations")
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, `SELECT pg_advisory_xact_lock(726348232);
 CREATE SCHEMA IF NOT EXISTS myfinance_pilot;
 SET LOCAL search_path=myfinance_pilot;
 CREATE TABLE IF NOT EXISTS schema_migrations(name text PRIMARY KEY, checksum text NOT NULL)`); err != nil {
		return err
	}
	var applied int
	if err = tx.QueryRowContext(ctx, "SELECT count(*) FROM schema_migrations").Scan(&applied); err != nil {
		return err
	}
	if applied > len(names) {
		return errors.New("pilot database has newer migrations")
	}
	for i, name := range names {
		data, err := fs.ReadFile(files, name)
		if err != nil {
			return err
		}
		sum := fmt.Sprintf("%x", sha256.Sum256(data))
		if i < applied {
			var old string
			if err = tx.QueryRowContext(ctx, "SELECT checksum FROM schema_migrations WHERE name=$1", name).Scan(&old); err != nil {
				return err
			}
			if old != sum {
				return errors.New("pilot migration changed")
			}
			continue
		}
		if _, err = tx.ExecContext(ctx, string(data)); err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, "INSERT INTO schema_migrations(name,checksum) VALUES($1,$2)", name, sum); err != nil {
			return err
		}
	}
	return tx.Commit()
}

type receipt struct {
	Mode         string    `json:"mode"`
	OK           bool      `json:"ok"`
	SHA          string    `json:"sha"`
	CheckedAt    time.Time `json:"checked_at"`
	Deliveries   int       `json:"deliveries"`
	Transactions int       `json:"transactions"`
	LedgerEvents int       `json:"ledger_events"`
	Duplicates   int       `json:"duplicates"`
	P95          int64     `json:"p95_ms"`
	Samples      int       `json:"samples"`
	Uptime       int64     `json:"uptime_seconds"`
}

type pilot struct {
	sha     string
	started time.Time
	last    atomic.Pointer[receipt]
	obs     observations
}

// Return the same two provider events on both deliveries, even after the
// cursor was committed. The second call must exercise the upsert path.
type repeatFeed struct{ page syncer.Page }

func (f repeatFeed) Fetch(context.Context, string, string) (syncer.Page, error) { return f.page, nil }

func (p *pilot) check(parent context.Context, db *sql.DB) (err error) {
	ctx, cancel := context.WithTimeout(parent, time.Minute)
	defer cancel()
	r := receipt{Mode: "synthetic", SHA: p.sha}
	defer func() {
		if err != nil {
			p.last.Store(nil)
			return
		}
		r.P95, r.Samples = p.obs.latency.p95()
		r.OK, r.CheckedAt = true, time.Now().UTC()
		p.last.Store(&r)
	}()
	// Each check owns a fresh synthetic tenant. Reap only interrupted pilot runs.
	if _, err = db.ExecContext(ctx, "DELETE FROM users WHERE email LIKE '%@pilot.invalid' AND created_at<now()-interval '1 hour'"); err != nil {
		return err
	}
	var user, item string
	if err = db.QueryRowContext(ctx, `INSERT INTO users(email,password_hash) VALUES(gen_random_uuid()::text||'@pilot.invalid','disabled') RETURNING id`).Scan(&user); err != nil {
		return err
	}
	defer func() {
		cleanup, finish := context.WithTimeout(context.Background(), 3*time.Second)
		defer finish()
		_, e := db.ExecContext(cleanup, "DELETE FROM users WHERE id=$1 AND email LIKE '%@pilot.invalid'", user)
		err = errors.Join(err, e)
	}()
	key := make([]byte, 32)
	rand.Read(key)
	block, err := aes.NewCipher(key)
	if err != nil {
		return err
	}
	box, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		return err
	}
	const token = "mock-access-pilot"
	encoded := base64.StdEncoding.EncodeToString(box.Seal(nil, nil, []byte(token), nil))
	if err = db.QueryRowContext(ctx, `INSERT INTO plaid_items(user_id,plaid_item_id,institution_name,access_token_encrypted)
 VALUES($1,gen_random_uuid()::text,'Synthetic',$2) RETURNING id`, user, encoded).Scan(&item); err != nil {
		return err
	}
	if _, err = db.ExecContext(ctx, "INSERT INTO sync_state(item_id) VALUES($1)", item); err != nil {
		return err
	}
	page, err := (syncer.Mock{}).Fetch(ctx, token, "")
	if err != nil {
		return err
	}
	service := syncer.Service{DB: db, Key: key, Provider: repeatFeed{page}}
	for range 2 {
		start := time.Now()
		_, err = service.Sync(ctx, item, user)
		p.obs.record(start, err)
		if err != nil {
			return err
		}
	}
	var committed bool
	err = db.QueryRowContext(ctx, `SELECT count(*),count(*)-count(DISTINCT plaid_transaction_id),
 (SELECT count(*) FROM ledger_changes WHERE user_id=$1),
 (SELECT count(*) FROM sync_publications WHERE item_id=$2 AND added=2),
 (SELECT cursor=$3 AND lease_until IS NULL AND failures=0 AND NOT requested FROM sync_state WHERE item_id=$2)
 FROM transactions WHERE user_id=$1 AND item_id=$2`, user, item, page.NextCursor).Scan(&r.Transactions, &r.Duplicates, &r.LedgerEvents, &r.Deliveries, &committed)
	if err != nil {
		return err
	}
	if !committed || r.Deliveries != 2 || r.Transactions != 2 || r.LedgerEvents != 2 || r.Duplicates != 0 {
		return errors.New("synthetic replay mismatch")
	}
	return nil
}

func (p *pilot) routes(db *sql.DB) *http.ServeMux {
	mux := http.NewServeMux()
	registerProbes(mux, db.PingContext)
	if key := os.Getenv("SYNC_SERVICE_SECRET"); len(key) >= 32 {
		mux.HandleFunc("GET /metrics", internal(key, p.obs.metrics(db.Stats, deadLetterCount(db))))
	}
	mux.HandleFunc("GET /status", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Access-Control-Allow-Origin", "*")
		last := p.last.Load()
		if last == nil || time.Since(last.CheckedAt) > checkInterval+time.Minute {
			w.WriteHeader(503)
			fmt.Fprintln(w, `{"mode":"synthetic","ok":false}`)
			return
		}
		current := *last
		current.Uptime = int64(time.Since(p.started) / time.Second)
		json.NewEncoder(w).Encode(current)
	})
	return mux
}

func runPilot() error {
	p := &pilot{started: time.Now(), sha: os.Getenv("RAILWAY_GIT_COMMIT_SHA")}
	if p.sha == "" {
		p.sha = os.Getenv("BUILD_SHA")
	}
	if !regexp.MustCompile("^[0-9a-f]{40}$").MatchString(p.sha) {
		return errors.New("missing Git revision")
	}
	startup, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	db, closeDB, err := openDatabase(startup, os.Getenv("DATABASE_URL"))
	if err != nil {
		return err
	}
	defer closeDB()
	if err = migratePilot(startup, db, os.DirFS("migrations")); err != nil {
		return err
	}
	if err = p.check(startup, db); err != nil {
		return err
	}
	worker, stop := context.WithCancel(context.Background())
	defer stop()
	done := make(chan struct{})
	go func() {
		defer close(done)
		tick := time.NewTicker(checkInterval)
		defer tick.Stop()
		for {
			select {
			case <-worker.Done():
				return
			case <-tick.C:
				if err := p.check(worker, db); err != nil && worker.Err() == nil {
					slog.Warn("synthetic replay failed", "category", category(err))
				}
			}
		}
	}()
	serve(p.routes(db), stop, done)
	return nil
}
