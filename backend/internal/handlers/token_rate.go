package handlers

import (
	"slices"
	"sync"
	"time"
)

// The limit of doc/mcp.md: it stops an agent in a loop.
const (
	tokenRequests = 120
	tokenWindow   = time.Minute
)

// tokenRate counts the requests of each access token over the last minute, in
// memory. Its zero value is ready.
type tokenRate struct {
	mu   sync.Mutex
	seen map[int64][]time.Time
}

// take counts a request of the token and returns 0, or returns how long to
// wait, counting nothing.
func (l *tokenRate) take(id int64, now time.Time) time.Duration {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.seen == nil {
		l.seen = map[int64][]time.Time{}
	}
	old := func(t time.Time) bool { return !t.After(now.Add(-tokenWindow)) }
	recent := slices.DeleteFunc(l.seen[id], old)
	if len(recent) >= tokenRequests {
		l.seen[id] = recent
		return recent[0].Add(tokenWindow).Sub(now)
	}
	if len(recent) == 0 {
		// A good moment to forget the tokens that are quiet or gone.
		for other, times := range l.seen {
			if len(times) == 0 || old(times[len(times)-1]) {
				delete(l.seen, other)
			}
		}
	}
	l.seen[id] = append(recent, now)
	return 0
}
