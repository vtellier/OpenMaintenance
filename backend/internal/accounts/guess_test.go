package accounts

import (
	"testing"
	"time"
)

// Issue #45: the first 4 failures cost nothing; from the 5th the next attempt
// waits 1 minute, and each further failure doubles the wait up to 15 minutes.
func TestGuessLimiter_WaitGrowsFromTheFifthFailure(t *testing.T) {
	now := time.Now().Truncate(time.Hour)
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
	now := time.Now().Truncate(time.Hour)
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
	now := time.Now().Truncate(time.Hour)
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

// Issue #45: 24 hours without a failure clear a counter.
func TestGuessLimiter_Expiry(t *testing.T) {
	now := time.Now().Truncate(time.Hour)
	l := NewGuessLimiter()
	for range 4 {
		l.Fail(now, "ip:a")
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
// refused attempt is not counted.
func TestGuessLimiter_ReserveCountsAtOnceAndRefusesWhileWaiting(t *testing.T) {
	now := time.Now().Truncate(time.Hour)
	l := NewGuessLimiter()
	for n := 1; n <= 5; n++ {
		if got, _ := l.Reserve(now, "k"); got != 0 {
			t.Fatalf("reservation %d: wait = %v, want 0", n, got)
		}
	}
	for range 3 {
		if got, _ := l.Reserve(now, "k"); got != time.Minute {
			t.Fatalf("6th reservation: wait = %v, want 1m (and not counted)", got)
		}
	}
}

// Issue #45: releasing a reservation takes back that attempt only: the
// failures before it keep counting.
func TestGuessLimiter_ReleaseKeepsEarlierFailures(t *testing.T) {
	now := time.Now().Truncate(time.Hour)
	l := NewGuessLimiter()
	for range 4 {
		l.Fail(now, "ip:a", "user:alice")
	}
	_, r := l.Reserve(now, "ip:a", "user:alice") // the 5th, which succeeds
	if got := l.Wait(now, "ip:a"); got != time.Minute {
		t.Fatalf("while reserved: wait = %v, want 1m", got)
	}
	l.Release(r)
	if got := l.Wait(now, "ip:a", "user:alice"); got != 0 {
		t.Errorf("after Release: wait = %v, want 0", got)
	}
	l.Fail(now, "ip:a", "user:alice") // the next failure is the 5th again
	if got := l.Wait(now, "ip:a", "user:alice"); got != time.Minute {
		t.Errorf("next failure after Release: wait = %v, want 1m", got)
	}
}

func TestGuessLimiter_ReleaseOfAKeyWithNoEarlierFailure(t *testing.T) {
	now := time.Now().Truncate(time.Hour)
	l := NewGuessLimiter()
	_, r := l.Reserve(now, "k")
	l.Release(r)
	for range 4 {
		l.Fail(now, "k")
	}
	if got := l.Wait(now, "k"); got != 0 {
		t.Errorf("4 failures after a released first attempt: wait = %v, want 0", got)
	}
}

// Issue #45: the table holds a fixed maximum of counters; when it is full,
// the one with the oldest last failure goes first.
func TestGuessLimiter_TheOldestCounterGoesWhenTheTableIsFull(t *testing.T) {
	now := time.Now().Truncate(time.Hour)
	l := NewGuessLimiter()
	l.max = 3
	for range 5 {
		l.Fail(now, "old")
	}
	l.Fail(now.Add(time.Second), "b")
	l.Fail(now.Add(2*time.Second), "c")
	l.Fail(now.Add(3*time.Second), "d") // full: "old" goes
	if got := len(l.guesses); got != 3 {
		t.Fatalf("%d counters, want 3", got)
	}
	if got := l.Wait(now.Add(3*time.Second), "old"); got != 0 {
		t.Errorf("the evicted counter still waits %v", got)
	}
	if _, ok := l.guesses["b"]; !ok {
		t.Errorf("a newer counter was dropped")
	}
	// A key that is already there never pushes another out.
	l.Fail(now.Add(4*time.Second), "b")
	if got := len(l.guesses); got != 3 {
		t.Errorf("%d counters after a failure on a known key, want 3", got)
	}
}

func TestGuessLimiter_DefaultMaximum(t *testing.T) {
	if got := NewGuessLimiter().max; got != 10000 {
		t.Errorf("max = %d, want 10000", got)
	}
}
