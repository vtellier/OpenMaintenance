package tests

import (
	"net/http"
	"strings"
	"testing"
)

// Issue #317, slice 4: ?view=1 on a document (doc/file-storage.md, "Opening a
// document in the browser") — served inline for a PDF and the four photo
// types only; everything else stays a download, whatever the parameter.

// TestDocumentView_PDFOpensInlineOnView: a PDF opens in the browser when the
// request asks for it, and downloads as before when it does not.
func TestDocumentView_PDFOpensInlineOnView(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)
	doc := decodeFile(t, uploadDoc(t, e, id, "manual.pdf", []byte("%PDF-1.4 fake manual")))

	rec := request(e, http.MethodGet, doc.Url)
	if rec.Code != http.StatusOK {
		t.Fatalf("serve: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	if cd := rec.Header().Get("Content-Disposition"); !strings.HasPrefix(cd, "attachment") {
		t.Errorf("without view: Content-Disposition = %q, want a download", cd)
	}

	rec = request(e, http.MethodGet, doc.Url+"?view=1")
	if rec.Code != http.StatusOK {
		t.Fatalf("serve ?view=1: expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	if cd := rec.Header().Get("Content-Disposition"); cd != "inline" {
		t.Errorf("?view=1: Content-Disposition = %q, want inline", cd)
	}
	if ct := rec.Header().Get("Content-Type"); ct != "application/pdf" {
		t.Errorf("?view=1: Content-Type = %q, want application/pdf", ct)
	}
}

// The four photo types open inline on ?view=1 too: an image a member attached
// as a document is shown in the browser rather than downloaded.
func TestDocumentView_PhotoTypesOpenInlineOnView(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)
	types := []struct {
		name    string
		content []byte
		mime    string
	}{
		{"photo.jpg", []byte("\xFF\xD8\xFF\xE0 rest of jpeg"), "image/jpeg"},
		{"photo.png", pngBytes, "image/png"},
		{"photo.gif", []byte("GIF89a rest of gif"), "image/gif"},
		{"photo.webp", []byte("RIFF\x24\x00\x00\x00WEBPVP8 rest"), "image/webp"},
	}
	for _, ty := range types {
		doc := decodeFile(t, uploadDoc(t, e, id, ty.name, ty.content))

		rec := request(e, http.MethodGet, doc.Url+"?view=1")
		if rec.Code != http.StatusOK {
			t.Fatalf("%s ?view=1: expected 200, got %d (%s)", ty.name, rec.Code, rec.Body.String())
		}
		if cd := rec.Header().Get("Content-Disposition"); cd != "inline" {
			t.Errorf("%s ?view=1: Content-Disposition = %q, want inline", ty.name, cd)
		}
		if ct := rec.Header().Get("Content-Type"); ct != ty.mime {
			t.Errorf("%s ?view=1: Content-Type = %q, want %s", ty.name, ct, ty.mime)
		}

		rec = request(e, http.MethodGet, doc.Url)
		if cd := rec.Header().Get("Content-Disposition"); !strings.HasPrefix(cd, "attachment") {
			t.Errorf("%s without view: Content-Disposition = %q, want a download", ty.name, cd)
		}
	}
}

// An HTML or SVG file is never served inline, whatever the parameter: shown
// from the app's own address, it could act as the signed-in user. Any other
// type stays a download too.
func TestDocumentView_HTMLAndSVGStayDownloads(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)
	docs := []struct {
		name    string
		content []byte
	}{
		{"page.html", []byte("<!DOCTYPE html><html><body><script>alert(1)</script></body></html>")},
		{"icon.svg", []byte(`<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`)},
		{"notes.txt", []byte("plain text")},
	}
	for _, d := range docs {
		doc := decodeFile(t, uploadDoc(t, e, id, d.name, d.content))
		for _, q := range []string{"?view=1", "?view=0", "?view=true", ""} {
			rec := request(e, http.MethodGet, doc.Url+q)
			if rec.Code != http.StatusOK {
				t.Fatalf("%s%s: expected 200, got %d (%s)", d.name, q, rec.Code, rec.Body.String())
			}
			if cd := rec.Header().Get("Content-Disposition"); !strings.HasPrefix(cd, "attachment") {
				t.Errorf("%s%s: Content-Disposition = %q, want a download, never inline", d.name, q, cd)
			}
		}
	}
}

// Only the value 1 asks for inline: any other value of the parameter leaves a
// PDF a download.
func TestDocumentView_OtherValuesStayDownloads(t *testing.T) {
	e, h, _ := newTestServer(t)
	id := seedEquipment(t, h)
	doc := decodeFile(t, uploadDoc(t, e, id, "manual.pdf", []byte("%PDF-1.4 fake manual")))

	for _, q := range []string{"?view=0", "?view=true", "?view=", "?view=yes"} {
		rec := request(e, http.MethodGet, doc.Url+q)
		if rec.Code != http.StatusOK {
			t.Fatalf("%s: expected 200, got %d (%s)", q, rec.Code, rec.Body.String())
		}
		if cd := rec.Header().Get("Content-Disposition"); !strings.HasPrefix(cd, "attachment") {
			t.Errorf("%s: Content-Disposition = %q, want a download", q, cd)
		}
	}
}
