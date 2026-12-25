import type { PickedPhoto } from '@/lib/logWorkSave'

// The local addresses of the photos Log work holds (doc/gui/interventions.md,
// "Step 2: details"): each picked photo is shown at an object URL made when
// it was picked, and that URL is revoked when the photo leaves the list and
// when the page unmounts, so a picked photo never leaks. Pages only render.

/**
 * The object URLs to revoke when the held photos change: the addresses of
 * the photos held before that the next list no longer holds. A photo still
 * held keeps its address, which the page is still showing.
 */
export function droppedPhotoUrls(held: readonly PickedPhoto[], next: readonly PickedPhoto[]): string[] {
  const kept = new Set(next.map(photo => photo.url))
  return held.filter(photo => !kept.has(photo.url)).map(photo => photo.url)
}
