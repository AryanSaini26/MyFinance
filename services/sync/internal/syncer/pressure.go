package syncer

import (
	"sync"
	"time"
)

// Pressure limits concurrent claims per process. The durable requested bit is
// written before admission. Never park a goroutine waiting for a slot.
type Pressure struct {
	mu       sync.Mutex
	counters Snapshot
	clean    int
}

type Snapshot struct {
	Limit, Active, Peak                                int
	Completed, Deferred, Busy, Errors, Slow, ElapsedMS uint64
}

func NewPressure() *Pressure { return &Pressure{counters: Snapshot{Limit: 2}} }

func (p *Pressure) Stats() Snapshot {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.counters
}

func (p *Pressure) enter() bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	c := &p.counters
	if c.Active >= c.Limit {
		c.Deferred++
		return false
	}
	c.Active++
	if c.Active > c.Peak {
		c.Peak = c.Active
	}
	return true
}

func (p *Pressure) leave(elapsed time.Duration, err error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	c := &p.counters
	c.Active--
	c.Completed++
	c.ElapsedMS += uint64(elapsed.Milliseconds())
	if err == ErrBusy {
		c.Busy++
	} else if err != nil {
		c.Errors++
	}
	if elapsed >= 2*time.Second {
		c.Slow++
	}
	if err != nil || elapsed >= 2*time.Second {
		p.clean = 0
		if c.Limit > 1 {
			c.Limit /= 2
		}
		return
	}
	p.clean++
	if p.clean >= 16 {
		p.clean = 0
		if c.Limit < 4 {
			c.Limit++
		}
	}
}

// Empty polls must not train the adaptive limit or count as completed syncs.
func (p *Pressure) releaseIdle() {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.counters.Active--
}
