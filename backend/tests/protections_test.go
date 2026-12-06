package tests

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/handlers"
)

// sendWith is do with request headers.
func sendWith(e *echo.Echo, method, path, body string, headers map[string]string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if body != "" {
		req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	return rec
}

// Issue #45: on every instance, open or not, a POST, PUT or DELETE that a
// browser sends from another site is refused with 403.
func TestCrossOrigin_RefusesUnsafeRequestsFromOtherSites(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)

	for name, tc := range map[string]struct {
		method, path string
		headers      map[string]string
		want         int
	}{
		"POST, cross-site":                {http.MethodPost, "/api/equipments", map[string]string{"Sec-Fetch-Site": "cross-site"}, http.StatusForbidden},
		"POST, same-site other origin":    {http.MethodPost, "/api/equipments", map[string]string{"Sec-Fetch-Site": "same-site"}, http.StatusForbidden},
		"PUT, cross-site":                 {http.MethodPut, "/api/equipments/" + itoa(id), map[string]string{"Sec-Fetch-Site": "cross-site"}, http.StatusForbidden},
		"DELETE, cross-site":              {http.MethodDelete, "/api/equipments/" + itoa(id), map[string]string{"Sec-Fetch-Site": "cross-site"}, http.StatusForbidden},
		"POST, Origin is another host":    {http.MethodPost, "/api/equipments", map[string]string{"Origin": "https://evil.example"}, http.StatusForbidden},
		"POST, same-origin":               {http.MethodPost, "/api/equipments", map[string]string{"Sec-Fetch-Site": "same-origin"}, http.StatusCreated},
		"POST, Origin is this host":       {http.MethodPost, "/api/equipments", map[string]string{"Origin": "http://example.com"}, http.StatusCreated},
		"POST, neither header (curl)":     {http.MethodPost, "/api/equipments", nil, http.StatusCreated},
		"GET, cross-site is safe":         {http.MethodGet, "/api/equipments", map[string]string{"Sec-Fetch-Site": "cross-site"}, http.StatusOK},
		"POST, user-initiated navigation": {http.MethodPost, "/api/equipments", map[string]string{"Sec-Fetch-Site": "none"}, http.StatusCreated},
	} {
		rec := sendWith(e, tc.method, tc.path, "", tc.headers)
		if rec.Code != tc.want {
			t.Errorf("%s: got %d (%s), want %d", name, rec.Code, rec.Body.String(), tc.want)
		}
		if tc.want == http.StatusForbidden && errorOf(t, rec) == "" {
			t.Errorf("%s: the 403 has no error message", name)
		}
	}
	if got, err := dbEquipmentCount(h); err != nil || got != 5 {
		t.Errorf("equipments after the refused requests = %d (%v), want 5 (the one seeded and the four allowed POSTs)", got, err)
	}
}

// Issue #45: it holds once sign-in is on too, even with a valid session.
func TestCrossOrigin_RefusesEvenWithAValidSession(t *testing.T) {
	e, h, _ := newTestServer(t)
	seedAccount(t, h, "alice", goodPassword, true)
	cookie := signIn(t, e, "alice", goodPassword)

	req := httptest.NewRequest(http.MethodDelete, "/api/session", nil)
	req.Header.Set("Sec-Fetch-Site", "cross-site")
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403, got %d (%s)", rec.Code, rec.Body.String())
	}
}

func dbEquipmentCount(h *handlers.Handler) (int, error) {
	var n int
	err := h.DB.QueryRow(`SELECT COUNT(*) FROM equipments`).Scan(&n)
	return n, err
}
