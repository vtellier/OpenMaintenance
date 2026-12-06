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
}

func NewGuessLimiter() *GuessLimiter {
	return &GuessLimiter{guesses: map[string]*guess{}}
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
// successful attempt calls Clear, which forgets the reservation.
func (l *GuessLimiter) Reserve(now time.Time, keys ...string) time.Duration {
	l.mu.Lock()
	defer l.mu.Unlock()
	if wait := l.wait(now, keys); wait > 0 {
		return wait
	}
	l.fail(now, keys)
	return 0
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

// Clear forgets the counters of the keys: a successful sign-in.
func (l *GuessLimiter) Clear(keys ...string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	for _, k := range keys {
		delete(l.guesses, k)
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
