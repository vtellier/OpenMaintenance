package accounts

import (
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// Issue #45: passwords are stored as argon2id PHC strings with the settings
// of doc/accounts.md.
func TestHashPassword_IsAnArgon2idPHCString(t *testing.T) {
	hash, err := HashPassword("correct horse battery")
	if err != nil {
		t.Fatalf("HashPassword: %v", err)
	}
	if !strings.HasPrefix(hash, "$argon2id$v=19$m=19456,t=2,p=1$") {
		t.Errorf("hash = %q, want the argon2id v=19 m=19456,t=2,p=1 prefix", hash)
	}
	if parts := strings.Split(hash, "$"); len(parts) != 6 || parts[4] == "" || parts[5] == "" {
		t.Errorf("hash = %q, want $argon2id$v$params$salt$hash", hash)
	}
	if strings.Contains(hash, "correct horse") {
		t.Errorf("hash holds the password in clear: %q", hash)
	}
}

func TestHashPassword_SaltIsRandom(t *testing.T) {
	a, _ := HashPassword("correct horse battery")
	b, _ := HashPassword("correct horse battery")
	if a == b {
		t.Errorf("two hashes of the same password are equal: %q", a)
	}
}

func TestVerifyPassword(t *testing.T) {
	hash, err := HashPassword("correct horse battery")
	if err != nil {
		t.Fatalf("HashPassword: %v", err)
	}
	tests := []struct {
		name     string
		password string
		hash     string
		want     bool
	}{
		{"the right password", "correct horse battery", hash, true},
		{"a wrong password", "correct horse batterY", hash, false},
		{"spaces are not trimmed", "correct horse battery ", hash, false},
		{"no password chosen yet (empty hash)", "correct horse battery", "", false},
		{"an empty password against an empty hash", "", "", false},
		{"garbage in place of a hash", "correct horse battery", "not-a-hash", false},
		{"another algorithm", "correct horse battery", "$argon2i$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA", false},
		{"truncated hash", "correct horse battery", hash[:len(hash)-10], false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got, err := VerifyPassword(tt.password, tt.hash); err != nil || got != tt.want {
				t.Errorf("VerifyPassword = %v, %v, want %v", got, err, tt.want)
			}
		})
	}
}

// Issue #45: a password hashed with older settings is hashed again at its
// next successful sign-in.
func TestNeedsRehash(t *testing.T) {
	current, _ := HashPassword("correct horse battery")
	tests := []struct {
		name string
		hash string
		want bool
	}{
		{"hashed with the current settings", current, false},
		{"fewer iterations", "$argon2id$v=19$m=19456,t=1,p=1$c2FsdA$aGFzaA", true},
		{"less memory", "$argon2id$v=19$m=4096,t=2,p=1$c2FsdA$aGFzaA", true},
		{"more parallelism", "$argon2id$v=19$m=19456,t=2,p=4$c2FsdA$aGFzaA", true},
		{"unreadable", "not-a-hash", true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := NeedsRehash(tt.hash); got != tt.want {
				t.Errorf("NeedsRehash(%q) = %v, want %v", tt.hash, got, tt.want)
			}
		})
	}
}

// Issue #45: at most 2 hashes are computed at once, so a burst of sign-ins
// cannot exhaust the memory of a small server.
func TestWithHashSlot_AtMostTwoAtOnce(t *testing.T) {
	var running, peak atomic.Int32
	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_ = withHashSlot(func() {
				n := running.Add(1)
				for {
					p := peak.Load()
					if n <= p || peak.CompareAndSwap(p, n) {
						break
					}
				}
				time.Sleep(20 * time.Millisecond)
				running.Add(-1)
			})
		}()
	}
	wg.Wait()
	if got := peak.Load(); got != 2 {
		t.Errorf("peak concurrent hashes = %d, want 2", got)
	}
}

// Issue #45: past 2 running hashes and 8 waiting for a slot, a check is
// refused with ErrBusy instead of queueing for ever.
func TestWithHashSlot_RefusesWhenTheQueueIsFull(t *testing.T) {
	const total = 20
	release := make(chan struct{})
	started := make(chan struct{}, total)
	refused := make(chan error, total)
	var wg sync.WaitGroup
	for i := 0; i < total; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			err := withHashSlot(func() {
				started <- struct{}{}
				<-release
			})
			if err != nil {
				refused <- err
			}
		}()
	}
	want := total - maxConcurrentHashes - maxQueuedHashes
	for i := 0; i < want; i++ {
		if err := <-refused; err != ErrBusy {
			t.Fatalf("refused with %v, want ErrBusy", err)
		}
	}
	close(release)
	wg.Wait()
	if n := len(refused); n != 0 {
		t.Errorf("%d more refused, want exactly %d", n, want)
	}
	if n := len(started); n != maxConcurrentHashes+maxQueuedHashes {
		t.Errorf("%d ran, want %d", n, maxConcurrentHashes+maxQueuedHashes)
	}
	if err := withHashSlot(func() {}); err != nil {
		t.Errorf("after the burst: %v, want a free slot", err)
	}
}
