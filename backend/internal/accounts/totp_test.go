package accounts

import (
	"encoding/base32"
	"strings"
	"testing"
	"time"
)

// Issue #236: the second factor's codes are TOTP (RFC 6238) — 6 digits,
// HMAC-SHA-1, one new code every 30 seconds — computed with the standard
// library, as every authenticator app reads them (doc/accounts.md, "The
// codes").

// rfcSecret is the secret of RFC 6238's test vectors, Appendix B.
var rfcSecret = []byte("12345678901234567890")

// rfc6238 is RFC 6238 Appendix B for SHA-1: a time and the last 6 digits of
// the HOTP value the RFC gives for it.
var rfc6238 = []struct {
	when time.Time
	code string
}{
	{time.Unix(59, 0), "287082"},
	{time.Unix(1111111109, 0), "081804"},
	{time.Unix(1111111111, 0), "050471"},
	{time.Unix(1234567890, 0), "005924"},
	{time.Unix(2000000000, 0), "279037"},
	{time.Unix(20000000000, 0), "353130"},
}

func TestTOTPCode_RFC6238Vectors(t *testing.T) {
	for _, tt := range rfc6238 {
		t.Run(tt.when.Format("2006-01-02 15:04:05"), func(t *testing.T) {
			got := TOTPCode(rfcSecret, TimeStep(tt.when))
			if got != tt.code {
				t.Errorf("TOTPCode at %d = %q, want %q", tt.when.Unix(), got, tt.code)
			}
		})
	}
}

// TestTimeStep bounds the step a time falls in: it changes on the 30-second
// mark, and codes computed for the same step agree wherever inside it.
func TestTimeStep(t *testing.T) {
	tests := []struct {
		name string
		when time.Time
		step int64
	}{
		{"the epoch is step 0", time.Unix(0, 0), 0},
		{"29 seconds in is still step 0", time.Unix(29, 0), 0},
		{"30 seconds in is step 1", time.Unix(30, 0), 1},
		{"a minute in is step 2", time.Unix(60, 0), 2},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := TimeStep(tt.when); got != tt.step {
				t.Errorf("TimeStep(%d) = %d, want %d", tt.when.Unix(), got, tt.step)
			}
		})
	}
}

func TestNewTOTPSecret(t *testing.T) {
	first, err := NewTOTPSecret()
	if err != nil {
		t.Fatalf("NewTOTPSecret: %v", err)
	}
	if len(first) != totpSecretBytes {
		t.Errorf("secret is %d bytes, want %d (160 bits)", len(first), totpSecretBytes)
	}
	second, err := NewTOTPSecret()
	if err != nil {
		t.Fatalf("NewTOTPSecret: %v", err)
	}
	if string(first) == string(second) {
		t.Error("two secrets are the same")
	}
}

// TestVerifyTOTP_Window checks the ±1 rule: a code is accepted for its own
// step, the one before and the one after, and refused outside.
func TestVerifyTOTP_Window(t *testing.T) {
	now := time.Unix(1111111109, 0) // rfc6238: step 37037036
	n := TimeStep(now)
	tests := []struct {
		name     string
		typed    string
		ok       bool
		wantStep int64
	}{
		{"the current step", TOTPCode(rfcSecret, n), true, n},
		{"the step before", TOTPCode(rfcSecret, n-1), true, n - 1},
		{"the step after", TOTPCode(rfcSecret, n+1), true, n + 1},
		{"two steps before", TOTPCode(rfcSecret, n-2), false, 0},
		{"two steps after", TOTPCode(rfcSecret, n+2), false, 0},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			ok, step := VerifyTOTP(rfcSecret, tt.typed, -1, now)
			if ok != tt.ok {
				t.Errorf("VerifyTOTP(%q) = %v, want %v", tt.typed, ok, tt.ok)
			}
			if ok && step != tt.wantStep {
				t.Errorf("step = %d, want %d", step, tt.wantStep)
			}
		})
	}
}

// TestVerifyTOTP_OnceOnly pins the once-only rule: a code for a step the
// account already accepted is refused, even inside the window; a code for a
// later step still works (doc/accounts.md, "A code works once").
func TestVerifyTOTP_OnceOnly(t *testing.T) {
	now := time.Unix(1111111109, 0)
	n := TimeStep(now)
	code := TOTPCode(rfcSecret, n)
	before := TOTPCode(rfcSecret, n-1)
	after := TOTPCode(rfcSecret, n+1)

	tests := []struct {
		name  string
		typed string
		last  int64
		ok    bool
	}{
		{"the code of the last accepted step, again", code, n, false},
		{"a code accepted for the step before, again", before, n - 1, false},
		{"the current code when the step before was accepted", code, n - 1, true},
		{"a code for a later step after one was accepted", after, n - 1, true},
		{"the first code of an account with none accepted", code, -1, true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			ok, step := VerifyTOTP(rfcSecret, tt.typed, tt.last, now)
			if ok != tt.ok {
				t.Errorf("VerifyTOTP(%q, last=%d) = %v, want %v", tt.typed, tt.last, ok, tt.ok)
			}
			if ok && step <= tt.last {
				t.Errorf("step = %d, want later than last %d", step, tt.last)
			}
		})
	}
}

// TestVerifyTOTP_RejectsNotACode checks what is not a code from an app:
// letters (a recovery code goes another way), spaces and dashes are not
// stripped here, and no 6 digits means no match.
func TestVerifyTOTP_RejectsNotACode(t *testing.T) {
	now := time.Unix(1111111109, 0)
	for _, typed := range []string{"", "70180", "7018044", "k7qm2-x9cfd", "701 804", "abc123", "000000"} {
		if ok, _ := VerifyTOTP(rfcSecret, typed, -1, now); ok {
			t.Errorf("VerifyTOTP(%q) was accepted", typed)
		}
	}
}

// TestIsAppCode: the sign-in code field takes both a code from the app and a
// recovery code; 6 digits alone are a code from the app, anything else goes
// the recovery way (doc/accounts.md, "The code step").
func TestIsAppCode(t *testing.T) {
	tests := []struct {
		typed string
		want  bool
	}{
		{"123456", true},
		{"000000", true},
		{"12345", false},
		{"1234567", false},
		{"12345a", false},
		{"123 456", false},
		{"k7qm2-x9cfd", false},
		{"", false},
	}
	for _, tt := range tests {
		t.Run("'"+tt.typed+"'", func(t *testing.T) {
			if got := IsAppCode(tt.typed); got != tt.want {
				t.Errorf("IsAppCode(%q) = %v, want %v", tt.typed, got, tt.want)
			}
		})
	}
}

// TestOtpAuthURI checks the link an app scans: the issuer names the instance,
// the account is the username, and the secret is the base32 setup key the
// person can also type (doc/accounts.md, "Turning it on").
func TestOtpAuthURI(t *testing.T) {
	secret := []byte("12345678901234567890")
	key := base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(secret)

	uri := OtpAuthURI("OpenMaintenance", "alice", secret)
	want := "otpauth://totp/OpenMaintenance:alice?algorithm=SHA1&digits=6" +
		"&issuer=OpenMaintenance&period=30&secret=" + key
	if uri != want {
		t.Errorf("OtpAuthURI = %q, want %q", uri, want)
	}
	if !strings.Contains(uri, key) {
		t.Errorf("OtpAuthURI does not carry the setup key")
	}
}
