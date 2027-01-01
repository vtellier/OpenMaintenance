import { i18n } from '@lingui/core'
import { Trans } from '@lingui/react/macro'
import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, RefObject } from 'react'
import { EquipmentApi } from '@generated/api'
import type { EquipmentPhoto } from '@generated/api/models/EquipmentPhoto'
import { apiConfig } from '@/api/config'
import { Icon } from '@/components/icons'
import { LeaveGuard } from '@/components/LeaveGuard'
import { useDialogFocus } from '@/hooks/useDialogFocus'
import { useEscapeToClose } from '@/hooks/useEscapeToClose'
import { choosablePhotos, uploadEquipmentPhoto } from '@/lib/equipmentPhoto'
import { signedOutMessage } from '@/lib/format'
import { photoAltText, photoThumbnailUrl, setMainPhotoFrom } from '@/lib/photos'

const equipmentApi = new EquipmentApi(apiConfig)

interface MainPhotoChooserProps {
  equipmentId: number
  equipmentName: string
  /** The photos of the equipment page's grid, in its order. */
  photos: EquipmentPhoto[]
  /** Reloads what shows the photos, before the dialog closes; after a failed
   * save, a reload that fails too leaves them as they are. */
  reload: (afterFailure: boolean) => Promise<unknown>
  onClose: () => void
  /** Takes the focus at the close when the button that opened the chooser is
   * gone, as Add its photo is once chosen (useDialogFocus). */
  replacementRef: RefObject<HTMLElement | null>
}

/**
 * "Choose the main photo" (doc/gui/photos.md, "The chooser"): a dialog, a
 * full-screen sheet on a phone. Upload a new one, then the photos of the
 * equipment page's grid; one tap chooses and closes. Saved at once; while it
 * saves, the dialog cannot be closed, and while a photo uploads, leaving the
 * page asks first. A refusal shows its reason and keeps it open.
 */
export function MainPhotoChooser({ equipmentId, equipmentName, photos, reload, onClose, replacementRef }: MainPhotoChooserProps) {
  const [saving, setSaving] = useState<'upload' | 'choose' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const overlayRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  useDialogFocus(overlayRef, true, replacementRef)
  useEscapeToClose(saving === null, onClose)
  useEffect(() => panelRef.current?.focus(), [])

  // `choose` resolves to null once the main photo is set, or to the reason.
  async function save(kind: 'upload' | 'choose', choose: () => Promise<string | null>) {
    if (saving !== null) return
    setSaving(kind)
    setError(null)
    const failure = await choose()
    // Reloaded after a failure too: an answer can be lost once stored (#343).
    // Not when signed out: a read answered 401 leaves the page (#349).
    if (failure !== signedOutMessage()) await reload(failure !== null)
    if (failure === null) return onClose()
    setError(failure)
    setSaving(null)
  }

  async function onUploadChange(e: ChangeEvent<HTMLInputElement>) {
    // Read before the first await: React clears currentTarget once the
    // handler returns, and emptying the field empties its live FileList.
    const input = e.currentTarget
    const file = input.files?.[0]
    if (!file) return
    await save('upload', async () => {
      const result = await uploadEquipmentPhoto(file, equipmentId, equipmentApi)
      return 'error' in result ? result.error : null
    })
    input.value = ''
  }

  function choosePhoto(photo: EquipmentPhoto) {
    save('choose', async () => {
      const result = await setMainPhotoFrom(`${apiConfig.basePath}/equipments/${equipmentId}/photo`, photo.url)
      return result.kind === 'error' ? result.message : null
    })
  }

  return (
    <div
      ref={overlayRef}
      className="dialog-overlay dialog-overlay--sheet"
      onClick={e => { if (e.target === e.currentTarget && saving === null) onClose() }}
    >
      <div className="dialog dialog--sheet" role="dialog" aria-modal="true" aria-label={i18n._('Choose the main photo')} ref={panelRef} tabIndex={-1}>
        <h2 className="dialog__title"><Trans id="Choose the main photo">Choose the main photo</Trans></h2>
        <div className="dialog__body" inert={saving !== null}>
          <label className="photo-add">
            <Icon name="plus" />
            {saving === 'upload' ? i18n._('Adding...') : i18n._('Upload a new one')}
            <input type="file" accept="image/*" className="visually-hidden" onChange={onUploadChange} />
          </label>
          <div className="photo-grid">
            {choosablePhotos(photos).map(p => (
              <div key={p.name} className="photo-thumb">
                <button type="button" className="photo-thumb__button photo-thumb__button--choose" onClick={() => choosePhoto(p)}>
                  <img
                    className="photo-thumb__img"
                    src={photoThumbnailUrl(p.url, 'medium')}
                    alt={photoAltText(photos.indexOf(p), equipmentName)}
                    data-original-name={p.originalName}
                  />
                  {p.main && <span className="photo-thumb__main"><Trans>Main</Trans></span>}
                </button>
              </div>
            ))}
          </div>
        </div>
        {error && <div className="flash flash--error">{error}</div>}
        <div className="dialog__actions">
          <button type="button" className="button button--text" onClick={onClose} disabled={saving !== null}><Trans id="Cancel">Cancel</Trans></button>
        </div>
      </div>
      <LeaveGuard unsaved={saving === 'upload'} />
    </div>
  )
}
