package main

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"log/slog"
	"myfinance/sync/internal/replay"
	"myfinance/sync/internal/risk"
	"myfinance/sync/internal/syncer"
	"net/http"
	"os"
	"os/signal"
	"regexp"
	"strconv"
	"syscall"
	"time"
)

var uuid = regexp.MustCompile(`^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$`)

// HTTP shutdown waits for handlers but does not cancel them. Stop direct claims
// alongside recovery workers so they have time to return their fenced leases.
func syncContext(request, worker context.Context) (context.Context, context.CancelFunc) {
	ctx, cancel := context.WithTimeout(request, 90*time.Second)
	stop := context.AfterFunc(worker, cancel)
	if worker.Err() != nil {
		cancel()
	}
	return ctx, func() {
		stop()
		cancel()
	}
}

func main() {
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stderr, nil)))
	if len(os.Args) == 2 && os.Args[1] == "healthcheck" {
		if probe(os.Getenv("SYNC_LISTEN_ADDR")) != nil {
			os.Exit(1)
		}
		return
	}
	if os.Getenv("SYNC_PILOT") == "1" {
		if err := runPilot(); err != nil {
			slog.Error("synthetic verification startup failed", "category", category(err))
			os.Exit(1)
		}
		return
	}
	var obs observations
	key, err := syncer.ParseKey(os.Getenv("TOKEN_ENCRYPTION_KEY"))
	if err != nil {
		log.Fatal(err)
	}
	secret := os.Getenv("SYNC_SERVICE_SECRET")
	if len(secret) < 32 {
		log.Fatal("SYNC_SERVICE_SECRET must have at least 32 characters")
	}
	ready, cancelReady := context.WithTimeout(context.Background(), 10*time.Second)
	database, closeDB, err := openDatabase(ready, os.Getenv("DATABASE_URL"))
	cancelReady()
	if err != nil {
		slog.Error("database startup failed", "category", category(err))
		os.Exit(1)
	}
	defer closeDB()
	var provider syncer.Provider
	switch os.Getenv("PLAID_MODE") {
	case "mock":
		provider = syncer.Mock{}
	case "sandbox":
		if os.Getenv("PLAID_ENV") != "sandbox" || os.Getenv("PLAID_CLIENT_ID") == "" || os.Getenv("PLAID_SECRET") == "" {
			log.Fatal("Plaid Sandbox configuration missing")
		}
		provider = syncer.NewSandboxClient(os.Getenv("PLAID_CLIENT_ID"), os.Getenv("PLAID_SECRET"))
	default:
		log.Fatal("PLAID_MODE must be mock or sandbox")
	}
	endpoint := os.Getenv("OTEL_EXPORTER_OTLP_TRACES_ENDPOINT")
	pressure := syncer.NewPressure()
	obs.pressure = pressure.Stats
	service := &syncer.Service{Pressure: pressure, DB: database, Provider: provider, Key: key}
	pollMinutes := 0
	if raw := os.Getenv("SYNC_POLL_MINUTES"); raw != "" && raw != "0" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 15 || n > 1440 {
			log.Fatal("SYNC_POLL_MINUTES must be 0 or 15 to 1440")
		}
		pollMinutes = n
	}
	workers := 1
	if raw := os.Getenv("SYNC_RECOVERY_WORKERS"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 || n > syncer.MaxRecoveryWorkers {
			log.Fatal("SYNC_RECOVERY_WORKERS must be between 1 and 4")
		}
		workers = n
	}
	worker, stopWorker := context.WithCancel(context.Background())
	defer stopWorker()
	recoveryDone := make(chan struct{})
	go func() {
		defer close(recoveryDone)
		service.RunRecoveryPool(worker, workers, endpoint, func(err error) {
			if errors.Is(err, context.Canceled) {
				return
			}
			obs.recovery.Add(1)
			slog.Warn("sync recovery failed", "category", category(err))
		})
	}()
	go func() {
		ticker := time.NewTicker(15 * time.Second)
		defer ticker.Stop()
		var nextPoll time.Time
		for {
			select {
			case <-worker.Done():
				return
			case <-ticker.C:
				if pollMinutes > 0 && time.Now().After(nextPoll) {
					ctx, cancel := context.WithTimeout(worker, 5*time.Second)
					if _, err := service.ScheduleDue(ctx, time.Duration(pollMinutes)*time.Minute); err != nil && !errors.Is(err, context.Canceled) {
						obs.scheduler.Add(1)
						slog.Warn("automatic sync scheduling failed", "category", category(err))
					}
					cancel()
					nextPoll = time.Now().Add(time.Minute)
				}
			}
		}
	}()
	mux := http.NewServeMux()
	mux.HandleFunc("GET /metrics", internal(secret, obs.metrics(database.Stats, queueStats(database))))
	mux.Handle("POST /replay", replay.Handler(database, secret))
	mux.HandleFunc("POST /bills", internal(secret, bills(database)))
	mux.HandleFunc("POST /reconcile", internal(secret, reconcile(database)))
	registerProbes(mux, database.PingContext)
	if operator := os.Getenv("SYNC_OPERATOR_SECRET"); len(operator) >= 32 && operator != secret {
		mux.HandleFunc("POST /ops/requeue", internal(operator, requeue(service.Requeue, uuid)))
	}
	mux.HandleFunc("GET /sync/stats", internal(secret, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		json.NewEncoder(w).Encode(pressure.Stats())
	}))
	slots := make(chan struct{}, 2)
	mux.HandleFunc("POST /risk", internal(secret, func(w http.ResponseWriter, r *http.Request) {
		select {
		case slots <- struct{}{}:
			defer func() { <-slots }()
		default:
			http.Error(w, "busy", 429)
			return
		}
		var b risk.Batch
		decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 32768))
		decoder.DisallowUnknownFields()
		if decoder.Decode(&b) != nil {
			http.Error(w, "bad batch", 400)
			return
		}
		result, err := risk.Run(r.Context(), b, 4)
		if err != nil {
			http.Error(w, "invalid batch", 400)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(result)
	}))
	mux.HandleFunc("POST /sync", internal(secret, func(w http.ResponseWriter, r *http.Request) {
		r.Body = http.MaxBytesReader(w, r.Body, 4096)
		defer r.Body.Close()
		var input struct {
			Item string `json:"item_id"`
			User string `json:"user_id"`
		}
		decoder := json.NewDecoder(r.Body)
		decoder.DisallowUnknownFields()
		if decoder.Decode(&input) != nil || !uuid.MatchString(input.Item) || !uuid.MatchString(input.User) {
			http.Error(w, "invalid input", 400)
			return
		}
		ctx, cancel := syncContext(r.Context(), worker)
		defer cancel()
		ctx, finish := syncer.Trace(ctx, endpoint)
		start := time.Now()
		result, err := service.Sync(ctx, input.Item, input.User)
		obs.record(start, err)
		finish(err)
		if err != nil {
			status := 502
			if errors.Is(err, syncer.ErrBusy) {
				w.Header().Set("Retry-After", "15")
				status = 409
			}
			if errors.Is(err, syncer.ErrNotFound) {
				status = 404
			}
			http.Error(w, "sync failed", status)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(result)
	}))
	serve(mux, stopWorker, recoveryDone)
}

func serve(mux *http.ServeMux, stopWorker context.CancelFunc, recoveryDone <-chan struct{}) {
	address := os.Getenv("SYNC_LISTEN_ADDR")
	if address == "" {
		address = ":" + port()
	}
	srv := &http.Server{Addr: address, Handler: mux, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, WriteTimeout: 95 * time.Second, IdleTimeout: 60 * time.Second}
	go func() {
		log.Print("sync service listening")
		if e := srv.ListenAndServe(); e != nil && e != http.ErrServerClosed {
			slog.Error("sync server failed", "category", category(e))
			os.Exit(1)
		}
	}()
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGTERM, syscall.SIGINT)
	<-stop
	stopWorker()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(ctx); err != nil {
		slog.Warn("shutdown incomplete", "category", category(err))
	}
	select {
	case <-recoveryDone:
	case <-ctx.Done():
		log.Print("recovery shutdown deadline exceeded")
	}
}
