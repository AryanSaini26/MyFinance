package syncer

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"strconv"
	"time"
)

// Allow only fixed operation names. No payloads, SQL, tokens or client IDs.
type traceKey struct{}
type trace struct {
	id, root string
	spans    []map[string]any
}

func randomID(n int) string {
	b := make([]byte, n)
	rand.Read(b)
	return hex.EncodeToString(b)
}

// End admission before any provider or publication work. The deferred call
// handles all early exits, including a busy, failed or idle claim. Traces
// follow one sequential sync, so an already closed span needs no lock.
func startClaimSpan(ctx context.Context, outcome *error) func() {
	if ctx.Value(traceKey{}) == nil {
		return func() {}
	}
	end := startSpan(ctx, "sync.claim")
	return func() {
		if end != nil {
			end(outcome)
			end = nil
		}
	}
}

func startSpan(ctx context.Context, name string) func(*error) {
	t, _ := ctx.Value(traceKey{}).(*trace)
	if t == nil {
		return func(*error) {}
	}
	start := time.Now()
	return func(err *error) {
		code := 1
		if *err != nil {
			code = 2
		}
		t.spans = append(t.spans, map[string]any{
			"name": name, "kind": 1, "traceId": t.id, "spanId": randomID(8), "parentSpanId": t.root,
			"startTimeUnixNano": strconv.FormatInt(start.UnixNano(), 10),
			"endTimeUnixNano":   strconv.FormatInt(time.Now().UnixNano(), 10),
			"status":            map[string]int{"code": code},
		})
	}
}

// Trace wraps the sequential Sync/RecoverOne path. Bound the number of
// outstanding OTLP/HTTP exports. Collector failure must never block a claim.
var exports = make(chan struct{}, 4)

func Trace(ctx context.Context, endpoint string) (context.Context, func(error)) {
	if endpoint == "" {
		return ctx, func(error) {}
	}
	t := &trace{id: randomID(16), root: randomID(8)}
	ctx = context.WithValue(ctx, traceKey{}, t)
	end := startSpan(ctx, "myfinance.sync")
	return ctx, func(err error) {
		end(&err)
		root := t.spans[len(t.spans)-1]
		delete(root, "parentSpanId")
		root["spanId"] = t.root
		select {
		case exports <- struct{}{}:
		default:
			return
		}
		go func() {
			defer func() { <-exports }()
			service := map[string]any{"key": "service.name", "value": map[string]string{"stringValue": "myfinance-sync"}}
			body, _ := json.Marshal(map[string]any{"resourceSpans": []any{map[string]any{
				"resource":   map[string]any{"attributes": []any{service}},
				"scopeSpans": []any{map[string]any{"spans": t.spans}},
			}}})
			client := http.Client{Timeout: 2 * time.Second}
			resp, e := client.Post(endpoint, "application/json", bytes.NewReader(body))
			if e == nil {
				resp.Body.Close()
			}
		}()
	}
}
