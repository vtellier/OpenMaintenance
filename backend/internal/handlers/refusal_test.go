package handlers

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/db"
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

func TestRacedRefusals_CarryTheirCode(t *testing.T) {
	for _, c := range []struct {
		answer        func(echo.Context) error
		code, message string
	}{
		{func(ctx echo.Context) error { return answerAccountError(ctx, db.ErrLastAdmin) },
			"last_admin", "The instance needs at least one admin."},
		{func(ctx echo.Context) error { return refuse(ctx, http.StatusConflict, db.ErrPasswordChanged) },
			"password_changed", "Your password changed meanwhile: try again."},
	} {
		rec := httptest.NewRecorder()
		if err := c.answer(echo.New().NewContext(httptest.NewRequest(http.MethodPost, "/", nil), rec)); err != nil {
			t.Fatal(err)
		}
		var got map[string]any
		if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
			t.Fatal(err)
		}
		if rec.Code != http.StatusConflict || got["code"] != c.code || got["error"] != c.message || got["params"] != nil {
			t.Errorf("got %d %s, want 409 code %q", rec.Code, rec.Body.String(), c.code)
		}
	}
}

func TestSpaceDeletedMeanwhile_CarriesItsCode(t *testing.T) {
	rec := httptest.NewRecorder()
	if err := answerStaleReference(echo.New().NewContext(httptest.NewRequest(http.MethodPost, "/", nil), rec), db.ErrSpaceNotFound); err != nil {
		t.Fatal(err)
	}
	var got map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if rec.Code != http.StatusNotFound || got["code"] != "space_not_found" || got["error"] != "Space not found" {
		t.Errorf("got %d %s", rec.Code, rec.Body.String())
	}
}
