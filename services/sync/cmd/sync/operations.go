package main

import (
	"context"
	"crypto/subtle"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"slices"
	"sync"
	"sync/atomic"
	"time"

	"myfinance/sync/internal/syncer"
)

// Probe the same readiness route as the web service, without a shell or curl.
func probe(address string) error {
	if address == "" {
		address = ":" + port()
	}
	host, port, err := net.SplitHostPort(address)
	if err != nil {
		return err
	}
	if host == "" || host == "0.0.0.0" || host == "::" {
		host = "127.0.0.1"
	}
	client := &http.Client{Timeout: 4 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	}}
	res, err := client.Get("http://" + net.JoinHostPort(host, port) + "/health")
	if err != nil {
		return err
	}
	defer res.Body.Close()
	body, err := io.ReadAll(io.LimitReader(res.Body, 3))
	if err != nil || res.StatusCode != http.StatusOK || string(body) != "ok" {
		return errors.New("service not ready")
	}
	return nil
}

func internal(secret string, next http.HandlerFunc) http.HandlerFunc {
	expected := []byte("Bearer " + secret)
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		if subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), expected) != 1 {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		next(w, r)
	}
}

// Avoid raw database/provider errors. Their messages can contain private data.
func category(err error) string {
	var state interface{ SQLState() string }
	switch {
	case errors.Is(err, context.DeadlineExceeded):
		return "timeout"
	case errors.Is(err, context.Canceled):
		return "cancelled"
	case errors.Is(err, sql.ErrNoRows):
		return "missing"
	case errors.As(err, &state):
		return "database"
	default:
		return "internal"
	}
}

// Exact nearest rank on the most recent successful foreground operations.
// The sample window is bounded and resets when this process restarts.
type latencyWindow struct {
	mu      sync.Mutex
	values  [128]time.Duration
	n, next int
}

func (w *latencyWindow) add(d time.Duration) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.values[w.next] = d
	w.next = (w.next + 1) % len(w.values)
	w.n = min(w.n+1, len(w.values))
}

func (w *latencyWindow) p95() (int64, int) {
	w.mu.Lock()
	values, n := w.values, w.n
	w.mu.Unlock()
	if n == 0 {
		return 0, 0
	}
	slices.Sort(values[:n])
	return values[(95*n-1)/100].Milliseconds(), n
}

type observations struct {
	pressure  func() syncer.Snapshot
	latency   latencyWindow
	completed atomic.Uint64
	failed    atomic.Uint64
	elapsed   atomic.Uint64
	recovery  atomic.Uint64
	scheduler atomic.Uint64
}

func (m *observations) record(start time.Time, err error) {
	if errors.Is(err, context.Canceled) {
		return
	}
	d := time.Since(start)
	m.elapsed.Add(uint64(d))
	if err != nil {
		m.failed.Add(1)
		slog.Warn("sync failed", "category", category(err), "duration_ms", d.Milliseconds())
	} else {
		m.latency.add(d)
	}
	m.completed.Add(1)
}

type queueTotals struct {
	activeDead, inactiveDead, due, oldestSeconds int64
}

func queueStats(db interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}) func(context.Context) (queueTotals, error) {
	return func(ctx context.Context) (queueTotals, error) {
		// Separate the two partial indexes. Match the recovery claim eligibility
		// and count waiting time only after both lease and retry delay expire.
		var q queueTotals
		err := db.QueryRowContext(ctx, `WITH stopped AS (
 SELECT count(*) FILTER (WHERE i.status='active') AS active,
        count(*) FILTER (WHERE i.status<>'active') AS inactive
 FROM sync_state s JOIN plaid_items i ON i.id=s.item_id
 WHERE s.dead_lettered_at IS NOT NULL
), due AS (
 SELECT count(*) AS n, min(greatest(s.retry_at,s.lease_until)) AS oldest
 FROM sync_state s JOIN plaid_items i ON i.id=s.item_id
 WHERE i.status='active' AND (s.requested OR s.lease_until IS NOT NULL)
 AND (s.lease_until IS NULL OR s.lease_until<=now()) AND s.retry_at<=now()
 AND s.failures<5 AND s.dead_lettered_at IS NULL
)
SELECT active,inactive,n,coalesce(floor(extract(epoch FROM now()-oldest)),0)::bigint
FROM stopped CROSS JOIN due`).Scan(&q.activeDead, &q.inactiveDead, &q.due, &q.oldestSeconds)
		return q, err
	}
}

func (m *observations) metrics(stats func() sql.DBStats, count func(context.Context) (queueTotals, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		q, err := count(ctx)
		if err != nil {
			http.Error(w, "database unavailable", 503)
			return
		}
		w.Header().Set("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
		fmt.Fprintf(w, "# TYPE myfinance_sync_dead_letter_items gauge\nmyfinance_sync_dead_letter_items %d\n", q.activeDead)
		fmt.Fprintf(w, "# TYPE myfinance_sync_inactive_dead_letter_items gauge\nmyfinance_sync_inactive_dead_letter_items %d\n", q.inactiveDead)
		fmt.Fprintf(w, "# TYPE myfinance_sync_due_items gauge\nmyfinance_sync_due_items %d\n", q.due)
		fmt.Fprintf(w, "# TYPE myfinance_sync_oldest_due_seconds gauge\nmyfinance_sync_oldest_due_seconds %d\n", q.oldestSeconds)
		fmt.Fprintf(w, "# TYPE myfinance_sync_duration_seconds summary\nmyfinance_sync_duration_seconds_count %d\nmyfinance_sync_duration_seconds_sum %.9f\n", m.completed.Load(), float64(m.elapsed.Load())/1e9)
		if ms, n := m.latency.p95(); n > 0 {
			fmt.Fprintf(w, "# TYPE myfinance_sync_recent_success_p95_seconds gauge\nmyfinance_sync_recent_success_p95_seconds %.3f\n# TYPE myfinance_sync_recent_success_samples gauge\nmyfinance_sync_recent_success_samples %d\n", float64(ms)/1000, n)
		}
		fmt.Fprintf(w, "# TYPE myfinance_sync_errors_total counter\nmyfinance_sync_errors_total %d\n", m.failed.Load())
		fmt.Fprintf(w, "# TYPE myfinance_recovery_errors_total counter\nmyfinance_recovery_errors_total %d\n", m.recovery.Load())
		fmt.Fprintf(w, "# TYPE myfinance_scheduler_errors_total counter\nmyfinance_scheduler_errors_total %d\n", m.scheduler.Load())
		pool := stats()
		fmt.Fprintf(w, "# TYPE myfinance_db_in_use gauge\nmyfinance_db_in_use %d\n", pool.InUse)
		fmt.Fprintf(w, "# TYPE myfinance_db_waits_total counter\nmyfinance_db_waits_total %d\n", pool.WaitCount)
		fmt.Fprintf(w, "# TYPE myfinance_db_wait_seconds_total counter\nmyfinance_db_wait_seconds_total %.9f\n", pool.WaitDuration.Seconds())
		// The synthetic pilot uses its own pool and has no adaptive controller.
		if m.pressure != nil {
			p := m.pressure()
			fmt.Fprintf(w, "# TYPE myfinance_sync_admission_limit gauge\nmyfinance_sync_admission_limit %d\n", p.Limit)
			fmt.Fprintf(w, "# TYPE myfinance_sync_active gauge\nmyfinance_sync_active %d\n", p.Active)
			fmt.Fprintf(w, "# TYPE myfinance_sync_reserved gauge\nmyfinance_sync_reserved %d\n", p.Reserved)
			fmt.Fprintf(w, "# TYPE myfinance_sync_waiting_writes gauge\nmyfinance_sync_waiting_writes %d\n", p.PendingWrites)
			fmt.Fprintf(w, "# TYPE myfinance_sync_intent_joins_total counter\nmyfinance_sync_intent_joins_total %d\n", p.Joined)
			fmt.Fprintf(w, "# TYPE myfinance_sync_throttles_total counter\nmyfinance_sync_throttles_total %d\n", p.Throttles)
			fmt.Fprintf(w, "# TYPE myfinance_sync_deferred_total counter\nmyfinance_sync_deferred_total{reason=\"same_item\"} %d\nmyfinance_sync_deferred_total{reason=\"capacity\"} %d\n", p.ItemDeferred, p.CapacityDeferred)
		}
	}
}
