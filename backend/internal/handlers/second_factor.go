package handlers

import (
	"encoding/base64"
	"errors"
	"net/http"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/accounts"
	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/generated"
	"rsc.io/qr"
)

// The second factor's routes (doc/accounts.md, "Second factor"): turn it
// on, make recovery codes; the sign-in code step and turning it off are the
// other slices. An open instance answers 401 to all of them, as to Change
// password: there is no account to protect.

const (
	// wrongCodeMessage is the answer of a wrong code, used or expired: the
	// same message, so nothing tells them apart (doc/accounts.md).
	wrongCodeMessage = "Wrong code."
	// noSetupOpen says the setup is gone: none, or past 15 minutes.
	noSetupOpen = "No setup is open. Start again."
	// secondFactorOnMessage answers a turn-on while it is already on.
	secondFactorOnMessage = "The second factor is already on."
	// secondFactorOffMessage answers the routes that need it on.
	secondFactorOffMessage = "The second factor is off."
)

// wrongCodeCode is the code of a wrong code in the answers of the code step
// and of turning off (doc/accounts.md, API).
const wrongCodeCode = generated.ErrorCodeWrongCode

// secondFactorIssuer is the instance's name in an authenticator app:
// OpenMaintenance, or OpenMaintenance (<the first host name>) when one is
// set, so two instances look different (doc/accounts.md, "The codes").
func (h *Handler) secondFactorIssuer() string {
	if len(h.Hostnames) > 0 {
		return "OpenMaintenance (" + h.Hostnames[0] + ")"
	}
	return "OpenMaintenance"
}

// signedIn is the session use of a route that needs one. On an open instance
// (or without a session) it has answered 401, as Change password does.
func (h *Handler) signedIn(ctx echo.Context) (use db.SessionUse, ok bool, err error) {
	use, signedIn := ctx.Get(signedInKey).(db.SessionUse)
	if !signedIn {
		return db.SessionUse{}, false, ctx.JSON(http.StatusUnauthorized, errorBody("sign in required"))
	}
	return use, true, nil
}

// checkCurrentPassword answers a route that asks the signed-in account for
// its current password: verified like Change password, counted the same way
// (doc/accounts.md, "Guessing protection for codes"). It reports whether it
// answered.
func (h *Handler) checkCurrentPassword(ctx echo.Context, use db.SessionUse, typed string) (bool, error) {
	g := h.guessOf(ctx.Request(), use.Account.Username)
	reservation, waiting, err := h.reserveOn(ctx, h.guessLimiter(), g.keys()...)
	if waiting {
		return true, err
	}
	hash, err := db.PasswordHash(h.DB, use.Account.ID)
	if err != nil {
		return true, err
	}
	verified, verr := false, error(nil)
	if !tooLong(typed) {
		verified, verr = accounts.VerifyPasswordOrDummy(typed, hash)
	}
	if errors.Is(verr, accounts.ErrBusy) {
		h.guessSucceeded(reservation) // nothing was checked: nothing counts
		return true, tooBusy(ctx)
	}
	if !verified {
		h.guessFailed(g)
		code := wrongCurrentPasswordCode
		return true, ctx.JSON(http.StatusBadRequest, generated.ErrorResponse{
			Error: "The current password is wrong.", Code: &code,
		})
	}
	h.guessSucceeded(reservation) // the current password was right
	return false, nil
}

// useCode checks a code from the app or a recovery code, and uses it up in the
// same step: it is accepted only when this request is the one that used it.
func (h *Handler) useCode(sf db.SecondFactor, code string, now time.Time) (accepted bool, err error) {
	if !accounts.IsAppCode(code) {
		return db.ConsumeRecoveryCode(h.DB, sf.AccountID, accounts.HashRecoveryCode(code))
	}
	right, step := accounts.VerifyTOTP(sf.Secret, code, sf.LastStep, now)
	if !right {
		return false, nil
	}
	err = db.RecordAcceptedStep(h.DB, sf.AccountID, step)
	if errors.Is(err, db.ErrCodeUsed) {
		return false, nil
	}
	return err == nil, err
}

// SetupSecondFactor starts turning the second factor on: the current
// password first, then a fresh secret to scan. Starting again replaces a
// previous setup.
func (h *Handler) SetupSecondFactor(ctx echo.Context) error {
	if refused, err := h.refusePlainHTTP(ctx); refused {
		return err
	}
	use, ok, err := h.signedIn(ctx)
	if !ok {
		return err
	}
	var in generated.SecondFactorSetupRequest
	if err := ctx.Bind(&in); err != nil {
		return ctx.JSON(http.StatusBadRequest, errorBody("invalid request body"))
	}
	if answered, err := h.checkCurrentPassword(ctx, use, in.CurrentPassword); answered {
		return err
	}
	sf, on, err := db.GetSecondFactor(h.DB, use.Account.ID)
	if err != nil {
		return err
	}
	if on && sf.ConfirmedAt != nil {
		return ctx.JSON(http.StatusConflict, errorBody(secondFactorOnMessage))
	}

	secret, err := accounts.NewTOTPSecret()
	if err != nil {
		return err
	}
	now := h.now()
	err = db.StartSecondFactorSetup(h.DB, use.Account.ID, secret, now)
	if errors.Is(err, db.ErrSecondFactorOn) {
		// Another request turned it on since the check above.
		return ctx.JSON(http.StatusConflict, errorBody(secondFactorOnMessage))
	}
	if err != nil {
		return err
	}
	uri := accounts.OtpAuthURI(h.secondFactorIssuer(), use.Account.Username, secret)
	png, err := qr.Encode(uri, qr.M)
	if err != nil {
		return err
	}
	image := png.PNG()
	key := accounts.TOTPSetupKey(secret)
	return ctx.JSON(http.StatusOK, generated.SecondFactorSetupResponse{
		Key:   key,
		Uri:   uri,
		QrPng: base64.StdEncoding.EncodeToString(image),
	})
}

// ConfirmSecondFactor turns the setup on with the account's first code: the
// code's step is recorded, ten recovery codes are made, and the account's
// other sessions end.
func (h *Handler) ConfirmSecondFactor(ctx echo.Context) error {
	if refused, err := h.refusePlainHTTP(ctx); refused {
		return err
	}
	use, ok, err := h.signedIn(ctx)
	if !ok {
		return err
	}
	var in generated.SecondFactorConfirmRequest
	if err := ctx.Bind(&in); err != nil {
		return ctx.JSON(http.StatusBadRequest, errorBody("invalid request body"))
	}
	sf, exists, err := db.GetSecondFactor(h.DB, use.Account.ID)
	if err != nil {
		return err
	}
	// Only a setup this old can be confirmed (doc/accounts.md, "Turning it
	// on": a setup lasts 15 minutes).
	if !exists || sf.ConfirmedAt != nil ||
		h.now().Sub(sf.CreatedAt) > db.SecondFactorSetupValidity {
		return ctx.JSON(http.StatusNotFound, errorBody(noSetupOpen))
	}

	g := h.guessOf(ctx.Request(), use.Account.Username)
	reservation, waiting, err := h.reserveOn(ctx, h.guessLimiter(), g.keys()...)
	if waiting {
		return err
	}
	okCode, step := accounts.VerifyTOTP(sf.Secret, in.Code, -1, h.now())
	if !okCode {
		h.guessFailedAt(g, "code")
		code := wrongCodeCode
		return ctx.JSON(http.StatusBadRequest, generated.ErrorResponse{
			Error: wrongCodeMessage, Code: &code,
		})
	}
	h.guessSucceeded(reservation) // the code was right

	codes, err := accounts.NewRecoveryCodes(10)
	if err != nil {
		return err
	}
	hashes := make([]string, len(codes))
	for i, code := range codes {
		hashes[i] = accounts.HashRecoveryCode(code)
	}
	err = db.ConfirmSecondFactor(h.DB, use.Account.ID, use.ID, step, h.now(), hashes)
	if errors.Is(err, db.ErrNoSetupOpen) {
		// Another request confirmed the setup since the check above, and its
		// recovery codes are the ones that work.
		return ctx.JSON(http.StatusNotFound, errorBody(noSetupOpen))
	}
	if err != nil {
		return err
	}
	return ctx.JSON(http.StatusOK, generated.RecoveryCodesResponse{RecoveryCodes: codes})
}

// RegenerateSecondFactorRecoveryCodes makes ten new recovery codes, with the
// current password; the old ones stop working.
func (h *Handler) RegenerateSecondFactorRecoveryCodes(ctx echo.Context) error {
	if refused, err := h.refusePlainHTTP(ctx); refused {
		return err
	}
	use, ok, err := h.signedIn(ctx)
	if !ok {
		return err
	}
	var in generated.SecondFactorSetupRequest
	if err := ctx.Bind(&in); err != nil {
		return ctx.JSON(http.StatusBadRequest, errorBody("invalid request body"))
	}
	if answered, err := h.checkCurrentPassword(ctx, use, in.CurrentPassword); answered {
		return err
	}
	sf, exists, err := db.GetSecondFactor(h.DB, use.Account.ID)
	if err != nil {
		return err
	}
	if !exists || sf.ConfirmedAt == nil {
		return ctx.JSON(http.StatusNotFound, errorBody(secondFactorOffMessage))
	}

	codes, err := accounts.NewRecoveryCodes(10)
	if err != nil {
		return err
	}
	hashes := make([]string, len(codes))
	for i, code := range codes {
		hashes[i] = accounts.HashRecoveryCode(code)
	}
	if err := db.StoreRecoveryCodes(h.DB, use.Account.ID, hashes); err != nil {
		return err
	}
	return ctx.JSON(http.StatusOK, generated.RecoveryCodesResponse{RecoveryCodes: codes})
}

// DisableSecondFactor turns it off: the current password and a code — from
// the app or a recovery code, the last use of one. The secret and the
// recovery codes go; no session ends (doc/accounts.md, "Turning it off").
func (h *Handler) DisableSecondFactor(ctx echo.Context) error {
	if refused, err := h.refusePlainHTTP(ctx); refused {
		return err
	}
	use, ok, err := h.signedIn(ctx)
	if !ok {
		return err
	}
	var in generated.SecondFactorDisableRequest
	if err := ctx.Bind(&in); err != nil {
		return ctx.JSON(http.StatusBadRequest, errorBody("invalid request body"))
	}
	if answered, err := h.checkCurrentPassword(ctx, use, in.CurrentPassword); answered {
		return err
	}
	sf, exists, err := db.GetSecondFactor(h.DB, use.Account.ID)
	if err != nil {
		return err
	}
	if !exists || sf.ConfirmedAt == nil {
		return ctx.JSON(http.StatusNotFound, errorBody(secondFactorOffMessage))
	}

	// The code is checked as the sign-in code step does, with the same
	// counters.
	g := h.guessOf(ctx.Request(), use.Account.Username)
	reservation, waiting, err := h.reserveOn(ctx, h.guessLimiter(), g.keys()...)
	if waiting {
		return err
	}
	accepted, err := h.useCode(sf, in.Code, h.now())
	if err != nil {
		return err
	}
	if !accepted {
		h.guessFailedAt(g, "code")
		code := wrongCodeCode
		return ctx.JSON(http.StatusBadRequest, generated.ErrorResponse{
			Error: wrongCodeMessage, Code: &code,
		})
	}
	h.guessSucceeded(reservation) // the code was right

	if err := db.RemoveSecondFactor(h.DB, use.Account.ID); err != nil {
		return err
	}
	return ctx.NoContent(http.StatusNoContent)
}

// SecondFactorCode is the sign-in code step (doc/accounts.md, "Signing in
// with a second factor"): the pending session the password step opened, the
// code from the app or a recovery code, and an ordinary session on success.
func (h *Handler) SecondFactorCode(ctx echo.Context) error {
	if refused, err := h.refusePlainHTTP(ctx); refused {
		return err
	}
	use, ok := ctx.Get(pendingSessionKey).(db.SessionUse)
	if !ok {
		return ctx.JSON(http.StatusUnauthorized, errorBody("sign in required"))
	}
	var in generated.SecondFactorCodeRequest
	if err := ctx.Bind(&in); err != nil {
		return ctx.JSON(http.StatusBadRequest, errorBody("invalid request body"))
	}
	sf, on, err := db.GetSecondFactor(h.DB, use.Account.ID)
	if err != nil {
		return err
	}
	if !on || sf.ConfirmedAt == nil {
		// The factor was removed since the password step: nothing to check.
		return ctx.JSON(http.StatusUnauthorized, errorBody("sign in required"))
	}

	g := h.guessOf(ctx.Request(), use.Account.Username)
	reservation, waiting, err := h.reserveOn(ctx, h.guessLimiter(), g.keys()...)
	if waiting {
		return err
	}
	now := h.now()
	accepted, err := h.useCode(sf, in.Code, now)
	if err != nil {
		return err
	}
	if !accepted {
		// The same answer for a wrong, used or unknown code, and the pending
		// session counts it; the counters see it as a failed sign-in.
		h.guessFailedAt(g, "code")
		if _, err := db.FailPendingCode(h.DB, use.ID); err != nil {
			return err
		}
		code := wrongCodeCode
		return ctx.JSON(http.StatusBadRequest, generated.ErrorResponse{
			Error: wrongCodeMessage, Code: &code,
		})
	}
	h.guessSucceeded(reservation) // the code was right

	token, expiresAt, err := db.FinishPendingSession(h.DB, use.ID, use.Account.ID, now)
	if err != nil {
		return err
	}
	ctx.SetCookie(h.sessionCookie(ctx, token, expiresAt, now))
	return ctx.NoContent(http.StatusNoContent)
}
