package attachments

import (
	"errors"
	"image"
	"image/draw"
	"image/jpeg"
	"io/fs"
	"log"
	"math"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"

	_ "image/gif"
	_ "image/png"

	xdraw "golang.org/x/image/draw"
	_ "golang.org/x/image/webp"
)

// Issue #317, slice 2 (doc/file-storage.md, "Small copies of photos"; ADR
// 0015): the photo routes take a size, and the server makes the small copy on
// the first request — a JPEG, turned the right way up, kept in cache/photos/
// beside files/, one copy at a time — and serves the original whenever a copy
// cannot be made.

// Size is a small copy of a photo: a JPEG whose longest side is the size's,
// kept under cache/photos/.
type Size string

const (
	// SizeSmall is the copy for the rows of a list: 200 px longest side.
	SizeSmall Size = "small"
	// SizeMedium is the copy for cards, grids and the top of a page: 1000 px.
	SizeMedium Size = "medium"
)

// ParseSize is the size a photo route's size query names. Anything else than
// "small" or "medium" is no size: the original is served.
func ParseSize(v string) Size {
	switch s := Size(v); s {
	case SizeSmall, SizeMedium:
		return s
	}
	return ""
}

// longestSide is the longest side of a copy of this size, in pixels.
func (s Size) longestSide() int {
	switch s {
	case SizeSmall:
		return 200
	case SizeMedium:
		return 1000
	}
	return 0
}

const (
	// maxCopyPixels is the most pixels a photo may have for a copy to be made
	// of it; above, the original is served, since decoding it would fill the
	// memory of a small server.
	maxCopyPixels = 50_000_000
	// copyJPEGQuality is the quality a copy is encoded at.
	copyJPEGQuality = 80
	// photoCacheRoot is the directory, relative to the base directory, that
	// holds the copies: cache/photos/, beside files/ — the backups archive
	// the database and files/, so they leave it out — and it can be deleted
	// at any time, the copies being made again when needed (ADR 0015).
	photoCacheRoot = "cache/photos"
)

// copyMu serializes the making of copies: one at a time, so a grid of new
// photos does not fill the memory of a small server. A second request for the
// same copy waits for the first and then finds it made.
var copyMu sync.Mutex

// beforeCopyRename runs in makeCopy just before the copy is renamed into
// place, the photo having been read. Tests swap it to delete or replace the
// photo mid-copy (issue #317 review: a copy must not outlive its photo).
var beforeCopyRename func()

// errAlreadySmall reports a photo already smaller than the requested copy:
// it is served as it is.
var errAlreadySmall = errors.New("the photo is already smaller than the requested copy")

// errTooManyPixels reports a photo over maxCopyPixels: the original is served.
var errTooManyPixels = errors.New("the photo has more than 50 megapixels")

// photoCacheRel is the stored path of the copy, at the given size, of the
// photo stored at relPath (files/...): under cache/photos/<size>/, mirroring
// the tree under files/, with a .jpg extension — a copy is always a JPEG.
func photoCacheRel(size Size, relPath string) string {
	rel := strings.TrimPrefix(relPath, "files/")
	return photoCacheRoot + "/" + string(size) + "/" + strings.TrimSuffix(rel, path.Ext(rel)) + ".jpg"
}

// photoCacheDir is the directory holding the copies, at the given size, of
// the photos under dir (files/...).
func photoCacheDir(size Size, dir string) string {
	return photoCacheRoot + "/" + string(size) + "/" + strings.TrimPrefix(dir, "files/")
}

// copySizes are the sizes a copy is made at.
var copySizes = []Size{SizeSmall, SizeMedium}

// removeCopies removes the copies of the photo stored at relPath, at every
// size: a copy is removed with its photo (doc/file-storage.md, "Small copies
// of photos"). A failure is only logged, like the removal of the file itself.
func (s *Store) removeCopies(relPath string) {
	for _, size := range copySizes {
		abs := s.abs(photoCacheRel(size, relPath))
		if err := os.Remove(abs); err != nil && !errors.Is(err, fs.ErrNotExist) {
			log.Printf("remove copy %s: %v", abs, err)
		}
	}
}

// removeCopyDirs removes the directories holding the copies of the photos
// under the given directories (files/...), at every size.
func (s *Store) removeCopyDirs(dirs []string) {
	for _, d := range dirs {
		for _, size := range copySizes {
			abs := s.abs(photoCacheDir(size, d))
			if err := os.RemoveAll(abs); err != nil {
				log.Printf("remove copies dir %s: %v", abs, err)
			}
		}
	}
}

// smallCopy answers the absolute path of the copy of the photo stored at
// relPath, making it first when it is not there yet. It reports false — the
// caller serves the original — when no copy can be made.
func (s *Store) smallCopy(relPath string, size Size) (string, bool) {
	abs := s.abs(photoCacheRel(size, relPath))
	if _, err := os.Stat(abs); err == nil {
		return abs, true
	}
	copyMu.Lock()
	defer copyMu.Unlock()
	// Made while this request waited.
	if _, err := os.Stat(abs); err == nil {
		return abs, true
	}
	if err := s.makeCopy(relPath, abs, size.longestSide()); err != nil {
		return "", false
	}
	return abs, true
}

// makeCopy writes the copy of the photo stored at relPath to cacheAbs: the
// photo decoded, scaled so its longest side is target, turned the right way
// up and encoded as a JPEG. The copy is written to a temporary file and
// renamed into place, so a reader never sees a partial copy. Any failure is
// reported and the caller serves the original: the photo cannot be decoded,
// has more than maxCopyPixels pixels, is already smaller than target, or the
// write fails (a full disk).
func (s *Store) makeCopy(relPath, cacheAbs string, target int) error {
	src, err := os.Open(s.abs(relPath))
	if err != nil {
		return err
	}
	defer src.Close()

	cfg, format, err := image.DecodeConfig(src)
	if err != nil {
		return err
	}
	if int64(cfg.Width)*int64(cfg.Height) > maxCopyPixels {
		return errTooManyPixels
	}
	orientation := 1
	if format == "jpeg" {
		// The orientation is read from the photo's own leading bytes (ADR 0015).
		if _, err := src.Seek(0, 0); err != nil {
			return err
		}
		orientation = jpegOrientation(src)
	}
	// The longest side is the same whatever the orientation, which at most
	// swaps width and height.
	if longest := max(cfg.Width, cfg.Height); longest <= target {
		return errAlreadySmall
	}
	if _, err := src.Seek(0, 0); err != nil {
		return err
	}
	img, _, err := image.Decode(src)
	if err != nil {
		return err
	}

	// A GIF's first frame can be smaller than its canvas and sit at an
	// offset, which the decoder keeps in the frame's bounds: draw it at its
	// place on a canvas-sized image, so the copy shows the whole canvas
	// and the frame is not stretched to fill it.
	if b := img.Bounds(); b.Min != (image.Point{}) || b.Dx() != cfg.Width || b.Dy() != cfg.Height {
		canvas := image.NewRGBA(image.Rect(0, 0, cfg.Width, cfg.Height))
		xdraw.Draw(canvas, b, img, b.Min, xdraw.Over)
		img = canvas
	}

	// Scale first, then turn: a uniform scale and a rotation commute, and
	// turning the small image costs far less than turning the original.
	factor := float64(target) / float64(max(cfg.Width, cfg.Height))
	w := max(1, int(math.Round(float64(cfg.Width)*factor)))
	h := max(1, int(math.Round(float64(cfg.Height)*factor)))
	scaled := image.NewRGBA(image.Rect(0, 0, w, h))
	// A JPEG has no alpha channel: fill the copy with white before scaling,
	// so a transparent PNG, WebP or GIF gets a white background rather than
	// black.
	draw.Draw(scaled, scaled.Bounds(), image.White, image.Point{}, draw.Src)
	xdraw.CatmullRom.Scale(scaled, scaled.Bounds(), img, img.Bounds(), xdraw.Over, nil)
	upright := oriented(scaled, orientation)

	if err := os.MkdirAll(filepath.Dir(cacheAbs), 0755); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(cacheAbs), ".copy-*")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	defer func() {
		tmp.Close()
		os.Remove(tmpName) // no-op once renamed into place
	}()
	if err := jpeg.Encode(tmp, upright, &jpeg.Options{Quality: copyJPEGQuality}); err != nil {
		return err
	}
	if err := tmp.Sync(); err != nil {
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	if beforeCopyRename != nil {
		beforeCopyRename()
	}
	if err := os.Rename(tmpName, cacheAbs); err != nil {
		return err
	}
	// The photo may have been deleted, replaced or moved while this copy
	// was being made: its copies are removed with it, but that removal can
	// have run before this rename. The original is always removed before
	// its copies, so if it is gone now, this copy must not outlive it.
	if _, err := os.Stat(s.abs(relPath)); err != nil {
		os.Remove(cacheAbs)
		return err
	}
	return nil
}
