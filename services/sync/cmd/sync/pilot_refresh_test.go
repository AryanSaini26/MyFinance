package main

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"
)

func requestStatus(ctx context.Context, h http.Handler) *httptest.ResponseRecorder {
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequestWithContext(ctx, http.MethodGet, "/status", nil))
	return w
}

func sampleReceipt() *receipt {
	return &receipt{Mode: "synthetic", CheckedAt: time.Now().UTC(), OK: true, Transactions: 2}
}

func TestPilotColdBurstAndIdleWake(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		p := &pilot{started: time.Now()}
		var calls atomic.Int32
		release := make(chan struct{})
		h := p.status(t.Context(), func(ctx context.Context) (*receipt, error) {
			calls.Add(1)
			<-release
			return sampleReceipt(), nil
		})
		// Abandon the first request while others wait on the same replay.
		first, cancel := context.WithCancel(t.Context())
		defer cancel()
		abandoned := make(chan *httptest.ResponseRecorder, 1)
		go func() { abandoned <- requestStatus(first, h) }()
		synctest.Wait()
		const n = 64
		results := make(chan *httptest.ResponseRecorder, n)
		for range n {
			go func() { results <- requestStatus(t.Context(), h) }()
		}
		synctest.Wait()
		cancel()
		if w := <-abandoned; w.Code != 503 {
			t.Fatal("cancelled caller received result", w.Code)
		}
		close(release)
		for range n {
			w := <-results
			if w.Code != 200 || !strings.Contains(w.Body.String(), `"ok":true`) || w.Header().Get("Cache-Control") != "no-store" {
				t.Fatal(w.Code, w.Body)
			}
		}
		time.Sleep(checkInterval - time.Second)
		if requestStatus(t.Context(), h).Code != 200 || calls.Load() != 1 {
			t.Fatal("duplicated replay on cold burst or cache hit", calls.Load())
		}
		time.Sleep(8 * time.Hour)
		if calls.Load() != 1 {
			t.Fatal("idle traffic")
		}
		if requestStatus(t.Context(), h).Code != 200 || calls.Load() != 2 {
			t.Fatal("missing replay after idle", calls.Load())
		}
	})
}

func TestPilotExpiryFailureAndRecovery(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		p := &pilot{started: time.Now(), last: sampleReceipt()}
		var calls int
		h := p.status(t.Context(), func(context.Context) (*receipt, error) {
			calls++
			if calls == 1 {
				return nil, errors.New("private DB error")
			}
			return sampleReceipt(), nil
		})
		time.Sleep(checkInterval)
		for range 8 {
			w := requestStatus(t.Context(), h)
			if w.Code != 503 || strings.TrimSpace(w.Body.String()) != `{"mode":"synthetic","ok":false}` {
				t.Fatal("failed refresh leaked a result", w.Code, w.Body)
			}
		}
		if calls != 1 || p.last != nil {
			t.Fatal("failed refresh was not backed off", calls)
		}
		time.Sleep(checkRetry)
		if requestStatus(t.Context(), h).Code != 200 || calls != 2 {
			t.Fatal("did not recover on next request", calls)
		}
	})
}

func TestPilotSlowCleanupAndShutdown(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		lifetime, stop := context.WithCancel(t.Context())
		defer stop()
		p := &pilot{started: time.Now()}
		done := p.drained(lifetime)
		release := make(chan struct{})
		var calls atomic.Int32
		h := p.status(lifetime, func(ctx context.Context) (*receipt, error) {
			calls.Add(1)
			<-ctx.Done()
			<-release
			return nil, ctx.Err()
		})
		start := time.Now()
		if w := requestStatus(t.Context(), h); w.Code != 503 || time.Since(start) != statusTimeout {
			t.Fatal("slow check exceeded request budget", w.Code, time.Since(start))
		}
		if w := requestStatus(t.Context(), h); w.Code != 503 || calls.Load() != 1 {
			t.Fatal("overlapping cleanup", w.Code, calls.Load())
		}
		stop()
		synctest.Wait()
		select {
		case <-done:
			t.Fatal("shutdown completed before cleanup")
		default:
		}
		close(release)
		<-done
		time.Sleep(checkRetry)
		if w := requestStatus(t.Context(), h); w.Code != 503 || calls.Load() != 1 {
			t.Fatal("restarted after shutdown")
		}
	})
}
