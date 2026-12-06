package accounts

import (
	"testing"
	"time"
)

// Issue #45: the first 4 failures cost nothing; from the 5th the next attempt
// waits 1 minute, and each further failure doubles the wait up to 15 minutes.
func TestGuessLimiter_WaitGrowsFromTheFifthFailure(t *testing.T) {
	now := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	l := NewGuessLimiter()

	for n := 1; n <= 4; n++ {
		l.Fail(now, "ip:1.2.3.4")
		if got := l.Wait(now, "ip:1.2.3.4"); got != 0 {
			t.Fatalf("after %d failures: wait = %v, want 0", n, got)
		}
	}
	for i, want := range []time.Duration{1, 2, 4, 8, 15, 15, 15} {
		want *= time.Minute
		l.Fail(now, "ip:1.2.3.4")
		if got := l.Wait(now, "ip:1.2.3.4"); got != want {
			t.Errorf("after %d failures: wait = %v, want %v", 5+i, got, want)
		}
		now = now.Add(want) // the person waits it out, then fails again
	}
}

func TestGuessLimiter_WaitRunsDown(t *testing.T) {
	now := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	l := NewGuessLimiter()
	for range 5 {
		l.Fail(now, "k")
	}
	for _, tc := range []struct {
		after time.Duration
		want  time.Duration
	}{
		{0, time.Minute},
		{20 * time.Second, 40 * time.Second},
		{time.Minute - time.Nanosecond, time.Nanosecond},
		{time.Minute, 0},
		{time.Hour, 0},
	} {
		if got := l.Wait(now.Add(tc.after), "k"); got != tc.want {
			t.Errorf("%v later: wait = %v, want %v", tc.after, got, tc.want)
		}
	}
}

// Issue #45: the longest wait of the keys counts; other keys are not affected.
func TestGuessLimiter_KeysAreIndependentAndTheLongestWaitCounts(t *testing.T) {
	now := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	l := NewGuessLimiter()
	for range 5 {
		l.Fail(now, "ip:a", "user:alice")
	}
	for range 2 {
		l.Fail(now, "user:alice") // 7 failures: 4 minutes
	}

	if got := l.Wait(now, "ip:b", "user:bob"); got != 0 {
		t.Errorf("unrelated keys: wait = %v, want 0", got)
	}
	if got := l.Wait(now, "ip:a"); got != time.Minute {
		t.Errorf("ip:a: wait = %v, want 1m", got)
	}
	if got := l.Wait(now, "ip:a", "user:alice"); got != 4*time.Minute {
		t.Errorf("both: wait = %v, want 4m", got)
	}
}

// Issue #45: a success clears the counters of its keys, 24 hours without a
// failure clear a counter.
func TestGuessLimiter_ClearAndExpiry(t *testing.T) {
	now := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	l := NewGuessLimiter()
	for range 5 {
		l.Fail(now, "ip:a", "user:alice")
	}
	l.Clear("ip:a", "user:alice")
	if got := l.Wait(now, "ip:a", "user:alice"); got != 0 {
		t.Errorf("after Clear: wait = %v, want 0", got)
	}
	l.Fail(now, "ip:a")
	l.Fail(now, "ip:a")
	l.Fail(now, "ip:a")
	l.Fail(now, "ip:a") // 4 failures after the clear: still free
	if got := l.Wait(now, "ip:a"); got != 0 {
		t.Errorf("4 failures after Clear: wait = %v, want 0", got)
	}

	// Four failures, a day without one, a fifth: the count started over.
	later := now.Add(24*time.Hour + time.Second)
	l.Fail(later, "ip:a")
	if got := l.Wait(later, "ip:a"); got != 0 {
		t.Errorf("a failure 24h after the last: wait = %v, want 0 (count restarts)", got)
	}
	// Just under a day: the count goes on.
	l2 := NewGuessLimiter()
	for range 4 {
		l2.Fail(now, "k")
	}
	l2.Fail(now.Add(24*time.Hour-time.Second), "k")
	if got := l2.Wait(now.Add(24*time.Hour-time.Second), "k"); got != time.Minute {
		t.Errorf("fifth failure just under a day after: wait = %v, want 1m", got)
	}
}

// Issue #45: Reserve checks the wait and counts the attempt in one step; a
// refused attempt is not counted; Clear takes a reservation back.
func TestGuessLimiter_ReserveCountsAtOnceAndRefusesWhileWaiting(t *testing.T) {
	now := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	l := NewGuessLimiter()
	for n := 1; n <= 5; n++ {
		if got := l.Reserve(now, "k"); got != 0 {
			t.Fatalf("reservation %d: wait = %v, want 0", n, got)
		}
	}
	for range 3 {
		if got := l.Reserve(now, "k"); got != time.Minute {
			t.Fatalf("6th reservation: wait = %v, want 1m (and not counted)", got)
		}
	}
	l.Clear("k")
	if got := l.Reserve(now, "k"); got != 0 {
		t.Errorf("after Clear: wait = %v, want 0", got)
	}
}
