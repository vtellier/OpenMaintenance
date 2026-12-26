# 16. HEIC photos are converted to JPEG on upload

Date: 2026-12-26 · Issue #363

## Context

Phones, iPhones above all, save photos as HEIC, which Chrome and Firefox cannot show. Refusing them sends every phone user through a converter before the app. [ADR 0015](./0015-the-server-makes-small-copies-of-photos.md) already has the server turn photos into small copies; the same server can turn a HEIC upload into the JPEG every browser shows.

## Decision

- **A HEIC photo is converted to JPEG on upload, once, in the attachments module**, where the other rules of attachments live (ADR 0004). Only the JPEG is kept, at quality 90: it is the photo's original for the viewer, Download, the small copies, copies and backups. The original name keeps its extension changed to `.jpg`; `mime_type` and `size` are the JPEG's.
- **The type is told from the `ftyp` box**, which the module reads itself: Go's sniffing answers `application/octet-stream` for HEIC. The major brand, and the compatible brands when the major one is generic (`mif1`, `msf1`), must name HEVC coding; a HEIF file coded otherwise is refused. A HEIC file named `.jpg` is accepted all the same.
- **The decoder is `github.com/gen2brain/h265`** (MIT), pinned. Pure Go, without cgo or dependencies of its own, so the release targets build as today.
- **Built without its assembly** (the `noasm` build tag, in every build and test target): these files come from members, and Go's bounds checks then cover all of the decoding.
- **Decoding stays on the request's goroutine**, one thread, and a panic there becomes the `415` refusal "this photo could not be read". One decoding at a time, under the lock of the small copies.
- **The main picture only**, its geometry applied exactly once: the `clap`, `irot` and `imir` boxes of the main item are the authority for the crop and the turn, and the EXIF orientation is only a fallback for a file that carries neither `irot` nor `imir`. The JPEG carries no orientation of its own. Nothing else of the file is kept, neither the place nor the camera.
- **The colour the file declares is converted to the JPEG's** — full-range BT.601, 8 bits per channel, sRGB: the matrix and range codes applied, Display P3 (by colour codes or ICC profile) converted to sRGB and any other profile read as sRGB, more than 8 bits reduced to 8, an HDR transfer code not undone, transparency composited on white. The conversion runs on the colour planes, a few rows at a time, never through a full RGB copy, and the JPEG is written with no metadata.
- **Decoding keeps the picture's own colour planes**, not RGB, and the colour is converted before the picture is turned, when the planes are smallest; what one step leaves behind is collected before the next, and the memory goes back to the system after each conversion.
- **A conversion adds at most 300 MB of memory, whatever the file.** A kind of picture that cannot meet this at 50 megapixels has a lower limit, stated in the refusal: 14 megapixels above 8 bits per channel (the decoder answers those as 8 bytes a pixel), 30 for 4:2:2 or 4:4:4 colour with transparency. The kind is read from the sequence parameter sets, not from the boxes, which a file may get wrong.
- **What a small file can ask for is bounded before decoding**: the server reads the container and the NAL units itself. An image item holds one intra-coded picture of at most 16 slices, the data read (grid tiles and alpha counted each time) is at most twice the file, a grid has no more tiles than its size accounts for, and a random access point other than an IDR is accepted only up to 1 megapixel, since its missing references are made up by the decoder.
- **The video part is hidden from the decoder** (`moov` renamed to `free`): a photo is its picture items, and the decoder's image sequence path decodes on goroutines of its own.

### Memory measured

Peak of the whole process converting one picture, `noasm`, with colour conversion and a quarter turn (`heicmemory_test.go`):

| Picture | Peak |
|---------|------|
| 4:2:0, 8 bits, 50 MP | 155 MB |
| 4:4:4, 8 bits, 50 MP | 228 MB |
| with alpha, 8 bits, 50 MP | 204 MB |
| 4:4:4 with alpha, 8 bits, 30 MP | 228 MB |
| 4:2:0, 10 bits, 14 MP | 184 MB |
| 4:4:4 with alpha, 10 bits, 14 MP | 264 MB |
| *4:4:4 with alpha, 8 bits, 50 MP (refused)* | *277 MB* |
| *4:2:0, 10 bits, 50 MP (refused)* | *610 MB* |

This amends [ADR 0015](./0015-the-server-makes-small-copies-of-photos.md): "the original is never changed" stays true of a stored photo, but not of a HEIC upload, whose original is the JPEG the server made.

AVIF follows the same decision with `github.com/gen2brain/gav1d`, in the next step of #363.

## Alternatives considered

- **Converting in the browser**: several MB of WebAssembly against a strict Content-Security-Policy, and each native app would have to do it again.
- **Storing HEIC as it is**: Chrome and Firefox cannot show it.
- **Keeping the original beside the JPEG**: twice the disk and the backups, and every delete, move and copy would handle two files.
- **libheif or libde265 through cgo**: C code reading members' files, and harder release builds.
- **`gen2brain/heic`**: archived by its author, who points to `gen2brain/h265`.

## Consequences

- One more backend dependency, checked by `make vulncheck` like the others. It reads files that members upload, so its fixes matter.
- A HEIC upload costs a decode on the request's goroutine; the 10 MB cap bounds the file, and one decoding at a time bounds the memory.
- The server parses the container and the parameter sets alongside the decoder. A future decoder version that reads a file otherwise than this parser must not be able to get past the checks: the decoder keeps its own frame size limit as a backstop.
- A refused or failed conversion leaves no file and no row, and keeps the equipment's previous photo, as any refused upload.
- JPEG, PNG, WebP, GIF photos and documents are untouched, byte for byte.
