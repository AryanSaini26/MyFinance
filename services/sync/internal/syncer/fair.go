package syncer

// FairQueue is a bounded, single-owner dispatcher. The caller holds a slot
// through acknowledgement and must retry durable work if this process exits.
// The database lease and fence remain authoritative across dispatchers.
type FairQueue[K comparable, V any] struct {
	limit, count int
	waiting      map[K][]V
	active       map[K]bool
	ready        []K
}

func NewFairQueue[K comparable, V any](capacity int) *FairQueue[K, V] {
	if capacity < 1 {
		panic("invalid queue capacity")
	}
	return &FairQueue[K, V]{limit: capacity, waiting: make(map[K][]V), active: make(map[K]bool)}
}

// Offer returns false without taking ownership when all slots are reserved.
func (q *FairQueue[K, V]) Offer(key K, value V) bool {
	if q.count >= q.limit {
		return false
	}
	if !q.active[key] && len(q.waiting[key]) == 0 {
		q.ready = append(q.ready, key)
	}
	q.waiting[key] = append(q.waiting[key], value)
	q.count++
	return true
}

func (q *FairQueue[K, V]) Next() (key K, value V, ok bool) {
	if len(q.ready) == 0 {
		return
	}
	key = q.ready[0]
	clear(q.ready[:1])
	q.ready = q.ready[1:]
	values := q.waiting[key]
	value = values[0]
	clear(values[:1])
	if len(values) == 1 {
		delete(q.waiting, key)
	} else {
		q.waiting[key] = values[1:]
	}
	q.active[key] = true
	return key, value, true
}

// Release puts the next request for this key behind all other ready keys.
func (q *FairQueue[K, V]) Release(key K) {
	if !q.active[key] {
		panic("release without dispatch")
	}
	delete(q.active, key)
	q.count--
	if len(q.waiting[key]) > 0 {
		q.ready = append(q.ready, key)
	}
}
