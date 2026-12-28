package syncer

import (
	"context"
	"database/sql"
)

// Never share an authorization decision across databases or owners.
type intentKey struct {
	db         *sql.DB
	item, user string
}

type intentWrite struct {
	done     chan struct{}
	err      error
	canceled bool
}

// Only callers that already lack admission may share a pending-bit write.
// Stop accepting followers BEFORE issuing the SQL. A trigger that arrives
// later must serialize separately in case a claim already consumed the bit.
// Every cohort waits for its own durable result. No lease, token, cursor,
// publication or provider call is shared.
func (p *Pressure) queueOnly(ctx context.Context, key intentKey, write func(*sql.Conn) error) error {
	p.mu.Lock()
	if group := p.writes[key]; group != nil {
		p.counters.Joined++
		p.mu.Unlock()
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-group.done:
			if err := ctx.Err(); err != nil {
				return err
			}
			if !group.canceled {
				return group.err
			}
			// The first caller's deadline cannot discard a live follower's intent.
			return writeAlone(ctx, key.db, write)
		}
	}
	// Bound retained keys by the controller ceiling. Extra owners proceed
	// independently instead of waiting behind unrelated items.
	if len(p.writes) >= p.counters.Limit {
		p.mu.Unlock()
		return writeAlone(ctx, key.db, write)
	}
	group := &intentWrite{done: make(chan struct{})}
	p.writes[key] = group
	p.mu.Unlock()

	conn, err := key.db.Conn(ctx)
	p.mu.Lock()
	delete(p.writes, key)
	p.mu.Unlock()
	if err == nil {
		err = write(conn)
		conn.Close()
	}
	group.canceled = err != nil && ctx.Err() != nil
	group.err = err
	close(group.done)
	return err
}

func writeAlone(ctx context.Context, db *sql.DB, write func(*sql.Conn) error) error {
	c, err := db.Conn(ctx)
	if err != nil {
		return err
	}
	defer c.Close()
	return write(c)
}
