package accounts

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1"
	"crypto/subtle"
	"encoding/base32"
	"encoding/binary"
	"fmt"
	"net/url"
	"strconv"
	"time"
)

// The second factor's codes (doc/accounts.md, "The codes"): TOTP, RFC 6238,
// with the settings every authenticator app reads — 6 digits, HMAC-SHA-1, a
// new code every 30 seconds, a 160-bit secret. Computed with the standard
// library alone.
const (
	// TOTPLength is how long a code lasts.
	TOTPLength = 30 * time.Second
	// totpDigits is how many digits a code has.
	totpDigits = 6
	// totpSecretBytes is the length of a secret: 160 bits, shown in base32
	// as the 32-character setup key.
	totpSecretBytes = 20
	// totpWindowSteps is how many steps around the current one a code is
	// still accepted for: the one before and the one after.
	totpWindowSteps = 1
)

// TimeStep is the number of the 30-second step a time falls in.
func TimeStep(now time.Time) int64 { return now.Unix() / int64(TOTPLength.Seconds()) }

// NewTOTPSecret returns a fresh 160-bit secret, to tie an authenticator app
// to the account.
func NewTOTPSecret() ([]byte, error) {
	secret := make([]byte, totpSecretBytes)
	if _, err := rand.Read(secret); err != nil {
		return nil, fmt.Errorf("new TOTP secret: %w", err)
	}
	return secret, nil
}

// TOTPCode computes the code an app shows for a time step: HMAC-SHA-1 of the
// step counter, dynamically truncated to 6 digits (RFC 4226).
func TOTPCode(secret []byte, step int64) string {
	var counter [8]byte
	binary.BigEndian.PutUint64(counter[:], uint64(step))
	mac := hmac.New(sha1.New, secret)
	mac.Write(counter[:])
	sum := mac.Sum(nil)

	offset := sum[len(sum)-1] & 0x0f
	value := (int32(sum[offset])&0x7f)<<24 |
		(int32(sum[offset+1]&0xff) << 16) |
		(int32(sum[offset+2]&0xff) << 8) |
		int32(sum[offset+3]&0xff)
	return fmt.Sprintf("%0*d", totpDigits, value%1000000)
}

// VerifyTOTP checks a code typed at now: it is accepted for the current
// 30-second step, the one before and the one after, and only for a step
// later than lastStep, the last one whose code was accepted (the once-only
// rule; -1 when none was). It returns the step the code was for, so the
// caller stores it as the new last accepted step. Codes are compared in
// constant time.
func VerifyTOTP(secret []byte, typed string, lastStep int64, now time.Time) (ok bool, step int64) {
	if len(typed) != totpDigits {
		return false, 0
	}
	for _, r := range typed {
		if r < '0' || r > '9' {
			return false, 0
		}
	}
	current := TimeStep(now)
	for s := current - totpWindowSteps; s <= current+totpWindowSteps; s++ {
		if s <= lastStep {
			continue
		}
		if subtle.ConstantTimeCompare([]byte(typed), []byte(TOTPCode(secret, s))) == 1 {
			return true, s
		}
	}
	return false, 0
}

// IsAppCode says whether a typed code is one from an app: exactly 6 digits.
// Anything else is tried as a recovery code (doc/accounts.md, "The code
// step").
func IsAppCode(code string) bool {
	if len(code) != totpDigits {
		return false
	}
	for _, r := range code {
		if r < '0' || r > '9' {
			return false
		}
	}
	return true
}

// TOTPSetupKey is the secret as the person can also type it: base32
// without padding, 32 characters (doc/accounts.md, "Turning it on").
func TOTPSetupKey(secret []byte) string {
	return base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(secret)
}

// OtpAuthURI builds the otpauth:// link the QR code carries (doc/accounts.md,
// "Turning it on"): the issuer names the instance so two of them look
// different in the app, the account is the username, and the secret is the
// base32 setup key shown beside the code.
func OtpAuthURI(issuer, account string, secret []byte) string {
	key := TOTPSetupKey(secret)
	label := url.PathEscape(issuer + ":" + account)
	query := url.Values{
		"secret":    {key},
		"issuer":    {issuer},
		"algorithm": {"SHA1"},
		"digits":    {strconv.Itoa(totpDigits)},
		"period":    {strconv.Itoa(int(TOTPLength.Seconds()))},
	}
	return "otpauth://totp/" + label + "?" + query.Encode()
}
