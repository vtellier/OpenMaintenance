package tests

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// Issue #229: DELETE /api/session always clears the cookie and answers 204,
// even when the database fails (doc/accounts.md); the error goes to the log.
func TestSignOut_ClearsTheCookieWhenTheDatabaseFails(t *testing.T) {
	tests := []struct {
		name   string
		break_ string
	}{
		{"the accounts table fails (the gate)", `ALTER TABLE accounts RENAME TO accounts_gone`},
		{"the sessions table fails (the session lookup)", `ALTER TABLE sessions RENAME TO sessions_gone`},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			e, h, _ := newTestServer(t)
			seedAccount(t, h, "alice", goodPassword, true)
			cookie := signIn(t, e, "alice", goodPassword)
			logged := captureLog(t)
			if _, err := h.DB.Exec(tt.break_); err != nil {
				t.Fatalf("break the database: %v", err)
			}

			req := httptest.NewRequest(http.MethodDelete, "/api/session", nil)
			req.AddCookie(cookie)
			rec := httptest.NewRecorder()
			e.ServeHTTP(rec, req)

			if rec.Code != http.StatusNoContent {
				t.Fatalf("expected 204, got %d (%s)", rec.Code, rec.Body.String())
			}
			var cleared bool
			for _, c := range rec.Result().Cookies() {
				if c.Name == "om_session" && c.MaxAge < 0 {
					cleared = true
				}
			}
			if !cleared {
				t.Errorf("the session cookie is not cleared: %v", rec.Result().Header["Set-Cookie"])
			}
			if !strings.Contains(logged.String(), "DELETE /api/session") {
				t.Errorf("the database error is not logged:\n%s", logged.String())
			}
		})
	}
}
