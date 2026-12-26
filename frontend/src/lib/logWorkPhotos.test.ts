import { describe, expect, it } from 'vitest'
import type { PickedPhoto } from '@/lib/logWorkSave'
import { droppedPhotoUrls } from '@/lib/logWorkPhotos'

// The local addresses of the photos Log work holds (doc/gui/interventions.md,
// "Step 2: details"): each picked photo is shown at an object URL made when
// it was picked, and that URL is revoked when the photo leaves the list and
// when the page unmounts, so a picked photo never leaks.

function photo(url: string): PickedPhoto {
  return { file: new File(['x'], `${url}.png`), url, key: `key-${url}` }
}

describe('droppedPhotoUrls: the addresses to revoke when the held photos change', () => {
  it('revokes the address of a photo that left the list', () => {
    const held = [photo('blob:1'), photo('blob:2')]
    expect(droppedPhotoUrls(held, [held[1]])).toEqual(['blob:1'])
  })

  it('revokes nothing while every held photo stays, and nothing when none was held', () => {
    const held = [photo('blob:1'), photo('blob:2')]
    expect(droppedPhotoUrls(held, [...held, photo('blob:3')])).toEqual([])
    expect(droppedPhotoUrls(held, held)).toEqual([])
    expect(droppedPhotoUrls([], held)).toEqual([])
  })
})
