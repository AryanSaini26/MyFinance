package main

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestSyncContextCancellation(t *testing.T) {
	for _, cause := range []string{"disconnect", "shutdown", "already draining"} {
		t.Run(cause, func(t *testing.T) {
			request, disconnect := context.WithCancel(context.Background())
			defer disconnect()
			worker, shutdown := context.WithCancel(context.Background())
			defer shutdown()
			if cause == "already draining" {
				shutdown()
			}
			ctx, cancel := syncContext(request, worker)
			defer cancel()
			if _, ok := ctx.Deadline(); !ok {
				t.Fatal("unbounded claim")
			}
			if cause == "already draining" && ctx.Err() != context.Canceled {
				t.Fatal("accepted a claim during shutdown")
			}
			if cause == "disconnect" {
				disconnect()
			} else {
				shutdown()
			}
			select {
			case <-ctx.Done():
				if ctx.Err() != context.Canceled {
					t.Fatal(ctx.Err())
				}
			case <-time.After(time.Second):
				t.Fatal("claim outlived cancellation")
			}
		})
	}
}

func TestReadinessProbe(t *testing.T) {
	for _, test := range []struct {
		status int
		body   string
		ok     bool
	}{{200, "ok", true}, {503, "ok", false}, {200, "okay", false}, {302, "ok", false}} {
		s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(test.status)
			w.Write([]byte(test.body))
		}))
		err := probe(s.Listener.Addr().String())
		s.Close()
		if (err == nil) != test.ok {
			t.Fatalf("status %d, got %v", test.status, err)
		}
	}
}

func TestSyncObservations(t *testing.T) {
	var m observations
	var wg sync.WaitGroup
	for i := 0; i < 25; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			m.record(time.Now(), nil)
		}()
	}
	m.record(time.Now(), context.Canceled)
	m.record(time.Now(), errors.New("private detail"))
	wg.Wait()
	if category(context.DeadlineExceeded) != "timeout" {
		t.Fatal("missing timeout category")
	}
	var down bool
	count := func(ctx context.Context) (int64, error) {
		if _, ok := ctx.Deadline(); !ok {
			t.Fatal("no timeout for the metrics query")
		}
		if down {
			return 0, errors.New("private detail")
		}
		return 3, nil
	}
	serve := internal("fixture", m.metrics(func() sql.DBStats { return sql.DBStats{InUse: 2} }, count))
	req := httptest.NewRequest("GET", "/metrics", nil)
	w := httptest.NewRecorder()
	serve(w, req)
	if w.Code != 401 {
		t.Fatal("metrics must require authorization")
	}
	req.Header.Set("Authorization", "Bearer fixture")
	w = httptest.NewRecorder()
	serve(w, req)
	got := w.Body.String()
	if w.Code != 200 || strings.Contains(got, "private detail") || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("invalid metrics response")
	}
	for _, metric := range []string{
		"myfinance_sync_dead_letter_items 3\n", "myfinance_sync_duration_seconds_count 26\n",
		"myfinance_sync_recent_success_samples 25\n", "myfinance_sync_recent_success_p95_seconds ",
		"myfinance_sync_errors_total 1\n", "myfinance_db_in_use 2\n",
	} {
		if !strings.Contains(got, metric) {
			t.Fatalf("missing %q", metric)
		}
	}
	down = true
	w = httptest.NewRecorder()
	serve(w, req)
	if w.Code != 503 || strings.Contains(w.Body.String(), "private detail") || strings.Contains(w.Body.String(), "dead_letter_items") {
		t.Fatal("database failure exposed as a successful scrape")
	}
}

func TestProbeKinds(t *testing.T) {
	mux := http.NewServeMux()
	registerProbes(mux, func(context.Context) error { return errors.New("offline") })
	for path, want := range map[string]int{"/healthz": 200, "/readyz": 503, "/health": 503} {
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		if w.Code != want || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatal(path, w.Code)
		}
	}
}
func TestRequeueContract(t *testing.T) {
	calls := 0
	handler := internal("test-operator", requeue(func(_ context.Context, item, owner string, fence int64) (bool, error) {
		calls++
		return fence == 41 && item == "it" && owner == "user", nil
	}, regexp.MustCompile("^(it|user)$")))
	for _, tc := range []struct {
		key, body string
		code      int
	}{
		{"", "{}", 401}, {"test-operator", "{}", 400},
		{"test-operator", `{"item_id":"it","user_id":"user","fence":41}{}`, 400},
		{"test-operator", `{"item_id":"it","user_id":"user","fence":40}`, 409},
		{"test-operator", `{"item_id":"it","user_id":"user","fence":41}`, 202},
	} {
		w := httptest.NewRecorder()
		r := httptest.NewRequest("POST", "/ops/requeue", strings.NewReader(tc.body))
		r.Header.Set("Authorization", "Bearer "+tc.key)
		handler(w, r)
		if w.Code != tc.code {
			t.Fatal(w.Code, tc.code)
		}
	}
	if calls != 2 {
		t.Fatal("unexpected wake calls")
	}
}
func TestWorkerPool(t *testing.T) {
	cfg, err := poolSettings("postgres://user@db.example.test/work?sslmode=require")
	if err != nil || cfg.ConnConfig.TLSConfig == nil || cfg.ConnConfig.TLSConfig.InsecureSkipVerify || cfg.MaxConns != 10 {
		t.Fatal("pool policy", err)
	}
	if _, err = poolSettings("postgres://db.example.test/db?sslmode=disable"); err == nil {
		t.Fatal("remote connections must use verified TLS")
	}
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("no PostgreSQL fixture")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	db, stop, err := openDatabase(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer stop()
	if _, err = deadLetterCount(db)(ctx); err != nil {
		t.Fatal(err)
	}
	if db.Stats().MaxOpenConnections != 10 {
		t.Fatal("connection budget")
	}
}
