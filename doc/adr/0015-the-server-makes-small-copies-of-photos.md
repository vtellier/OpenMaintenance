# 15. The server makes small copies of photos

Date: 2026-12-24 · Issue #313

## Context

The redesign shows photos everywhere: cards, rows, a grid per equipment. The app stores originals of up to 10 MB and has always served them as they are. A page with twenty of them would load slowly, on a boat above all.

## Decision

- **The server makes the small copies**, on the first request, and keeps them in a folder that can be deleted.
- **It uses `golang.org/x/image`**, for scaling and for reading WebP. The Go standard library does neither. It is maintained by the Go team, is pure Go and brings no other dependency.
- **The original is never changed**, and is served whenever a copy cannot be made.

## Alternatives considered

- **The browser makes them when a photo is added.** Rejected: the photos already stored would stay heavy, and each native app would have to do the same work, the same way.
- **Making them all at upload or at the upgrade.** Rejected: an upgrade would take minutes on a small server, for photos nobody may look at.
- **Serving originals.** Rejected: that is the slow page this decision avoids.

## Consequences

- One more backend dependency, checked by `make vulncheck` like the others. It reads files that members upload, so its fixes matter.
- The server reads the orientation from the photo itself, a few bytes of a JPEG, with its own small reader.
- Under the 50 MP cap, decoding and scaling one photo can take several hundred MB of memory, which is why one copy is made at a time.
- The data folder gets a `cache/` directory, which backups leave out.
