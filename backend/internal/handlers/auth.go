package handlers

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/accounts"
	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/generated"
)

// Register mounts the API at baseURL, behind the sign-in gate. The server
// must also install HTTPErrorHandler and middleware.Recover (main.go does,
// after the request log; the tests' newTestServer does too).
func Register(e *echo.Echo, h *Handler, baseURL string) {
	e.Use(bodyLimit(baseURL))
	e.Use(crossOriginProtection())
	e.Use(h.gate(baseURL))
	generated.RegisterHandlersWithBaseURL(e, h, baseURL)
	registerMCP(e, h, baseURL)
}

// crossOriginProtection refuses, with 403, a POST, PUT or DELETE that a
// browser sends from another site. It runs on every instance, open or not,
// before the gate. Requests with neither Sec-Fetch-Site nor Origin (curl,
// scripts, the seed command) go through.
func crossOriginProtection() echo.MiddlewareFunc {
	protection := http.NewCrossOriginProtection()
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(ctx echo.Context) error {
			if err := protection.Check(ctx.Request()); err != nil {
				return ctx.JSON(http.StatusForbidden, errorBody("Request refused: it comes from another site."))
			}
			return next(ctx)
		}
	}
}

// publicRoutes answer without a session (doc/accounts.md, API). GET
// /api/version stays public: Playwright, the seed command and test-prod use
// it to know the server is up.
var publicRoutes = map[string]bool{
	"GET /version":                true,
	"GET /session":                true,
	"POST /session":               true,
	"POST /session/second-factor": true,
	"DELETE /session":             true,
	"POST /set-password/lookup":   true,
	"POST /set-password":          true,
	"POST /invite/lookup":         true,
	"POST /invite":                true,
}

// gate answers 401 to every request under baseURL that has no valid session,
// once an account exists, except the public routes. The web UI's own files
// stay public: they hold no data.
func (h *Handler) gate(baseURL string) echo.MiddlewareFunc {
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(ctx echo.Context) error {
			path := ctx.Request().URL.Path
			if path != baseURL && !strings.HasPrefix(path, baseURL+"/") {
				return next(ctx)
			}
			exists, err := db.AccountsExist(h.DB)
			if err != nil {
				return h.gateFailed(ctx, baseURL, next, err)
			}
			if !exists {
				return next(ctx)
			}
			if c, err := ctx.Cookie(sessionCookieName); err == nil {
				use, ok, err := db.UseSession(h.DB, c.Value, h.now())
				if err != nil {
					return h.gateFailed(ctx, baseURL, next, err)
				}
				if ok {
					if use.Pending {
						// A pending session opens nothing but the code step
						// (doc/accounts.md, "Signing in with a second
						// factor"): it goes to the public-routes check
						// below, like a request with no session. Sign-out
						// still ends it.
						ctx.Set(pendingSessionKey, use)
					} else {
						ctx.Set(signedInKey, use)
						if use.Renewed {
							ctx.SetCookie(h.sessionCookie(ctx, c.Value, use.ExpiresAt, h.now()))
						}
						return next(ctx)
					}
				}
			}
			if publicRoutes[ctx.Request().Method+" "+strings.TrimPrefix(path, baseURL)] {
				return next(ctx)
			}
			return ctx.JSON(http.StatusUnauthorized, errorBody("sign in required"))
		}
	}
}

// adminOnly is the answer to an account that is not an admin on a route that
// is for admins (doc/accounts.md, Admins).
const adminOnly = "admin only"

// refuseNonAdmin answers 403 to a signed-in account that is not an admin, and
// reports that it did. On an open instance the request has no account and
// goes on, as before v2.0.0; the gate has already answered 401 to a request
// with no session once an account exists. The admin flag comes from the
// database on every request, so a change takes effect on the next one.
func refuseNonAdmin(ctx echo.Context) (refused bool, err error) {
	_, ok, err := checkAdmin(ctx, true)
	return !ok, err
}

// checkAdmin is the check behind requireAdmin and refuseNonAdmin: it returns
// the signed-in admin, or has answered 403 to an account that is not one.
// With no signed-in account (an open instance, or no session), openInstanceOK
// says whether the request goes on (ok, with an empty use) or is answered 401.
func checkAdmin(ctx echo.Context, openInstanceOK bool) (use db.SessionUse, ok bool, err error) {
	use, signedIn := ctx.Get(signedInKey).(db.SessionUse)
	if !signedIn {
		if openInstanceOK {
			return db.SessionUse{}, true, nil
		}
		return db.SessionUse{}, false, ctx.JSON(http.StatusUnauthorized, errorBody("sign in required"))
	}
	if !use.Account.Admin {
		return db.SessionUse{}, false, ctx.JSON(http.StatusForbidden, errorBody(adminOnly))
	}
	return use, true, nil
}

// gateFailed answers a database error in the gate. Sign-out is the exception:
// it must always clear the cookie and answer 204 (doc/accounts.md), so its
// error is logged and the request goes on, signed out.
func (h *Handler) gateFailed(ctx echo.Context, baseURL string, next echo.HandlerFunc, err error) error {
	req := ctx.Request()
	if req.Method == http.MethodDelete && req.URL.Path == baseURL+"/session" {
		log.Printf("%s %s: %v", req.Method, req.URL.EscapedPath(), err)
		return next(ctx)
	}
	return err
}

const (
	sessionCookieName = "om_session"
	signedInKey       = "signed-in"
	pendingSessionKey = "pending-session"
	wrongCredentials  = "Wrong username or password"
	linkInvalid       = "This link has expired or was already used. Ask the person who runs this OpenMaintenance for a new one."
)

// sessionCookie is the session cookie for a token whose session ends at
// expiresAt. Secure when the request came over HTTPS, directly or through a
// trusted proxy (doc/server.md, Trusted proxies).
func (h *Handler) sessionCookie(ctx echo.Context, token string, expiresAt, now time.Time) *http.Cookie {
	return &http.Cookie{
		Name:     sessionCookieName,
		Value:    token,
		Path:     "/",
		MaxAge:   int(expiresAt.Sub(now).Seconds()),
		HttpOnly: true,
		Secure:   h.TrustedProxies.IsHTTPS(ctx.Request()),
		SameSite: http.SameSiteStrictMode,
	}
}

// now is the clock, to the second: what sessions store.
func (h *Handler) now() time.Time {
	if h.Now != nil {
		return h.Now().Truncate(time.Second)
	}
	return time.Now().Truncate(time.Second)
}

// tooLong reports a password that no account can have: it is refused before
// it is hashed, so that a huge one costs nothing.
func tooLong(password string) bool {
	return utf8.RuneCountInString(password) > accounts.MaxPasswordLength
}

func errorBody(msg string) generated.ErrorResponse { return generated.ErrorResponse{Error: msg} }

// wrongCurrentPasswordCode is the code of a wrong current password in Change
// password (doc/accounts.md).
const wrongCurrentPasswordCode = "wrong_current_password"

// unsupportedLanguageCode is the code of an unsupported language in locale settings.
const unsupportedLanguageCode = "unsupported_language"

// unknownRegionCode is the code of an unknown region in locale settings.
const unknownRegionCode = "unknown_region"

// supportedLanguages are the languages the app speaks (BCP 47 tags).
var supportedLanguages = map[string]bool{"en": true, "fr": true, "es": true}

// knownRegions are the ISO 3166-1 alpha-2 country codes the app recognizes.
// This is a subset of all possible codes, focused on regions where the
// supported languages are spoken, plus common ones for formatting.
var knownRegions = map[string]bool{
	"US": true, "GB": true, "CA": true, "AU": true, "NZ": true, // English
	"FR": true, "BE": true, "CH": true, "LU": true, "MC": true, // French
	"ES": true, "MX": true, "AR": true, "CO": true, "PE": true, // Spanish
	"DE": true, "IT": true, "NL": true, "SE": true, "NO": true, // Common European
	"JP": true, "BR": true, "IN": true, "CN": true, "RU": true, // Other major
}

func (h *Handler) GetSession(ctx echo.Context) error {
	exists, err := db.AccountsExist(h.DB)
	if err != nil {
		return err
	}
	if !exists {
		return ctx.JSON(http.StatusOK, generated.SessionInfo{Open: true})
	}
	use, ok := ctx.Get(signedInKey).(db.SessionUse)
	if !ok {
		return ctx.JSON(http.StatusUnauthorized, errorBody("sign in required"))
	}
	info := generated.AccountInfo{
		Username:     use.Account.Username,
		Admin:        use.Account.Admin,
		SecondFactor: false,
		McpEnabled:   !h.MCPDisabled,
	}
	// Language and region are carried through as null when unset (empty string).
	if use.Account.Language != "" {
		info.Language = &use.Account.Language
	}
	if use.Account.Region != "" {
		info.Region = &use.Account.Region
	}
	// The account's second factor, and how many recovery codes it has left,
	// read on every session answer so Settings and the sign-in UI know.
	sf, on, err := db.GetSecondFactor(h.DB, use.Account.ID)
	if err != nil {
		return err
	}
	if on && sf.ConfirmedAt != nil {
		info.SecondFactor = true
		left, err := db.CountRecoveryCodes(h.DB, use.Account.ID)
		if err != nil {
			return err
		}
		info.RecoveryCodesLeft = &left
	}
	return ctx.JSON(http.StatusOK, generated.SessionInfo{Account: &info})
}
func (h *Handler) CreateSession(ctx echo.Context) error {
	if refused, err := h.refusePlainHTTP(ctx); refused {
		return err
	}
	var in generated.SignInRequest
	if err := ctx.Bind(&in); err != nil {
		return ctx.JSON(http.StatusBadRequest, errorBody("invalid request body"))
	}
	g := h.guessOf(ctx.Request(), in.Username)
	reservation, waiting, err := h.reserveOn(ctx, h.guessLimiter(), g.keys()...)
	if waiting {
		return err
	}
	acc, hash, found, err := db.FindAccountForSignIn(h.DB, in.Username)
	if err != nil {
		return err
	}
	if !found {
		hash = "" // the dummy hash below: an unknown username costs the same time
	}
	// An over-long password is refused before the slow hash: it cannot be one.
	verified, verr := false, error(nil)
	if !tooLong(in.Password) {
		verified, verr = accounts.VerifyPasswordOrDummy(in.Password, hash)
	}
	if errors.Is(verr, accounts.ErrBusy) {
		h.guessSucceeded(reservation) // nothing was checked: nothing counts
		return tooBusy(ctx)
	}
	if !verified || !found {
		h.guessFailed(g)
		return ctx.JSON(http.StatusUnauthorized, errorBody(wrongCredentials))
	}
	h.guessSucceeded(reservation)
	if accounts.NeedsRehash(hash) {
		if newHash, err := accounts.HashPassword(in.Password); err == nil {
			if err := db.SetPasswordHash(h.DB, acc.ID, newHash); err != nil {
				return err
			}
		}
	}
	now := h.now()
	// A confirmed second factor turns the sign-in into two steps: the
	// password is right, a pending session waits for the code (doc/accounts.md,
	// "Signing in with a second factor").
	sf, on, err := db.GetSecondFactor(h.DB, acc.ID)
	if err != nil {
		return err
	}
	if on && sf.ConfirmedAt != nil {
		pendingToken, expiresAt, err := db.CreatePendingSession(h.DB, acc.ID, now)
		if err != nil {
			return err
		}
		ctx.SetCookie(h.sessionCookie(ctx, pendingToken, expiresAt, now))
		return ctx.JSON(http.StatusOK, generated.SecondFactorRequired{SecondFactor: true})
	}
	token, expiresAt, err := db.CreateSession(h.DB, acc.ID, now)
	if err != nil {
		return err
	}
	ctx.SetCookie(h.sessionCookie(ctx, token, expiresAt, now))
	return ctx.NoContent(http.StatusNoContent)
}
func (h *Handler) DeleteSession(ctx echo.Context) error {
	// Signing out ends an ordinary session, and a pending one too: the
	// person may sign out instead of typing the code (doc/accounts.md).
	if use, ok := ctx.Get(signedInKey).(db.SessionUse); ok {
		if err := db.DeleteSession(h.DB, use.ID); err != nil {
			// The cookie is cleared all the same: the session expires on its own.
			req := ctx.Request()
			log.Printf("%s %s: %v", req.Method, req.URL.EscapedPath(), err)
		}
	} else if pending, ok := ctx.Get(pendingSessionKey).(db.SessionUse); ok {
		if err := db.DeleteSession(h.DB, pending.ID); err != nil {
			req := ctx.Request()
			log.Printf("%s %s: %v", req.Method, req.URL.EscapedPath(), err)
		}
	}
	cleared := h.sessionCookie(ctx, "", h.now(), h.now())
	cleared.MaxAge = -1
	ctx.SetCookie(cleared)
	return ctx.NoContent(http.StatusNoContent)
}
func (h *Handler) ChangePassword(ctx echo.Context) error {
	if refused, err := h.refusePlainHTTP(ctx); refused {
		return err
	}
	use, ok := ctx.Get(signedInKey).(db.SessionUse)
	if !ok {
		return ctx.JSON(http.StatusUnauthorized, errorBody("sign in required"))
	}
	var in generated.ChangePasswordRequest
	if err := ctx.Bind(&in); err != nil {
		return ctx.JSON(http.StatusBadRequest, errorBody("invalid request body"))
	}
	g := h.guessOf(ctx.Request(), use.Account.Username)
	reservation, waiting, err := h.reserveOn(ctx, h.guessLimiter(), g.keys()...)
	if waiting {
		return err
	}
	hash, err := db.PasswordHash(h.DB, use.Account.ID)
	if err != nil {
		return err
	}
	verified, verr := false, error(nil)
	if !tooLong(in.CurrentPassword) {
		verified, verr = accounts.VerifyPasswordOrDummy(in.CurrentPassword, hash)
	}
	if errors.Is(verr, accounts.ErrBusy) {
		h.guessSucceeded(reservation) // nothing was checked: nothing counts
		return tooBusy(ctx)
	}
	if !verified {
		h.guessFailed(g)
		code := wrongCurrentPasswordCode
		return ctx.JSON(http.StatusBadRequest, generated.ErrorResponse{Error: "The current password is wrong.", Code: &code})
	}
	h.guessSucceeded(reservation) // the current password was right
	if err := accounts.ValidatePassword(use.Account.Username, in.NewPassword); err != nil {
		return ctx.JSON(http.StatusBadRequest, errorBody(err.Error()))
	}
	newHash, err := accounts.HashPassword(in.NewPassword)
	if errors.Is(err, accounts.ErrBusy) {
		return tooBusy(ctx)
	}
	if err != nil {
		return err
	}
	if err := db.ChangePassword(h.DB, use.Account.ID, use.ID, newHash); err != nil {
		return err
	}
	return ctx.NoContent(http.StatusNoContent)
}

// SetAccountLocaleRequestWithPresence wraps the generated request with presence tracking
type SetAccountLocaleRequestWithPresence struct {
	Language    *string `json:"language"`
	Region      *string `json:"region"`
	LanguageSet bool    `json:"-"` // true if language key was present (omitted vs explicit null)
	RegionSet   bool    `json:"-"` // true if region key was present
}

// UnmarshalJSON implements custom unmarshaling to track field presence
func (r *SetAccountLocaleRequestWithPresence) UnmarshalJSON(data []byte) error {
	// Use a map to detect which keys are present
	var raw map[string]json.RawMessage
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	// Track presence
	_, r.LanguageSet = raw["language"]
	_, r.RegionSet = raw["region"]
	// Unmarshal into a temp struct to get the values
	var temp struct {
		Language *string `json:"language"`
		Region   *string `json:"region"`
	}
	if err := json.Unmarshal(data, &temp); err != nil {
		return err
	}
	r.Language = temp.Language
	r.Region = temp.Region
	return nil
}

func (h *Handler) SetAccountLocale(ctx echo.Context) error {
	// Requires a valid session; access tokens cannot reach this route
	use, ok := ctx.Get(signedInKey).(db.SessionUse)
	if !ok {
		return ctx.JSON(http.StatusUnauthorized, errorBody("sign in required"))
	}
	var in SetAccountLocaleRequestWithPresence
	if err := ctx.Bind(&in); err != nil {
		return ctx.JSON(http.StatusBadRequest, errorBody("invalid request body"))
	}
	// Validate language if present
	if in.LanguageSet {
		if in.Language != nil && !supportedLanguages[*in.Language] {
			code := unsupportedLanguageCode
			return ctx.JSON(http.StatusBadRequest, generated.ErrorResponse{
				Error: "Unsupported language. Choose from en, fr, es or null to clear.",
				Code:  &code,
			})
		}
	}
	// Validate region if present
	if in.RegionSet {
		if in.Region != nil && !knownRegions[*in.Region] {
			code := unknownRegionCode
			return ctx.JSON(http.StatusBadRequest, generated.ErrorResponse{
				Error: "Unknown region. Provide a valid ISO 3166-1 alpha-2 code or null to clear.",
				Code:  &code,
			})
		}
	}
	// Pass presence info to DB: nil pointer = clear, non-nil = set value, presence bool = whether to update
	// For omitted fields (not present), pass nil for both value and presence indicator
	var languageVal *string
	var regionVal *string
	languageSet := in.LanguageSet
	regionSet := in.RegionSet
	if in.LanguageSet {
		languageVal = in.Language
	}
	if in.RegionSet {
		regionVal = in.Region
	}
	// Update atomically with presence awareness
	if _, err := db.SetAccountLocaleWithPresence(h.DB, use.Account.ID, languageVal, languageSet, regionVal, regionSet); err != nil {
		return err
	}
	return ctx.NoContent(http.StatusNoContent)
}
func (h *Handler) LookupSetPasswordLink(ctx echo.Context) error {
	var in generated.SetPasswordLookupRequest
	if err := ctx.Bind(&in); err != nil {
		return ctx.JSON(http.StatusBadRequest, errorBody("invalid request body"))
	}
	reservation, waiting, err := h.reserveLinkAttempt(ctx)
	if waiting {
		return err
	}
	link, ok, err := db.FindPasswordLink(h.DB, in.Token, h.now())
	if err != nil {
		h.linkValid(reservation) // nothing was checked: nothing counts
		return err
	}
	if !ok {
		return ctx.JSON(http.StatusNotFound, errorBody(linkInvalid))
	}
	h.linkValid(reservation)
	return ctx.JSON(http.StatusOK, generated.SetPasswordLookupResponse{Username: link.Account.Username})
}
func (h *Handler) SetPassword(ctx echo.Context) error {
	if refused, err := h.refusePlainHTTP(ctx); refused {
		return err
	}
	var in generated.SetPasswordRequest
	if err := ctx.Bind(&in); err != nil {
		return ctx.JSON(http.StatusBadRequest, errorBody("invalid request body"))
	}
	reservation, waiting, err := h.reserveLinkAttempt(ctx)
	if waiting {
		return err
	}
	now := h.now()
	link, ok, err := db.FindPasswordLink(h.DB, in.Token, now)
	if err != nil {
		h.linkValid(reservation) // nothing was checked: nothing counts
		return err
	}
	if !ok {
		return ctx.JSON(http.StatusNotFound, errorBody(linkInvalid))
	}
	h.linkValid(reservation)
	if err := accounts.ValidatePassword(link.Account.Username, in.Password); err != nil {
		return ctx.JSON(http.StatusBadRequest, errorBody(err.Error()))
	}
	hash, err := accounts.HashPassword(in.Password)
	if errors.Is(err, accounts.ErrBusy) {
		return tooBusy(ctx)
	}
	if err != nil {
		return err
	}
	token, expiresAt, secondFactor, err := db.UsePasswordLink(h.DB, link, hash, now)
	if errors.Is(err, db.ErrLinkInvalid) {
		// Used up since it was looked up: the token was not valid after all.
		h.linkFailed(ctx, now)
		return ctx.JSON(http.StatusNotFound, errorBody(linkInvalid))
	}
	if err != nil {
		return err
	}
	if secondFactor {
		// The password is saved, but the account asks a code: no session, so
		// an intercepted link still needs the phone (doc/accounts.md,
		// "Set-password links and resets").
		return ctx.JSON(http.StatusOK, generated.SecondFactorRequired{SecondFactor: true})
	}
	ctx.SetCookie(h.sessionCookie(ctx, token, expiresAt, now))
	return ctx.NoContent(http.StatusNoContent)
}
