package apierror

import "github.com/vtellier/OpenMaintenance/internal/generated"

type Params map[string]any

type Error struct {
	Code    generated.ErrorCode
	Params  Params
	message string
}

func New(code generated.ErrorCode, message string, params Params) *Error {
	return &Error{Code: code, Params: params, message: message}
}

func (e *Error) Error() string { return e.message }
