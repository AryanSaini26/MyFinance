package syncer

import (
	"context"
	"errors"
	"time"
)

// ScheduleDue records one outstanding request per eligible Item. It does not
// modify a lease, bypass retry backoff or call the provider while holding locks.
func (s *Service) ScheduleDue(ctx context.Context, interval time.Duration) (int64, error) {
	if interval < 15*time.Minute || interval > 24*time.Hour {
		return 0, errors.New("poll period must be 15 minutes to 24 hours")
	}
	res, err := s.DB.ExecContext(ctx, `WITH due AS (
 SELECT s.item_id FROM sync_state s JOIN plaid_items i ON i.id=s.item_id
 WHERE i.status='active' AND NOT s.requested AND s.lease_until IS NULL
 AND s.dead_lettered_at IS NULL AND s.failures=0 AND s.retry_at<=now()
 AND (s.last_synced_at IS NULL OR s.last_synced_at<=now()-$1::int*interval '1 second')
 ORDER BY s.last_synced_at NULLS FIRST,s.item_id LIMIT 100 FOR UPDATE OF s SKIP LOCKED
 ) UPDATE sync_state s SET requested=true,retry_at=now()
 FROM due WHERE s.item_id=due.item_id`, int(interval/time.Second))
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}
