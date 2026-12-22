package syncer

import (
	"context"
	"errors"
	"sync"
	"time"
)

// RunRecovery drains the durable per-item queue using one claim at a time.
// Separate timers keep a long provider call from starving the periodic scheduler.
func (s *Service) RunRecovery(ctx context.Context, endpoint string, report func(error)) {
	timer := time.NewTimer(0)
	defer timer.Stop()
	delay := time.Second
	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
		}
		if ctx.Err() != nil {
			return
		}
		attempt, cancel := context.WithTimeout(ctx, 90*time.Second)
		attempt, finish := Trace(attempt, endpoint)
		result, err := s.runClaim(attempt, true, "", "")
		finish(err)
		cancel()
		if ctx.Err() != nil {
			return
		}
		if err != nil && !errors.Is(err, ErrBusy) && report != nil {
			report(err)
		}
		delay = recoveryDelay(delay, result.Pages > 0, err)
		timer.Reset(delay)
	}
}

func recoveryDelay(previous time.Duration, published bool, err error) time.Duration {
	switch {
	case err == nil && published:
		return 25 * time.Millisecond
	case errors.Is(err, ErrBusy):
		return min(time.Second, max(100*time.Millisecond, previous*2))
	case err != nil:
		return min(15*time.Second, max(time.Second, previous*2))
	default:
		return min(5*time.Second, max(time.Second, previous*2))
	}
}

// MaxRecoveryWorkers matches the adaptive pressure ceiling per service.
const MaxRecoveryWorkers = 4

// RunRecoveryPool shares admission control and claim fencing across workers.
// report may run concurrently. Wait for every outstanding claim on shutdown.
func (s *Service) RunRecoveryPool(ctx context.Context, n int, endpoint string, report func(error)) {
	if n < 1 || n > MaxRecoveryWorkers {
		if report != nil {
			report(errors.New("invalid recovery worker count"))
		}
		return
	}
	var workers sync.WaitGroup
	workers.Add(n)
	for i := 0; i < n; i++ {
		go func() { defer workers.Done(); s.RunRecovery(ctx, endpoint, report) }()
	}
	workers.Wait()
}
