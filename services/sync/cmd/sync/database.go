package main

import (
	"context"
	"crypto/x509"
	"database/sql"
	"errors"
	"net/url"
	"os"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jackc/pgx/v5/stdlib"
)

func port() string {
	if p := os.Getenv("PORT"); p != "" {
		return p
	}
	return "8080"
}

// Use the pool as the only owner of idle connections. The SQL adapter keeps
// existing transaction boundaries and parameterized queries unchanged.
func poolSettings(dsn string) (*pgxpool.Config, error) {
	u, err := url.Parse(dsn)
	if err != nil || (u.Scheme != "postgres" && u.Scheme != "postgresql") || u.Hostname() == "" {
		return nil, errors.New("expected a PostgreSQL URL")
	}
	q := u.Query()
	switch q.Get("sslmode") {
	case "disable":
		switch u.Hostname() {
		case "localhost", "127.0.0.1", "::1", "db": // local Compose or loopback
		default:
			return nil, errors.New("remote database requires TLS")
		}
	case "", "require", "verify-full", "verify-ca":
		q.Set("sslmode", "verify-full")
	default:
		return nil, errors.New("unsupported database TLS mode")
	}
	u.RawQuery = q.Encode()
	cfg, err := pgxpool.ParseConfig(u.String())
	if err != nil {
		return nil, errors.New("invalid PostgreSQL configuration")
	}
	if ca := os.Getenv("DATABASE_CA_PEM"); ca != "" {
		roots := x509.NewCertPool()
		if cfg.ConnConfig.TLSConfig == nil || !roots.AppendCertsFromPEM([]byte(ca)) {
			return nil, errors.New("invalid database CA configuration")
		}
		cfg.ConnConfig.TLSConfig.RootCAs = roots
	}
	cfg.MaxConns = 10
	if os.Getenv("SYNC_PILOT") == "1" {
		cfg.MaxConns = 3
		cfg.ConnConfig.RuntimeParams["search_path"] = "myfinance_pilot"
	}
	cfg.MinConns = 0
	cfg.MinIdleConns = 0
	cfg.MaxConnLifetime = 5 * time.Minute
	cfg.MaxConnIdleTime = time.Minute
	cfg.ConnConfig.ConnectTimeout = 3 * time.Second
	return cfg, nil
}

func openDatabase(ctx context.Context, dsn string) (*sql.DB, func(), error) {
	cfg, err := poolSettings(dsn)
	if err != nil {
		return nil, nil, err
	}
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, nil, err
	}
	db := stdlib.OpenDBFromPool(pool)
	db.SetMaxOpenConns(int(cfg.MaxConns))
	closeBoth := func() { _ = db.Close(); pool.Close() }
	for attempt := 0; attempt < 3; attempt++ {
		if attempt > 0 {
			select {
			case <-ctx.Done():
				closeBoth()
				return nil, nil, ctx.Err()
			case <-time.After(time.Duration(attempt) * 250 * time.Millisecond):
			}
		}
		if err = db.PingContext(ctx); err == nil {
			return db, closeBoth, nil
		}
	}
	closeBoth()
	return nil, nil, err
}
