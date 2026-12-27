package main

import (
	"context"
	"encoding/json"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"testing/fstest"
	"time"
)

func TestPilotBudgetAndTiming(t *testing.T) {
	t.Setenv("SYNC_PILOT", "1")
	t.Setenv("DATABASE_CA_PEM", "")
	cfg, err := poolSettings("postgres://test@example.test/db?sslmode=require")
	if err != nil || cfg.MaxConns != 3 || cfg.ConnConfig.RuntimeParams["search_path"] != "myfinance_pilot" || cfg.ConnConfig.TLSConfig.InsecureSkipVerify {
		t.Fatal("pilot pool", err)
	}
	t.Setenv("DATABASE_CA_PEM", "invalid")
	if _, err := poolSettings("postgres://test@example.test/db"); err == nil {
		t.Fatal("invalid CA accepted")
	}
	var samples latencyWindow
	for i := 1; i <= 256; i++ {
		samples.add(time.Duration(i) * time.Millisecond)
	}
	if ms, n := samples.p95(); ms != 250 || n != 128 {
		t.Fatalf("p95 %d, count %d", ms, n)
	}
}

func TestPilotReceipt(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("no PostgreSQL fixture")
	}
	t.Setenv("SYNC_PILOT", "1")
	t.Setenv("DATABASE_CA_PEM", "")
	t.Setenv("SYNC_SERVICE_SECRET", "")
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	db, stop, err := openDatabase(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer stop()
	// This schema is private to the disposable CLI test database.
	files := os.DirFS("../../../../database/migrations")
	for range 2 {
		if err = migratePilot(ctx, db, files); err != nil {
			t.Fatal(err)
		}
	}
	names, err := fs.ReadDir(files, ".")
	if err != nil {
		t.Fatal(err)
	}
	changed := fstest.MapFS{}
	for _, entry := range names {
		changed[entry.Name()] = &fstest.MapFile{Data: []byte("SELECT 1")}
	}
	if migratePilot(ctx, db, changed) == nil {
		t.Fatal("accepted a changed migration")
	}
	p := &pilot{started: time.Now(), sha: strings.Repeat("a", 40)}
	if p.last, err = p.check(ctx, db); err != nil {
		t.Fatal(err)
	}
	var remaining int
	if err = db.QueryRow("SELECT count(*) FROM users").Scan(&remaining); err != nil || remaining != 0 {
		t.Fatal("retained fixture", remaining, err)
	}
	handler := p.routes(ctx, db)
	get := func(path string, status int) string {
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, httptest.NewRequest(http.MethodGet, path, nil))
		if w.Code != status {
			t.Fatalf("%s: %d", path, w.Code)
		}
		return w.Body.String()
	}
	var got receipt
	if err = json.Unmarshal([]byte(get("/status", 200)), &got); err != nil || !got.OK || got.Mode != "synthetic" || got.SHA != p.sha || got.Deliveries != 2 || got.Transactions != 2 || got.LedgerEvents != 2 || got.Duplicates != 0 || got.Samples != 2 {
		t.Fatal(got, err)
	}
	get("/healthz", 200)
	get("/readyz", 200)
	get("/metrics", 404)
	get("/sync/stats", 404)
	got.CheckedAt = time.Now().Add(-checkInterval - 2*time.Minute)
	p.last = &got
	if err = json.Unmarshal([]byte(get("/status", 200)), &got); err != nil || got.Samples != 4 || got.Transactions != 2 || got.Duplicates != 0 || time.Since(got.CheckedAt) >= checkInterval {
		t.Fatal("stale receipt was not refreshed", got, err)
	}
	if err = db.QueryRow("SELECT count(*) FROM users").Scan(&remaining); err != nil || remaining != 0 {
		t.Fatal("retained refresh fixture", remaining, err)
	}
	stopped, halt := context.WithCancel(ctx)
	halt()
	if _, err = p.check(stopped, db); err == nil {
		t.Fatal("expected cancellation")
	}
	p.last = nil
	if err = db.Close(); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(get("/status", 503), "transactions") {
		t.Fatal("served stale results")
	}
}
