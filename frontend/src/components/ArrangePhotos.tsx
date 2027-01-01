import { i18n } from '@lingui/core'
import { useCallback, useState } from 'react'
import { EquipmentApi } from '@generated/api'
import type { EquipmentPhoto } from '@generated/api/models/EquipmentPhoto'
import { apiConfig } from '@/api/config'
import { FormDialog } from '@/components/FormDialog'
import { useReorder } from '@/hooks/useReorder'
import { saveEquipmentPhotoOrder } from '@/lib/equipmentPhoto'
import { signedOutMessage } from '@/lib/format'
import { photoAltText, photoThumbnailUrl } from '@/lib/photos'

const equipmentApi = new EquipmentApi(apiConfig)

interface ArrangePhotosProps {
  equipmentId: number
  equipmentName: string
  /** The equipment's own photos, in their order. */
  photos: EquipmentPhoto[]
  /** Reloads what shows the photos; after a refused save, a reload that fails
   * too leaves them as they are. */
  reload: (afterFailure: boolean) => Promise<unknown>
  onClose: () => void
}

/**
 * The form "Arrange the photos" (doc/gui/photos.md, "Order of the photos"):
 * one row per photo of the equipment's own, moved as the tasks of the report.
 * It holds the photos it opened with: Save is refused when they have changed
 * since, and the form stays open.
 */
export function ArrangePhotos({ equipmentId, equipmentName, photos, reload, onClose }: ArrangePhotosProps) {
  const [opened] = useState(photos)
  const [initialNames] = useState(() => photos.map(p => p.name))
  const [names, setNames] = useState(initialNames)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const order = useReorder(names, change => setNames(change))
  // Save is always in view, the top of the rows is not: show the refusal.
  const showError = useCallback((el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest' }), [])

  async function onSave() {
    if (saving) return
    setSaving(true)
    setError(null)
    const failure = await saveEquipmentPhotoOrder(equipmentId, names, equipmentApi)
    // Reloaded after a refusal too: closing and opening again shows the photos
    // there are now. Not when signed out: a read answered 401 leaves the page (#349).
    if (failure !== signedOutMessage()) await reload(failure !== null)
    if (failure === null) return onClose()
    setError(failure)
    setSaving(false)
  }

  return (
    <FormDialog
      title={i18n._('Arrange the photos')}
      initialValues={initialNames}
      values={names}
      saveLabel={i18n._('Save')}
      saving={saving}
      onSave={onSave}
      onClose={onClose}
    >
      {error && <div className="flash flash--error" ref={showError}>{error}</div>}
      <div className="arrange-list" ref={order.listRef}>
        {names.map(name => {
          const index = opened.findIndex(p => p.name === name)
          const photo = opened[index]
          return (
            <div key={name} {...order.rowProps(name, 'arrange-row')}>
              <button type="button" className="arrange-row__handle" aria-label={i18n._('Move {name}', { name: photo.originalName })} {...order.handleProps(name)}>
                &#8942;&#8942;
              </button>
              {photo.missing
                ? <div className="arrange-row__thumb arrange-row__thumb--missing" title={i18n._('Photo missing on the server')} />
                : <img className="arrange-row__thumb" src={photoThumbnailUrl(photo.url, 'small')} alt={photoAltText(index, equipmentName)} />}
              <span className="arrange-row__name">{photo.originalName}</span>
              <button type="button" className="button button--text arrange-row__move" aria-label={i18n._('Move {name} up', { name: photo.originalName })} {...order.moveProps(name, -1)}>
                &uarr;
              </button>
              <button type="button" className="button button--text arrange-row__move" aria-label={i18n._('Move {name} down', { name: photo.originalName })} {...order.moveProps(name, 1)}>
                &darr;
              </button>
            </div>
          )
        })}
        {order.dropsAtEnd && <div className="arrange-row__drop-end" aria-hidden="true" />}
      </div>
    </FormDialog>
  )
}
