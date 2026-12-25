package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"regexp"
	"time"
)

func registerProbes(mux *http.ServeMux, ping func(context.Context) error) {
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		_, _ = io.WriteString(w, "ok")
	})
	ready := func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
		defer cancel()
		if ping(ctx) != nil {
			http.Error(w, "database unavailable", http.StatusServiceUnavailable)
			return
		}
		_, _ = io.WriteString(w, "ok")
	}
	mux.HandleFunc("GET /readyz", ready)
	mux.HandleFunc("GET /health", ready)
}

type wakeFunc func(context.Context, string, string, int64) (bool, error)

func requeue(wake wakeFunc, uuid *regexp.Regexp) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		defer r.Body.Close()
		var body struct {
			Item  string `json:"item_id"`
			Owner string `json:"user_id"`
			Fence int64  `json:"fence"`
		}
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024))
		dec.DisallowUnknownFields()
		if dec.Decode(&body) != nil || dec.Decode(new(any)) != io.EOF || !uuid.MatchString(body.Item) || !uuid.MatchString(body.Owner) || body.Fence < 1 {
			http.Error(w, "expected item_id, user_id and positive fence", 400)
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
		defer cancel()
		queued, err := wake(ctx, body.Item, body.Owner, body.Fence)
		if err != nil {
			http.Error(w, "queue unavailable", 503)
			return
		}
		if !queued {
			http.Error(w, "no matching stopped item", 409)
			return
		}
		w.WriteHeader(http.StatusAccepted)
	}
}
