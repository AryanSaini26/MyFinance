package main

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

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
	m.record(time.Now(), errors.New("private detail"))
	wg.Wait()
	if category(context.DeadlineExceeded) != "timeout" {
		t.Fatal("missing timeout category")
	}
	serve := internal("fixture", m.metrics(func() sql.DBStats { return sql.DBStats{InUse: 2} }))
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
	for _, metric := range []string{"myfinance_sync_duration_seconds_count 26\n", "myfinance_sync_errors_total 1\n", "myfinance_db_in_use 2\n"} {
		if !strings.Contains(got, metric) {
			t.Fatalf("missing %q", metric)
		}
	}
}
