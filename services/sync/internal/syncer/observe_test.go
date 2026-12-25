package syncer

import (
	"context"
	"database/sql"
	"os"
	"time"
)

// The activity observer runs only on a disposable replay database. Never collect SQL
// text, bind values, credentials, or connection identifiers. Use an independent
// pool so the observer cannot occupy a worker slot.
type activity struct {
	polls, active, locks, io, lw, other, runnable int
	err                                           error
}

func sampleActivity(ctx context.Context, stop <-chan struct{}, done chan<- activity) {
	var a activity
	defer func() { done <- a }()
	db, err := sql.Open("postgres", os.Getenv("TEST_DATABASE_URL"))
	if err != nil {
		a.err = err
		return
	}
	defer db.Close()
	ticker := time.NewTicker(10 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-stop:
			return
		case <-ctx.Done():
			a.err = ctx.Err()
			return
		case <-ticker.C:
			var active, locks, io, lw, runnable int
			err := db.QueryRowContext(ctx, `SELECT count(*),
 count(*) FILTER (WHERE wait_event_type='Lock'),
 count(*) FILTER (WHERE wait_event_type='IO'),
 count(*) FILTER (WHERE wait_event_type='LWLock'),
 count(*) FILTER (WHERE wait_event_type IS NULL)
 FROM pg_stat_activity WHERE datname=current_database()
 AND backend_type='client backend' AND pid<>pg_backend_pid() AND state='active'`).Scan(&active, &locks, &io, &lw, &runnable)
			if err != nil {
				a.err = err
				return
			}
			a.polls++
			a.active += active
			a.locks += locks
			a.io += io
			a.lw += lw
			a.runnable += runnable
			a.other += active - locks - io - lw - runnable
		}
	}
}
