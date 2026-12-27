package syncer

import (
	"sync"
	"time"
)

// Pressure bounds in-flight claims per process. A direct request tentatively
// reserves capacity while PostgreSQL decides whether to claim or queue it.
// Running out of capacity never bypasses the durable queue.
type Pressure struct {
	mu       sync.Mutex
	counters Snapshot
	clean    int
	reserved map[string]struct{}
}

type Snapshot struct {
	Limit, Active, Peak                                int
	Completed, Deferred, Busy, Errors, Slow, ElapsedMS uint64
}

func NewPressure() *Pressure {
	return &Pressure{counters: Snapshot{Limit: 2}, reserved: make(map[string]struct{})}
}

func (p *Pressure) Stats() Snapshot {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.counters
}

func (p *Pressure) enter() bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	c := &p.counters
	if c.Active+len(p.reserved) >= c.Limit {
		c.Deferred++
		return false
	}
	p.activate()
	return true
}

// reserve never waits for capacity. Duplicate requests already covered by
// a lease should not count as completed work or train the adaptive limit.
// Only one in-flight SQL decision per item can hold a slot. A pile-up
// on one row must not consume every slot needed by unrelated recovery.
func (p *Pressure) reserve(item string) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	if _, waiting := p.reserved[item]; waiting || p.counters.Active+len(p.reserved) >= p.counters.Limit {
		p.counters.Deferred++
		return false
	}
	p.reserved[item] = struct{}{}
	return true
}

func (p *Pressure) resolve(item string, claimed bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	delete(p.reserved, item)
	if claimed {
		p.activate()
	}
}

// Caller holds mu.
func (p *Pressure) activate() {
	c := &p.counters
	c.Active++
	if c.Active > c.Peak {
		c.Peak = c.Active
	}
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
