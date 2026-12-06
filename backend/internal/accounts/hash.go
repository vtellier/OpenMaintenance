package accounts

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"fmt"
	"strings"
	"sync"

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
)

var hashSlots = make(chan struct{}, maxConcurrentHashes)

// withHashSlot runs fn once one of the hash slots is free.
func withHashSlot(fn func()) {
	hashSlots <- struct{}{}
	defer func() { <-hashSlots }()
	fn()
}

type argonParams struct {
	memory  uint32
	time    uint32
	threads uint8
}

var currentParams = argonParams{memory: argonMemoryKiB, time: argonTime, threads: argonThreads}

// HashPassword returns the argon2id PHC string of password, with a random
// salt: $argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>.
func HashPassword(password string) (string, error) {
	salt := make([]byte, argonSaltLen)
	if _, err := rand.Read(salt); err != nil {
		return "", fmt.Errorf("hash password: %w", err)
	}
	return encodeHash(currentParams, salt, deriveKey(password, salt, currentParams, argonKeyLen)), nil
}

// VerifyPassword reports whether password matches hash. An empty or
// unreadable hash (no password chosen yet) never matches.
func VerifyPassword(password, hash string) bool {
	p, salt, want, ok := decodeHash(hash)
	if !ok {
		return false
	}
	got := deriveKey(password, salt, p, uint32(len(want)))
	return subtle.ConstantTimeCompare(got, want) == 1
}

var (
	dummyOnce sync.Once
	dummyHash string
)

// VerifyPasswordOrDummy is VerifyPassword, except that a hash that cannot be
// read (an account with no password chosen, an unknown username) is checked
// against a dummy one, so that every failure takes the same time. It reports
// false for such a hash.
func VerifyPasswordOrDummy(password, hash string) bool {
	if _, _, _, ok := decodeHash(hash); ok {
		return VerifyPassword(password, hash)
	}
	dummyOnce.Do(func() { dummyHash, _ = HashPassword("dummy password, never matched") })
	VerifyPassword(password, dummyHash)
	return false
}

// NeedsRehash reports whether hash was made with other settings than the
// current ones, or cannot be read: it is then hashed again at the next
// successful sign-in.
func NeedsRehash(hash string) bool {
	p, _, _, ok := decodeHash(hash)
	return !ok || p != currentParams
}

func deriveKey(password string, salt []byte, p argonParams, keyLen uint32) []byte {
	var key []byte
	withHashSlot(func() {
		key = argon2.IDKey([]byte(password), salt, p.time, p.memory, p.threads, keyLen)
	})
	return key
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
