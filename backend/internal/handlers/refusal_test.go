package handlers

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/labstack/echo/v4"
)

func TestTooBusy_CarriesItsCode(t *testing.T) {
	e := echo.New()
	rec := httptest.NewRecorder()
	if err := tooBusy(e.NewContext(httptest.NewRequest(http.MethodPost, "/", nil), rec)); err != nil {
		t.Fatal(err)
	}
	var got map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if rec.Code != http.StatusTooManyRequests || got["code"] != "too_busy" ||
		got["error"] != "Too many requests at once. Try again in a moment." || got["params"] != nil {
		t.Errorf("got %d %s", rec.Code, rec.Body.String())
	}
}
