package tests

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/handlers"
)

// Issue #390 slice 2: signed-in account route to set or clear language and region

// TestSetAccountLocale_SetLanguageAndRegion tests setting both language and region
func TestSetAccountLocale_SetLanguageAndRegion(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", "password123", true)
	cookie := signInAs(t, e, h, "alice", "password123")

	body, _ := json.Marshal(map[string]string{"language": "fr", "region": "FR"})
	req := httptest.NewRequest(http.MethodPut, "/api/account/locale", bytes.NewReader(body))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.RemoteAddr = localClient
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	if rec.Code != http.StatusNoContent {
		t.Fatalf("expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}

	// Verify the session now reflects the stored values
	req = httptest.NewRequest(http.MethodGet, "/api/session", nil)
	req.RemoteAddr = localClient
	req.AddCookie(cookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("GET /session: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	var resp struct {
		Open    bool `json:"open"`
		Account struct {
			Username string  `json:"username"`
			Language *string `json:"language"`
			Region   *string `json:"region"`
		} `json:"account"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("GET /session: unmarshal: %v", err)
	}
	if resp.Account.Language == nil || *resp.Account.Language != "fr" {
		t.Errorf("Account.Language = %v, want 'fr'", resp.Account.Language)
	}
	if resp.Account.Region == nil || *resp.Account.Region != "FR" {
		t.Errorf("Account.Region = %v, want 'FR'", resp.Account.Region)
	}
}

// TestSetAccountLocale_SetLanguageOnly tests setting only language
func TestSetAccountLocale_SetLanguageOnly(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", "password123", true)
	cookie := signInAs(t, e, h, "alice", "password123")

	body, _ := json.Marshal(map[string]string{"language": "es"})
	req := httptest.NewRequest(http.MethodPut, "/api/account/locale", bytes.NewReader(body))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.RemoteAddr = localClient
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	if rec.Code != http.StatusNoContent {
		t.Fatalf("expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}

	// Verify only language is set
	req = httptest.NewRequest(http.MethodGet, "/api/session", nil)
	req.RemoteAddr = localClient
	req.AddCookie(cookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	var resp struct {
		Account struct {
			Language *string `json:"language"`
			Region   *string `json:"region"`
		} `json:"account"`
	}
	json.Unmarshal(rec.Body.Bytes(), &resp)
	if resp.Account.Language == nil || *resp.Account.Language != "es" {
		t.Errorf("Account.Language = %v, want 'es'", resp.Account.Language)
	}
	if resp.Account.Region != nil {
		t.Errorf("Account.Region = %v, want nil", resp.Account.Region)
	}
}

// TestSetAccountLocale_SetRegionOnly tests setting only region
func TestSetAccountLocale_SetRegionOnly(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", "password123", true)
	cookie := signInAs(t, e, h, "alice", "password123")

	body, _ := json.Marshal(map[string]string{"region": "US"})
	req := httptest.NewRequest(http.MethodPut, "/api/account/locale", bytes.NewReader(body))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.RemoteAddr = localClient
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	if rec.Code != http.StatusNoContent {
		t.Fatalf("expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}

	// Verify only region is set
	req = httptest.NewRequest(http.MethodGet, "/api/session", nil)
	req.RemoteAddr = localClient
	req.AddCookie(cookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	var resp struct {
		Account struct {
			Language *string `json:"language"`
			Region   *string `json:"region"`
		} `json:"account"`
	}
	json.Unmarshal(rec.Body.Bytes(), &resp)
	if resp.Account.Language != nil {
		t.Errorf("Account.Language = %v, want nil", resp.Account.Language)
	}
	if resp.Account.Region == nil || *resp.Account.Region != "US" {
		t.Errorf("Account.Region = %v, want 'US'", resp.Account.Region)
	}
}

// TestSetAccountLocale_ClearBoth tests clearing both language and region
func TestSetAccountLocale_ClearBoth(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", "password123", true)
	cookie := signInAs(t, e, h, "alice", "password123")

	// First set both
	body, _ := json.Marshal(map[string]string{"language": "fr", "region": "FR"})
	req := httptest.NewRequest(http.MethodPut, "/api/account/locale", bytes.NewReader(body))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.RemoteAddr = localClient
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	// Now clear both
	body, _ = json.Marshal(map[string]interface{}{"language": nil, "region": nil})
	req = httptest.NewRequest(http.MethodPut, "/api/account/locale", bytes.NewReader(body))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.RemoteAddr = localClient
	req.AddCookie(cookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	if rec.Code != http.StatusNoContent {
		t.Fatalf("expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}

	// Verify both are cleared
	req = httptest.NewRequest(http.MethodGet, "/api/session", nil)
	req.RemoteAddr = localClient
	req.AddCookie(cookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	var resp struct {
		Account struct {
			Language *string `json:"language"`
			Region   *string `json:"region"`
		} `json:"account"`
	}
	json.Unmarshal(rec.Body.Bytes(), &resp)
	if resp.Account.Language != nil {
		t.Errorf("Account.Language = %v, want nil", resp.Account.Language)
	}
	if resp.Account.Region != nil {
		t.Errorf("Account.Region = %v, want nil", resp.Account.Region)
	}
}

// TestSetAccountLocale_UnsupportedLanguage tests that unsupported language is refused
func TestSetAccountLocale_UnsupportedLanguage(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", "password123", true)
	cookie := signInAs(t, e, h, "alice", "password123")

	body, _ := json.Marshal(map[string]string{"language": "de"})
	req := httptest.NewRequest(http.MethodPut, "/api/account/locale", bytes.NewReader(body))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.RemoteAddr = localClient
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d (%s)", rec.Code, rec.Body.String())
	}
	var errResp struct {
		Error string  `json:"error"`
		Code  *string `json:"code"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &errResp); err != nil {
		t.Fatalf("unmarshal error: %v", err)
	}
	if errResp.Code == nil || *errResp.Code != "unsupported_language" {
		t.Errorf("error code = %v, want 'unsupported_language'", errResp.Code)
	}
}

// TestSetAccountLocale_UnknownRegion tests that unknown region is refused
func TestSetAccountLocale_UnknownRegion(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", "password123", true)
	cookie := signInAs(t, e, h, "alice", "password123")

	body, _ := json.Marshal(map[string]string{"region": "XX"})
	req := httptest.NewRequest(http.MethodPut, "/api/account/locale", bytes.NewReader(body))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.RemoteAddr = localClient
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d (%s)", rec.Code, rec.Body.String())
	}
	var errResp struct {
		Error string  `json:"error"`
		Code  *string `json:"code"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &errResp); err != nil {
		t.Fatalf("unmarshal error: %v", err)
	}
	if errResp.Code == nil || *errResp.Code != "unknown_region" {
		t.Errorf("error code = %v, want 'unknown_region'", errResp.Code)
	}
}

// TestSetAccountLocale_AtomicRefusal tests that both invalid together is refused atomically
func TestSetAccountLocale_AtomicRefusal(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", "password123", true)
	cookie := signInAs(t, e, h, "alice", "password123")

	// Set valid values first
	body, _ := json.Marshal(map[string]string{"language": "fr", "region": "FR"})
	req := httptest.NewRequest(http.MethodPut, "/api/account/locale", bytes.NewReader(body))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.RemoteAddr = localClient
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("setup: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}

	// Now try to set both invalid - should be refused atomically
	body, _ = json.Marshal(map[string]string{"language": "de", "region": "XX"})
	req = httptest.NewRequest(http.MethodPut, "/api/account/locale", bytes.NewReader(body))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.RemoteAddr = localClient
	req.AddCookie(cookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d (%s)", rec.Code, rec.Body.String())
	}

	// Verify original values are still intact (atomic refusal)
	req = httptest.NewRequest(http.MethodGet, "/api/session", nil)
	req.RemoteAddr = localClient
	req.AddCookie(cookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	var resp struct {
		Account struct {
			Language *string `json:"language"`
			Region   *string `json:"region"`
		} `json:"account"`
	}
	json.Unmarshal(rec.Body.Bytes(), &resp)
	if resp.Account.Language == nil || *resp.Account.Language != "fr" {
		t.Errorf("Account.Language = %v, want 'fr' (unchanged)", resp.Account.Language)
	}
	if resp.Account.Region == nil || *resp.Account.Region != "FR" {
		t.Errorf("Account.Region = %v, want 'FR' (unchanged)", resp.Account.Region)
	}
}

// TestSetAccountLocale_NoSession tests that request without session is refused
func TestSetAccountLocale_NoSession(t *testing.T) {
	e, _, _ := newTestServer(t)

	body, _ := json.Marshal(map[string]string{"language": "fr", "region": "FR"})
	req := httptest.NewRequest(http.MethodPut, "/api/account/locale", bytes.NewReader(body))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.RemoteAddr = localClient
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d (%s)", rec.Code, rec.Body.String())
	}
}

// TestSetAccountLocale_AccountIsolation tests that one account cannot change another
func TestSetAccountLocale_AccountIsolation(t *testing.T) {
	e, h, _ := newTestServer(t)
	// Create two accounts
	seedAccount(t, h, "alice", "password123", true)
	seedAccount(t, h, "bob", "password456", false)
	cookieAlice := signInAs(t, e, h, "alice", "password123")
	cookieBob := signInAs(t, e, h, "bob", "password456")

	// Alice sets her locale
	body, _ := json.Marshal(map[string]string{"language": "fr", "region": "FR"})
	req := httptest.NewRequest(http.MethodPut, "/api/account/locale", bytes.NewReader(body))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.RemoteAddr = localClient
	req.AddCookie(cookieAlice)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("alice setup: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}

	// Bob's session should still have Automatic (null)
	req = httptest.NewRequest(http.MethodGet, "/api/session", nil)
	req.RemoteAddr = localClient
	req.AddCookie(cookieBob)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	var resp struct {
		Account struct {
			Language *string `json:"language"`
			Region   *string `json:"region"`
		} `json:"account"`
	}
	json.Unmarshal(rec.Body.Bytes(), &resp)
	if resp.Account.Language != nil {
		t.Errorf("Bob's Account.Language = %v, want nil (unchanged)", resp.Account.Language)
	}
	if resp.Account.Region != nil {
		t.Errorf("Bob's Account.Region = %v, want nil (unchanged)", resp.Account.Region)
	}
}

// TestSetAccountLocale_PartialUpdatePreservesOtherField tests that omitting a field
// preserves its current value (fix for review finding 2 on PR #403)
func TestSetAccountLocale_PartialUpdatePreservesOtherField(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", "password123", true)
	cookie := signInAs(t, e, h, "alice", "password123")

	// First set both language and region
	body, _ := json.Marshal(map[string]string{"language": "fr", "region": "FR"})
	req := httptest.NewRequest(http.MethodPut, "/api/account/locale", bytes.NewReader(body))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.RemoteAddr = localClient
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("setup: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}

	// Now update only language - region should be preserved
	body, _ = json.Marshal(map[string]string{"language": "es"})
	req = httptest.NewRequest(http.MethodPut, "/api/account/locale", bytes.NewReader(body))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.RemoteAddr = localClient
	req.AddCookie(cookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	if rec.Code != http.StatusNoContent {
		t.Fatalf("expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}

	// Verify language changed but region preserved
	req = httptest.NewRequest(http.MethodGet, "/api/session", nil)
	req.RemoteAddr = localClient
	req.AddCookie(cookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	var resp struct {
		Account struct {
			Language *string `json:"language"`
			Region   *string `json:"region"`
		} `json:"account"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("GET /session: unmarshal: %v", err)
	}
	if resp.Account.Language == nil || *resp.Account.Language != "es" {
		t.Errorf("Account.Language = %v, want 'es'", resp.Account.Language)
	}
	if resp.Account.Region == nil || *resp.Account.Region != "FR" {
		t.Errorf("Account.Region = %v, want 'FR' (preserved)", resp.Account.Region)
	}
}

// TestSetAccountLocale_ExplicitNullClearsOnlyThatField tests that explicit null
// clears only that field (fix for review finding 2 on PR #403)
func TestSetAccountLocale_ExplicitNullClearsOnlyThatField(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", "password123", true)
	cookie := signInAs(t, e, h, "alice", "password123")

	// First set both
	body, _ := json.Marshal(map[string]string{"language": "fr", "region": "FR"})
	req := httptest.NewRequest(http.MethodPut, "/api/account/locale", bytes.NewReader(body))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.RemoteAddr = localClient
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("setup: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}

	// Now clear only region with explicit null - language should be preserved
	body, _ = json.Marshal(map[string]interface{}{"region": nil})
	req = httptest.NewRequest(http.MethodPut, "/api/account/locale", bytes.NewReader(body))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.RemoteAddr = localClient
	req.AddCookie(cookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	if rec.Code != http.StatusNoContent {
		t.Fatalf("expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}

	// Verify language preserved, region cleared
	req = httptest.NewRequest(http.MethodGet, "/api/session", nil)
	req.RemoteAddr = localClient
	req.AddCookie(cookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	var resp struct {
		Account struct {
			Language *string `json:"language"`
			Region   *string `json:"region"`
		} `json:"account"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("GET /session: unmarshal: %v", err)
	}
	if resp.Account.Language == nil || *resp.Account.Language != "fr" {
		t.Errorf("Account.Language = %v, want 'fr' (preserved)", resp.Account.Language)
	}
	if resp.Account.Region != nil {
		t.Errorf("Account.Region = %v, want nil (cleared)", resp.Account.Region)
	}
}

// TestSetAccountLocale_EmptyObjectPreservesBoth tests that empty object preserves both
// (fix for review finding 2 on PR #403)
func TestSetAccountLocale_EmptyObjectPreservesBoth(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", "password123", true)
	cookie := signInAs(t, e, h, "alice", "password123")

	// First set both
	body, _ := json.Marshal(map[string]string{"language": "fr", "region": "FR"})
	req := httptest.NewRequest(http.MethodPut, "/api/account/locale", bytes.NewReader(body))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.RemoteAddr = localClient
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("setup: expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}

	// Now send empty object - both should be preserved
	body, _ = json.Marshal(map[string]interface{}{})
	req = httptest.NewRequest(http.MethodPut, "/api/account/locale", bytes.NewReader(body))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.RemoteAddr = localClient
	req.AddCookie(cookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	if rec.Code != http.StatusNoContent {
		t.Fatalf("expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}

	// Verify both preserved
	req = httptest.NewRequest(http.MethodGet, "/api/session", nil)
	req.RemoteAddr = localClient
	req.AddCookie(cookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	var resp struct {
		Account struct {
			Language *string `json:"language"`
			Region   *string `json:"region"`
		} `json:"account"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("GET /session: unmarshal: %v", err)
	}
	if resp.Account.Language == nil || *resp.Account.Language != "fr" {
		t.Errorf("Account.Language = %v, want 'fr' (preserved)", resp.Account.Language)
	}
	if resp.Account.Region == nil || *resp.Account.Region != "FR" {
		t.Errorf("Account.Region = %v, want 'FR' (preserved)", resp.Account.Region)
	}
}

// TestSetAccountLocale_AcceptsMissingRegions tests that regions wrongly refused
// by the old 25-code allowlist are now accepted (PT, PL, IE, ZA, CL)
func TestSetAccountLocale_AcceptsMissingRegions(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", "password123", true)
	cookie := signInAs(t, e, h, "alice", "password123")

	// Test each previously-rejected region
	missingRegions := []string{"PT", "PL", "IE", "ZA", "CL"}
	for _, region := range missingRegions {
		body, _ := json.Marshal(map[string]string{"region": region})
		req := httptest.NewRequest(http.MethodPut, "/api/account/locale", bytes.NewReader(body))
		req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
		req.RemoteAddr = localClient
		req.AddCookie(cookie)
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)

		if rec.Code != http.StatusNoContent {
			t.Errorf("region %s: expected 204, got %d (%s)", region, rec.Code, rec.Body.String())
		}
	}
}

// TestSetAccountLocale_RejectsInvalidRegion tests that invalid codes are refused
func TestSetAccountLocale_RejectsInvalidRegion(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", "password123", true)
	cookie := signInAs(t, e, h, "alice", "password123")

	invalidRegions := []string{"XX", "YY", "ZZ", "QQ", "00"}
	for _, region := range invalidRegions {
		body, _ := json.Marshal(map[string]string{"region": region})
		req := httptest.NewRequest(http.MethodPut, "/api/account/locale", bytes.NewReader(body))
		req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
		req.RemoteAddr = localClient
		req.AddCookie(cookie)
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)

		if rec.Code != http.StatusBadRequest {
			t.Errorf("region %s: expected 400, got %d (%s)", region, rec.Code, rec.Body.String())
		}
		var errResp struct {
			Code *string `json:"code"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &errResp); err != nil {
			t.Fatalf("region %s: unmarshal error: %v", region, err)
		}
		if errResp.Code == nil || *errResp.Code != "unknown_region" {
			t.Errorf("region %s: error code = %v, want 'unknown_region'", region, errResp.Code)
		}
	}
}

// TestSetAccountLocale_FullISO3166Coverage tests that all codes from the
// public-domain ISO 3166-1 alpha-2 table are accepted
func TestSetAccountLocale_FullISO3166Coverage(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", "password123", true)
	cookie := signInAs(t, e, h, "alice", "password123")

	// Read the checked-in full ISO 3166-1 alpha-2 table
	data, err := os.ReadFile("iso3166_full.tab")
	if err != nil {
		t.Fatalf("read iso3166_full.tab: %v", err)
	}
	lines := bytes.Split(bytes.TrimSpace(data), []byte("\n"))
	if len(lines) != 249 {
		t.Fatalf("expected 249 codes, got %d", len(lines))
	}

	for _, line := range lines {
		code := string(bytes.TrimSpace(line))
		if code == "" {
			continue
		}
		body, _ := json.Marshal(map[string]string{"region": code})
		req := httptest.NewRequest(http.MethodPut, "/api/account/locale", bytes.NewReader(body))
		req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
		req.RemoteAddr = localClient
		req.AddCookie(cookie)
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)

		if rec.Code != http.StatusNoContent {
			t.Errorf("region %s: expected 204, got %d (%s)", code, rec.Code, rec.Body.String())
		}
	}
}

// signInAs is a helper to sign in as a specific user
func signInAs(t *testing.T, e *echo.Echo, h *handlers.Handler, username, password string) *http.Cookie {
	t.Helper()
	rec := do(e, http.MethodPost, "/api/session", map[string]string{"username": username, "password": password})
	if rec.Code != http.StatusNoContent {
		t.Fatalf("sign in as %s: expected 204, got %d (%s)", username, rec.Code, rec.Body.String())
	}
	return sessionCookie(t, rec)
}
