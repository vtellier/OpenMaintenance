package accounts

import (
	"sync"
	"time"
)

// Guessing protection (doc/accounts.md): failed sign-ins are counted in
// memory, per key (a client IP, a username). The first freeFailures cost
// nothing; after the next one, the following attempt waits a minute, and each
// further failure doubles the wait, up to maxWait. A counter is forgotten
// after counterTTL without a failure.
const (
	freeFailures = 4
	firstWait    = time.Minute
	maxWait      = 15 * time.Minute
	counterTTL   = 24 * time.Hour

	// maxCounters bounds the memory of the table: when it is full, a counter
	// that is not waiting goes first (see evict).
	maxCounters = 10000
)

type guess struct {
	failures int
	last     time.Time // the last failure
	until    time.Time // attempts are refused until then
}

// GuessLimiter counts failures per key. The zero value is not usable: use
// NewGuessLimiter. It is safe for concurrent use. A restart clears it.
type GuessLimiter struct {
	mu        sync.Mutex
	guesses   map[string]*guess
	lastSweep time.Time
	max       int // the most counters kept
}

// A Reservation is what Reserve counted for one attempt; Release gives it back.
type Reservation struct {
	keys []reserved
}

type reserved struct {
	key  string
	prev guess // the counter before the attempt; zero when there was none
	had  bool
}

func NewGuessLimiter() *GuessLimiter {
	return &GuessLimiter{guesses: map[string]*guess{}, max: maxCounters}
}

// Wait is how long an attempt must still wait: the longest wait of the keys.
// 0 means it may go on.
func (l *GuessLimiter) Wait(now time.Time, keys ...string) time.Duration {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.wait(now, keys)
}

// wait is Wait; the caller holds l.mu.
func (l *GuessLimiter) wait(now time.Time, keys []string) time.Duration {
	var wait time.Duration
	for _, k := range keys {
		if g, ok := l.guesses[k]; ok {
			if d := g.until.Sub(now); d > wait {
				wait = d
			}
		}
	}
	return wait
}

// Reserve checks the wait and, when the attempt may go on, counts it as a
// failure in the same step, so that attempts running in parallel cannot all
// pass the check before the first failure counts. It returns the wait when
// the attempt must be refused (nothing is counted then), 0 otherwise. A
// successful attempt gives its reservation back with Release; the failures
// before it keep counting.
func (l *GuessLimiter) Reserve(now time.Time, keys ...string) (time.Duration, Reservation) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if wait := l.wait(now, keys); wait > 0 {
		return wait, Reservation{}
	}
	var r Reservation
	for _, k := range keys {
		item := reserved{key: k}
		if g := l.guesses[k]; g != nil && now.Sub(g.last) < counterTTL {
			item.prev, item.had = *g, true
		}
		r.keys = append(r.keys, item)
	}
	l.fail(now, keys)
	return 0, r
}

// Release takes back what Reserve counted: the attempt succeeded. When
// nothing else counted on a key since, the counter is what it was before;
// otherwise one failure is taken off it.
func (l *GuessLimiter) Release(r Reservation) {
	l.mu.Lock()
	defer l.mu.Unlock()
	for _, item := range r.keys {
		g := l.guesses[item.key]
		if g == nil {
			continue
		}
		switch {
		case g.failures == item.prev.failures+1:
			if item.had {
				*g = item.prev
			} else {
				delete(l.guesses, item.key)
			}
		case g.failures > 1:
			g.failures--
		default:
			delete(l.guesses, item.key)
		}
	}
}

// Fail records one failure for each key.
func (l *GuessLimiter) Fail(now time.Time, keys ...string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.fail(now, keys)
}

// fail is Fail; the caller holds l.mu.
func (l *GuessLimiter) fail(now time.Time, keys []string) {
	l.sweep(now)
	for _, k := range keys {
		g := l.guesses[k]
		if g == nil || now.Sub(g.last) >= counterTTL {
			if g == nil && len(l.guesses) >= l.max {
				l.evict(now)
			}
			g = &guess{}
			l.guesses[k] = g
		}
		g.failures++
		g.last = now
		if g.failures > freeFailures {
			wait := firstWait
			for i := freeFailures + 1; i < g.failures && wait < maxWait; i++ {
				wait *= 2
			}
			g.until = now.Add(min(wait, maxWait))
		}
	}
}

// evict makes room in a full table. A counter that is not waiting goes first,
// the one whose last failure is the oldest; if every counter waits, the one
// whose wait ends first goes. So a flood of new keys cannot free a key that is
// being made to wait. The caller holds l.mu.
func (l *GuessLimiter) evict(now time.Time) {
	var victim string
	var v *guess
	for k, g := range l.guesses {
		if v == nil || evictsBefore(now, g, v) {
			victim, v = k, g
		}
	}
	delete(l.guesses, victim)
}

// evictsBefore says whether a should be evicted before b.
func evictsBefore(now time.Time, a, b *guess) bool {
	aWaits, bWaits := a.until.After(now), b.until.After(now)
	switch {
	case aWaits != bWaits:
		return !aWaits
	case aWaits:
		return a.until.Before(b.until)
	default:
		return a.last.Before(b.last)
	}
}

// sweep drops the counters nobody has failed on for a day, at most once a
// minute, so that the map does not grow for ever. The caller holds l.mu.
func (l *GuessLimiter) sweep(now time.Time) {
	if now.Sub(l.lastSweep) < time.Minute {
		return
	}
	l.lastSweep = now
	for k, g := range l.guesses {
		if now.Sub(g.last) >= counterTTL {
			delete(l.guesses, k)
		}
	}
}
