package handlers

import (
	"errors"
	"fmt"
	"unicode/utf8"

	"github.com/labstack/echo/v4"
	"github.com/vtellier/OpenMaintenance/internal/attachments"
	"github.com/vtellier/OpenMaintenance/internal/generated"
	"github.com/vtellier/OpenMaintenance/internal/models"
)

// attachments returns the store for the handler's database and files/ tree.
func (h *Handler) attachments() *attachments.Store {
	return attachments.New(h.DB, h.BaseDir)
}

// fileInfo builds the API File object for an attachment served under
// urlPrefix (the owner's files URL, ending in a slash).
func fileInfo(urlPrefix string, a attachments.Attachment) generated.FileInfo {
	return generated.FileInfo{
		Name:         a.Name,
		OriginalName: a.OriginalName,
		Size:         a.Size,
		MimeType:     a.MimeType,
		UploadedAt:   a.UploadedAt,
		Url:          urlPrefix + a.Name,
		Missing:      a.Missing,
		UploadKey:    a.UploadKey,
	}
}

// modelFile builds the models.File of an attachment served under urlPrefix,
// for the answers built on models rather than on the generated types.
func modelFile(urlPrefix string, a attachments.Attachment) models.File {
	return models.File{
		Name:         a.Name,
		OriginalName: a.OriginalName,
		Size:         a.Size,
		MimeType:     a.MimeType,
		UploadedAt:   a.UploadedAt,
		Url:          urlPrefix + a.Name,
		Missing:      a.Missing,
		UploadKey:    a.UploadKey,
	}
}

// attachmentError answers an error from the attachments store: a refusal with
// its reason (413 too large, 415 type not allowed or photo not readable),
// 404 for an unknown attachment, and the error itself (a 500) otherwise.
func attachmentError(ctx echo.Context, err error) error {
	status := 0
	switch {
	case errors.Is(err, attachments.ErrTooLarge):
		status = 413
	case errors.Is(err, attachments.ErrNotAllowed):
		status = 415
	case errors.Is(err, attachments.ErrUnreadable):
		status = 415
	case errors.Is(err, attachments.ErrNotFound):
		status = 404
	default:
		return err
	}
	return ctx.JSON(status, map[string]string{"error": err.Error()})
}

// serveDocument streams the document of o named name, inline when the request
// asks for it (view is "1") and its sniffed type may be shown in the browser
// (doc/file-storage.md, "Opening a document in the browser"): a PDF or one of
// the four photo types. Anything else stays a download, whatever the
// parameter.
func (h *Handler) serveDocument(ctx echo.Context, o attachments.Owner, name string, view *string) error {
	d, err := h.attachments().Open(o, name)
	if err != nil {
		return attachmentError(ctx, err)
	}
	if view != nil && *view == "1" && attachments.InlineOnView(d.MimeType) {
		d.Disposition = "inline"
	}
	return h.serveDownload(ctx, d)
}

// servePhoto streams the photo of o named name at the size the request asks
// for (doc/file-storage.md, "Small copies of photos"): the small copy when
// one can be made, the original otherwise.
func (h *Handler) servePhoto(ctx echo.Context, o attachments.Owner, name, size string) error {
	d, err := h.attachments().OpenSized(o, name, attachments.ParseSize(size))
	if err != nil {
		return attachmentError(ctx, err)
	}
	return h.serveDownload(ctx, d)
}

// inlinePDFContentSecurityPolicy is the Content-Security-Policy of an inline
// PDF response, instead of the app's (doc/server.md, "Security headers"): the
// app's object-src 'none' forbids the browsers' PDF viewers, which showed a
// blank page in Chrome. This policy lets the viewer load the document
// (object-src 'self') and nothing else — default-src 'none' allows no script,
// and frame-ancestors 'none' keeps the answer from being framed. Verified in
// Chrome, not in Safari. Downloads, images and every other response keep the
// app's policy.
const inlinePDFContentSecurityPolicy = "default-src 'none'; object-src 'self'; frame-ancestors 'none'"

// serveDownload answers d: its type, disposition and cache rule, then its
// bytes. An inline PDF carries its own Content-Security-Policy instead of the
// app's (doc/server.md, "Security headers"); the security-headers middleware
// set the app's first, and this overrides it before the body is written.
func (h *Handler) serveDownload(ctx echo.Context, d attachments.Download) error {
	ctx.Response().Header().Set("Content-Type", d.MimeType)
	ctx.Response().Header().Set("Content-Disposition", d.Disposition)
	if d.Disposition == "inline" && attachments.IsPDF(d.MimeType) {
		ctx.Response().Header().Set("Content-Security-Policy", inlinePDFContentSecurityPolicy)
	}
	if d.CacheControl != "" {
		ctx.Response().Header().Set("Cache-Control", d.CacheControl)
	}
	return ctx.File(d.Path)
}

// sizeParam reads a size query parameter, whatever operation's named type it
// is, and answers "" when the request named none.
func sizeParam[S ~string](p *S) string {
	if p == nil {
		return ""
	}
	return string(*p)
}

// listAttachments answers the attachments of o, served under urlPrefix.
func (h *Handler) listAttachments(ctx echo.Context, o attachments.Owner, urlPrefix string) error {
	list, err := h.attachments().List(o)
	if err != nil {
		return err
	}
	files := make([]generated.FileInfo, 0, len(list))
	for _, a := range list {
		files = append(files, fileInfo(urlPrefix, a))
	}
	return ctx.JSON(200, files)
}

// maxUploadKeyLength is the most characters of an upload_key (#363), which is
// stored and answered back: the browser's is 32.
const maxUploadKeyLength = 64

// uploadAttachment stores the "file" part of the request as a new attachment
// of o, of kind k, and answers it with a 201. The optional "upload_key" form
// field (#363) is stored with the photo for a kind that has the column.
func (h *Handler) uploadAttachment(ctx echo.Context, o attachments.Owner, k *attachments.Kind, urlPrefix string) error {
	fileHeader, err := ctx.FormFile("file")
	if err != nil {
		return uploadReadError(ctx, k, err)
	}
	src, err := fileHeader.Open()
	if err != nil {
		return err
	}
	defer src.Close()

	var uploadKey *string
	if key := ctx.FormValue("upload_key"); key != "" {
		if utf8.RuneCountInString(key) > maxUploadKeyLength {
			return ctx.JSON(400, errorBody(fmt.Sprintf("upload_key exceeds %d characters", maxUploadKeyLength)))
		}
		uploadKey = &key
	}

	a, err := h.attachments().Add(o, fileHeader.Filename, fileHeader.Size, src, uploadKey)
	if err != nil {
		return attachmentError(ctx, err)
	}
	return ctx.JSON(201, fileInfo(urlPrefix, a))
}

// deleteAttachment deletes the attachment of o named name and answers 204.
func (h *Handler) deleteAttachment(ctx echo.Context, o attachments.Owner, name string) error {
	if err := h.attachments().Delete(o, name); err != nil {
		return attachmentError(ctx, err)
	}
	return ctx.NoContent(204)
}
