# 16. HEIC and AVIF photos are converted to JPEG on upload

Date: 2026-12-26 · Issue #363

## Context

Phones, iPhones above all, save photos as HEIC, which Chrome and Firefox cannot show. Refusing them sends every phone user through a converter before the app. [ADR 0015](./0015-the-server-makes-small-copies-of-photos.md) already has the server turn photos into small copies; the same server can turn a HEIC upload into the JPEG every browser shows. AVIF, the format many pictures saved from the web have, is converted the same way, so that one stored photo opens anywhere once downloaded.

## Decision

- **A HEIC or AVIF photo is converted to JPEG on upload, once, in the attachments module**, where the other rules of attachments live (ADR 0004). Only the JPEG is kept, at quality 90: it is the photo's original for the viewer, Download, the small copies, copies and backups. The original name keeps its extension changed to `.jpg`; `mime_type` and `size` are the JPEG's.
- **The type is told from the `ftyp` box**, which the module reads itself: Go's sniffing answers `application/octet-stream` for HEIC. The major brand, and the compatible brands when the major one is generic (`mif1`, `msf1`), must name HEVC or AV1 coding; a HEIF file coded otherwise is refused. A HEIC file named `.jpg` is accepted all the same.
- **The decoders are `github.com/gen2brain/h265`** (MIT) for HEIC **and `github.com/gen2brain/gav1d`** (BSD-2-Clause) for AVIF, pinned. Both are pure Go, without cgo or dependencies of their own, so the release targets build as today.
- **Of gav1d, only the AV1 decoder is used.** Its `avif` package decodes on goroutines of its own and cannot be told not to, so the server reads the AVIF container itself (the parser that also bounds a HEIC), decodes each tile with one thread, stitches grids and reads the sequence headers.
- **Built without its assembly** (the `noasm` build tag, in every build and test target): these files come from members, and Go's bounds checks then cover all of the decoding.
- **Decoding stays on the request's goroutine**, one thread, and a panic there becomes the `415` refusal "this photo could not be read". One decoding at a time, under the lock of the small copies, and an upload waiting for it is not read into the module yet.
- **The main picture only**, its geometry applied exactly once: the `clap`, `irot` and `imir` boxes of the main item are the authority for the crop and the turn, and the EXIF orientation is only a fallback for a file that carries neither `irot` nor `imir`. The JPEG carries no orientation of its own. Nothing else of the file is kept, neither the place nor the camera.
- **The colour the file declares is converted to the JPEG's** — full-range BT.601, 8 bits per channel, sRGB: the matrix and range codes applied, Display P3 (by colour codes or ICC profile) converted to sRGB and any other profile read as sRGB, more than 8 bits reduced to 8, an HDR transfer code not undone, transparency composited on white. The conversion runs on the colour planes, a few rows at a time, never through a full RGB copy, and the JPEG is written with no metadata.
- **Decoding keeps the picture's own colour planes**, not RGB, and the colour is converted before the picture is turned, when the planes are smallest; what one step leaves behind is collected before the next, and the memory goes back to the system after each conversion.
- **A conversion adds at most 300 MB of memory, whatever the file.** A kind of picture that cannot meet this at 50 megapixels has a lower limit, stated in the refusal: 30 megapixels for 4:2:2 or 4:4:4 colour with transparency, and 14 above 8 bits per channel — for every HEIC, whose decoder answers those as 8 bytes a pixel, but for an AVIF only with full colour or transparency, since its planes stay at 2 bytes a sample. The kind is read from the sequence parameter sets and sequence headers, not from the boxes, which a file may get wrong.
- **What a small file can ask for is bounded before decoding**: the server reads the container and the NAL units itself. An image item holds one picture (in a HEIC, intra-coded and of at most 16 slices), the data read (grid tiles and alpha counted each time) is at most twice the file, a grid has no more tiles than its own output size accounts for and its tiles are coded, together, at no more than four times that size (at 4 megapixels, when the output is under 1) — a tile is decoded whole however little of it is kept — and a random access point other than an IDR is accepted only up to 1 megapixel, since its missing references are made up by the decoder.
- **The check reads what the decoder reads.** h265 skips an item with an essential property it does not know and takes the next: a HEIC with such a property on a picture the conversion reads is refused, as is any picture with more than one alpha picture, and a grid given as the alpha of a tile.
- **No second picture is allocated**: AVIF film grain is not synthesised, and super-resolution, which upscales from one picture into another, is refused from the sequence header.
- **The video part is never read**: a photo is its picture items. For h265, whose image sequence path decodes on goroutines of its own, `moov` is renamed to `free` before it sees the file.

### Memory measured

Peak of the whole process converting one picture, `noasm`, with colour conversion and a quarter turn (`heicmemory_test.go`, `avifmemory_test.go`):

| HEIC picture | Peak |
|---------|------|
| 4:2:0, 8 bits, 50 MP | 155 MB |
| 4:4:4, 8 bits, 50 MP | 228 MB |
| with alpha, 8 bits, 50 MP | 204 MB |
| 4:4:4 with alpha, 8 bits, 30 MP | 228 MB |
| 4:2:0, 10 bits, 14 MP | 184 MB |
| 4:4:4 with alpha, 10 bits, 14 MP | 264 MB |
| *4:4:4 with alpha, 8 bits, 50 MP (refused)* | *277 MB* |
| *4:2:0, 10 bits, 50 MP (refused)* | *610 MB* |

| AVIF picture | Peak |
|---------|------|
| 4:2:0, 8 bits, 50 MP | 167 MB |
| 4:2:2, 8 bits, 50 MP | 191 MB |
| 4:4:4, 8 bits, 50 MP | 239 MB |
| with alpha, 8 bits, 50 MP | 243 MB |
| 4:4:4 with alpha, 8 bits, 30 MP | 196 MB |
| 4:2:0, 10 bits, 50 MP | 246 MB |
| 4:4:4, 10 bits, 14 MP | 142 MB |
| *4:4:4 with alpha, 8 bits, 50 MP (refused)* | *318 MB* |
| *4:4:4, 10 bits, 50 MP (refused)* | *464 MB* |

This amends [ADR 0015](./0015-the-server-makes-small-copies-of-photos.md): "the original is never changed" stays true of a stored photo, but not of a HEIC or AVIF upload, whose original is the JPEG the server made.

## Alternatives considered

- **Converting in the browser**: several MB of WebAssembly against a strict Content-Security-Policy, and each native app would have to do it again.
- **Storing HEIC as it is**: Chrome and Firefox cannot show it.
- **Keeping the original beside the JPEG**: twice the disk and the backups, and every delete, move and copy would handle two files.
- **libheif or libde265 through cgo**: C code reading members' files, and harder release builds.
- **`gen2brain/heic` and `gen2brain/avif`**: archived by their author, who points to `gen2brain/h265` and `gen2brain/gav1d`.

## Consequences

- Two more backend dependencies, checked by `make vulncheck` like the others. They read files that members upload, so their fixes matter.
- A HEIC or AVIF upload costs a decode on the request's goroutine; the 10 MB cap bounds the file, and one decoding at a time bounds the memory.
- The server parses the container and the parameter sets alongside the decoder. A future decoder version that reads a file otherwise than this parser must not be able to get past the checks: the decoder keeps its own frame size limit as a backstop.
- A refused or failed conversion leaves no file and no row, and keeps the equipment's previous photo, as any refused upload.
- JPEG, PNG, WebP, GIF photos and documents are untouched, byte for byte.
