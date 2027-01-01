import { i18n } from '@lingui/core'
import { useState } from 'react'
import type { ChangeEvent } from 'react'
import { Icon } from '@/components/icons'
import { signedOutMessage } from '@/lib/format'
import { addingText, uploadPhotos } from '@/lib/photos'
import type { PhotoOwner } from '@/lib/photos'

/**
 * Add a photo under a grid (doc/gui/photos.md, "Photo grid"), for a task, past
 * work and an equipment: several chosen at once, saved as soon as chosen, with
 * their progress and each refusal's reason. `reload` reloads the grid. The
 * page asks before leaving while `adding` is not null.
 */
export function useAddPhotos(owner: Pick<PhotoOwner, 'upload'>, reload: (afterFailure: boolean) => Promise<unknown>) {
  // The uploads of the choice in flight: how many are finished, how many were picked.
  const [adding, setAdding] = useState<{ finished: number; total: number } | null>(null)
  // The reason of each photo the last choice refused.
  const [refusals, setRefusals] = useState<string[]>([])

  async function onChange(e: ChangeEvent<HTMLInputElement>) {
    // Read before the first await: React clears currentTarget once the
    // handler returns, and emptying the field empties its live FileList.
    const input = e.currentTarget
    const files = input.files ? Array.from(input.files) : []
    if (adding !== null || files.length === 0) return
    setAdding({ finished: 0, total: files.length })
    setRefusals([])
    // A refusal does not stop the others of the same choice: each keeps its
    // reason, shown under the grid.
    const reasons = await uploadPhotos(files, owner, (finished, total) => setAdding({ finished, total }))
    setAdding(null)
    setRefusals(reasons)
    // Reloaded even when every photo failed: an answer can be lost once the
    // photo is stored (#343). Not when signed out: a read answered 401 leaves
    // the page (#349).
    if (!reasons.includes(signedOutMessage())) await reload(reasons.length > 0)
    input.value = ''
  }

  return { adding, refusals, onChange }
}

/** The refusals of the last choice, then the Add a photo control. */
export function AddPhotos({ adding, refusals, onChange }: ReturnType<typeof useAddPhotos>) {
  return (
    <>
      {refusals.map((reason, i) => <div key={`${i}-${reason}`} className="flash flash--error">{reason}</div>)}
      <label className="photo-add">
        <Icon name="plus" />
        {adding === null ? i18n._('Add a photo') : addingText(adding)}
        <input type="file" accept="image/*" multiple className="visually-hidden" onChange={onChange} disabled={adding !== null} />
      </label>
    </>
  )
}
