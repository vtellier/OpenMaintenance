package accounts

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"golang.org/x/crypto/argon2"
)

// argon2id settings: one of OWASP's recommended sets (doc/accounts.md).
const (
	argonMemoryKiB = 19 * 1024 // 19 MiB
	argonTime      = 2
	argonThreads   = 1
	argonKeyLen    = 32
	argonSaltLen   = 16

	// maxConcurrentHashes bounds the memory a burst of sign-ins can take.
	maxConcurrentHashes = 2

	// maxQueuedHashes bounds the checks waiting for a slot: past it, a check
	// is refused with ErrBusy instead of piling up memory and time.
	maxQueuedHashes = 8

	// BusyRetryAfter is what to tell a refused client (Retry-After).
	BusyRetryAfter = 5 * time.Second
)

// ErrBusy is returned when too many password checks are already waiting.
var ErrBusy = errors.New("too many password checks at once")

var (
	hashSlots = make(chan struct{}, maxConcurrentHashes)
	hashQueue atomic.Int32 // the checks waiting for a slot
)

// withHashSlot runs fn once one of the hash slots is free, or returns ErrBusy
// when maxQueuedHashes checks already wait.
func withHashSlot(fn func()) error { return runInHashSlot(true, fn) }

func runInHashSlot(bounded bool, fn func()) error {
	select {
	case hashSlots <- struct{}{}:
	default:
		if hashQueue.Add(1) > maxQueuedHashes && bounded {
			hashQueue.Add(-1)
			return ErrBusy
		}
		hashSlots <- struct{}{}
		hashQueue.Add(-1)
	}
	defer func() { <-hashSlots }()
	fn()
	return nil
}

type argonParams struct {
	memory  uint32
	time    uint32
	threads uint8
}

var currentParams = argonParams{memory: argonMemoryKiB, time: argonTime, threads: argonThreads}

// HashPassword returns the argon2id PHC string of password, with a random
// salt: $argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>. It returns ErrBusy when
// too many checks wait for a slot.
func HashPassword(password string) (string, error) { return hashPassword(password, true) }

func hashPassword(password string, bounded bool) (string, error) {
	salt := make([]byte, argonSaltLen)
	if _, err := rand.Read(salt); err != nil {
		return "", fmt.Errorf("hash password: %w", err)
	}
	key, err := deriveKey(password, salt, currentParams, argonKeyLen, bounded)
	if err != nil {
		return "", err
	}
	return encodeHash(currentParams, salt, key), nil
}

// VerifyPassword reports whether password matches hash. An empty or
// unreadable hash (no password chosen yet) never matches. It returns ErrBusy
// when too many checks wait for a slot.
func VerifyPassword(password, hash string) (bool, error) {
	p, salt, want, ok := decodeHash(hash)
	if !ok {
		return false, nil
	}
	got, err := deriveKey(password, salt, p, uint32(len(want)), true)
	if err != nil {
		return false, err
	}
	return subtle.ConstantTimeCompare(got, want) == 1, nil
}

var (
	dummyOnce sync.Once
	dummyHash string
)

// VerifyPasswordOrDummy is VerifyPassword, except that a hash that cannot be
// read (an account with no password chosen, an unknown username) is checked
// against a dummy one, so that every failure takes the same time. It reports
// false for such a hash.
func VerifyPasswordOrDummy(password, hash string) (bool, error) {
	if _, _, _, ok := decodeHash(hash); ok {
		return VerifyPassword(password, hash)
	}
	dummyOnce.Do(func() { dummyHash, _ = hashPassword("dummy password, never matched", false) })
	if _, err := VerifyPassword(password, dummyHash); err != nil {
		return false, err
	}
	return false, nil
}

// NeedsRehash reports whether hash was made with other settings than the
// current ones, or cannot be read: it is then hashed again at the next
// successful sign-in.
func NeedsRehash(hash string) bool {
	p, _, _, ok := decodeHash(hash)
	return !ok || p != currentParams
}

func deriveKey(password string, salt []byte, p argonParams, keyLen uint32, bounded bool) ([]byte, error) {
	var key []byte
	err := runInHashSlot(bounded, func() {
		key = argon2.IDKey([]byte(password), salt, p.time, p.memory, p.threads, keyLen)
	})
	return key, err
}

func encodeHash(p argonParams, salt, key []byte) string {
	b64 := base64.RawStdEncoding
	return fmt.Sprintf("$argon2id$v=%d$m=%d,t=%d,p=%d$%s$%s",
		argon2.Version, p.memory, p.time, p.threads, b64.EncodeToString(salt), b64.EncodeToString(key))
}

func decodeHash(hash string) (p argonParams, salt, key []byte, ok bool) {
	parts := strings.Split(hash, "$")
	if len(parts) != 6 || parts[0] != "" || parts[1] != "argon2id" {
		return p, nil, nil, false
	}
	var version int
	if n, err := fmt.Sscanf(parts[2], "v=%d", &version); n != 1 || err != nil || version != argon2.Version {
		return p, nil, nil, false
	}
	var threads uint
	if n, err := fmt.Sscanf(parts[3], "m=%d,t=%d,p=%d", &p.memory, &p.time, &threads); n != 3 || err != nil || threads == 0 || threads > 255 {
		return p, nil, nil, false
	}
	p.threads = uint8(threads)
	salt, err := base64.RawStdEncoding.Strict().DecodeString(parts[4])
	if err != nil || len(salt) == 0 {
		return p, nil, nil, false
	}
	key, err = base64.RawStdEncoding.Strict().DecodeString(parts[5])
	if err != nil || len(key) == 0 {
		return p, nil, nil, false
	}
	return p, salt, key, true
}
