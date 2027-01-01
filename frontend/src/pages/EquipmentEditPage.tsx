import { i18n } from '@lingui/core'
import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, ReactNode, RefObject } from 'react'
import { EquipmentApi, GroupApi, TaskApi } from '@generated/api'
import type { EquipmentPhoto } from '@generated/api/models/EquipmentPhoto'
import type { FileInfo } from '@generated/api/models/FileInfo'
import { apiConfig, saveStepConfig } from '@/api/config'
import { GroupPicker } from '@/components/GroupPicker'
import { IconPicker } from '@/components/IconPicker'
import { LeaveWithoutSaving } from '@/components/LeaveWithoutSaving'
import { MainPhotoButton } from '@/components/MainPhotoButton'
import { MainPhotoChooser } from '@/components/MainPhotoChooser'
import { PageTopBar } from '@/components/PageTopBar'
import { useEscapeToClose } from '@/hooks/useEscapeToClose'
import { useLeaveGuard } from '@/hooks/useLeaveGuard'
import { today } from '@/lib/calendar-date'
import type { CalendarDate } from '@/lib/calendar-date'
import { equipmentLoadError } from '@/lib/equipmentDetail'
import { canSaveEdit, decommissioningInvalid, editFormOf, commissionedAtHint, decommissionedAtHint, emptyReadingHint, lastReadingHint, saveEdit, turningOn } from '@/lib/equipmentForm'
import type { EquipmentEditValues } from '@/lib/equipmentForm'
import { isDirty } from '@/lib/formDialog'
import { choosablePhotos, stopUsingMainPhoto, uploadEquipmentPhoto } from '@/lib/equipmentPhoto'
import { readingFromInput } from '@/lib/hoursForm'
import { COMMISSIONED_AT_HASH, DECOMMISSIONED_AT_HASH } from '@/lib/incomplete'
import { photoThumbnailUrl } from '@/lib/photos'
import { toEquipmentRow, toGroupRow } from '@/lib/rows'
import type { GroupRow } from '@/lib/rows'
import { spacePath } from '@/lib/spaceAddress'
import { Trans } from '@lingui/react/macro'

const equipmentApi = new EquipmentApi(apiConfig)
// The tasks are only read as a step of Save.
const taskApi = new TaskApi(saveStepConfig)
const groupApi = new GroupApi(apiConfig)

/**
 * Edit equipment: its fields, its group, its decommissioning date and its
 * hour-meter, which asks for a reading only while turning it on
 * (doc/gui/equipments.md). Its main photo sits between the notes and the icon
 * — Add its photo, or Change and Show the icon instead, both of the first two
 * opening the chooser when there is a photo to choose — each saved at once on
 * its own route, whatever the form's Save or Cancel does (doc/gui/photos.md,
 * "Main photo"). While it saves, the form is locked. With something changed,
 * leaving the page asks first.
 */
export function EquipmentEditPage({ slug, equipmentId }: { slug: string; equipmentId: number }) {
  const backHref = spacePath(slug, '/equipments/' + equipmentId)
  // Null until the equipment has loaded.
  const [form, setForm] = useState<EquipmentEditValues | null>(null)
  // The form's values as it opened, to tell whether something changed.
  const [opened, setOpened] = useState<EquipmentEditValues | null>(null)
  const [groups, setGroups] = useState<GroupRow[]>([])
  // The equipment's main photo, and the change in flight, if any.
  const [photo, setPhoto] = useState<FileInfo | null>(null)
  const [photoBusy, setPhotoBusy] = useState<'add' | 'change' | 'stop' | null>(null)
  const [photoError, setPhotoError] = useState<string | null>(null)
  // The equipment's photos, to choose the main one from, and whether the
  // chooser is open.
  const [photos, setPhotos] = useState<EquipmentPhoto[]>([])
  const [choosing, setChoosing] = useState(false)
  // The Main photo field, and whether its first control is owed the focus:
  // Show the icon instead goes with the photo.
  const photoFieldRef = useRef<HTMLDivElement>(null)
  const focusPhotoField = useRef(false)
  const [loaded, setLoaded] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showConfirmTracks, setShowConfirmTracks] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      try {
        const [equipment, loadedGroups] = await Promise.all([
          equipmentApi.getEquipment({ id: equipmentId }, { signal }),
          groupApi.listGroups({ slug }, { signal }),
        ])
        // Only once the equipment is found. Unread, the file picker opens
        // in place of the chooser.
        const loadedPhotos = await equipmentApi.listEquipmentPhotos({ id: equipmentId }, { signal }).catch(() => [])
        if (signal.aborted) return
        const row = toEquipmentRow(equipment)
        setPhotos(loadedPhotos)
        setGroups(loadedGroups.map(toGroupRow))
        const values = editFormOf(row)
        setOpened(values)
        setForm(values)
        setPhoto(row.photo ?? null)
      } catch (err: unknown) {
        if (signal.aborted) return
        setError(equipmentLoadError(err))
      }
      setLoaded(true)
    }
    load()
    return () => controller.abort()
  }, [slug, equipmentId])

  // Once the field's controls are usable again.
  useEffect(() => {
    if (!focusPhotoField.current || photoBusy != null) return
    focusPhotoField.current = false
    photoFieldRef.current?.querySelector<HTMLElement>('button, input')?.focus()
  }, [photoBusy])

  const todayDate = today()

  // Leaving asks while the form holds changes, or its photo is not stored yet.
  const unsaved = isDirty(opened, form) || photoBusy === 'add' || photoBusy === 'change'
  const { pendingLeave, leave, keep, release } = useLeaveGuard(unsaved)
  useEscapeToClose(pendingLeave !== null, keep)

  // After each change: the main photo, and those to choose it from.
  async function reloadPhoto() {
    try {
      const [equipment, loadedPhotos] = await Promise.all([
        equipmentApi.getEquipment({ id: equipmentId }),
        equipmentApi.listEquipmentPhotos({ id: equipmentId }),
      ])
      setPhoto(toEquipmentRow(equipment).photo ?? null)
      setPhotos(loadedPhotos)
    } catch { /* what shows stays; a read answered 401 leaves the page */ }
  }

  // The photo is saved at once, on its own route: the form's Save or Cancel
  // never carries it.
  async function onPhotoChange(e: ChangeEvent<HTMLInputElement>) {
    // Read before the first await: React clears currentTarget once the
    // handler returns, and emptying the field empties its live FileList.
    const input = e.currentTarget
    const file = input.files?.[0]
    if (!file || photoBusy != null) return
    setPhotoBusy(photo == null || photo.missing ? 'add' : 'change')
    setPhotoError(null)
    const result = await uploadEquipmentPhoto(file, equipmentId, equipmentApi)
    if ('error' in result) setPhotoError(result.error)
    else {
      setPhoto(result.photo)
      await reloadPhoto()
    }
    setPhotoBusy(null)
    input.value = ''
  }

  async function onShowIcon() {
    if (photoBusy != null) return
    setPhotoBusy('stop')
    setPhotoError(null)
    const failure = await stopUsingMainPhoto(equipmentId, equipmentApi)
    if (failure !== null) setPhotoError(failure)
    else {
      setPhoto(null)
      focusPhotoField.current = true
      await reloadPhoto()
    }
    setPhotoBusy(null)
  }

  // confirmed: the user has confirmed turning the hour-meter on or off.
  async function onSubmit(confirmed: boolean) {
    // Saving opens the equipment page: not while the photo is on its way.
    if (saving || photoBusy != null || !form || !canSaveEdit(form, todayDate)) return
    setSaving(true)
    setError(null)
    const result = await saveEdit(form, equipmentId, { equipments: equipmentApi, tasks: taskApi }, confirmed)
    if ('saved' in result) {
      release()
      window.location.href = backHref
      return
    }
    if ('needsConfirmation' in result) setShowConfirmTracks(true)
    else setError(result.error)
    setSaving(false)
  }

  let content: ReactNode
  if (!loaded) content = <p className="page__empty"><Trans id="Loading...">Loading...</Trans></p>
  else if (!form) content = <div className="flash flash--error">{error}</div>
  else {
    content = (
      <>
        <h1><Trans>Edit equipment</Trans></h1>

        {error && <div className="flash flash--error">{error}</div>}

        <EditForm
          slug={slug}
          form={form}
          groups={groups}
          today={todayDate}
          backHref={backHref}
          saving={saving}
          photo={photo}
          photoBusy={photoBusy}
          photoError={photoError}
          photoFieldRef={photoFieldRef}
          choosable={choosablePhotos(photos).length > 0}
          onChoose={() => { setPhotoError(null); setChoosing(true) }}
          onChange={setForm}
          onPhotoChange={onPhotoChange}
          onShowIcon={onShowIcon}
          onGroupCreated={g => setGroups(gs => [...gs, g])}
          onSubmit={() => onSubmit(false)}
        />

        {choosing && (
          <MainPhotoChooser
            equipmentId={equipmentId}
            equipmentName={opened?.name ?? ''}
            photos={photos}
            reload={reloadPhoto}
            onClose={() => setChoosing(false)}
            replacementRef={photoFieldRef}
          />
        )}

        {showConfirmTracks && (
          turningOn(form) ? (
            <ConfirmTracksModal
              onCancel={() => setShowConfirmTracks(false)}
              onEnable={() => { setShowConfirmTracks(false); onSubmit(true) }}
            />
          ) : (
            <ConfirmTurnOffModal
              onCancel={() => setShowConfirmTracks(false)}
              onTurnOff={() => { setShowConfirmTracks(false); onSubmit(true) }}
            />
          )
        )}
      </>
    )
  }

  return (
    <section className="page">
      {form && <PageTopBar back={{ href: backHref, label: form.name }} />}
      {content}
      {pendingLeave !== null && <LeaveWithoutSaving onLeave={leave} onKeep={keep} />}
    </section>
  )
}

interface EditFormProps {
  slug: string
  form: EquipmentEditValues
  groups: GroupRow[]
  today: CalendarDate
  backHref: string
  saving: boolean
  /** The equipment's main photo, null while there is none. */
  photo: FileInfo | null
  /** The photo change in flight, if any. */
  photoBusy: 'add' | 'change' | 'stop' | null
  photoError: string | null
  photoFieldRef: RefObject<HTMLDivElement | null>
  /** There is a photo to choose the main one from. */
  choosable: boolean
  onChoose: () => void
  onChange: (form: EquipmentEditValues) => void
  onPhotoChange: (e: ChangeEvent<HTMLInputElement>) => void
  onShowIcon: () => void
  onGroupCreated: (group: GroupRow) => void
  onSubmit: () => void
}

/** The edit form's fields and its Cancel and Save buttons. */
function EditForm({ slug, form, groups, today, backHref, saving, photo, photoBusy, photoError, photoFieldRef, choosable, onChoose, onChange, onPhotoChange, onShowIcon, onGroupCreated, onSubmit }: EditFormProps) {
  const set = (fields: Partial<EquipmentEditValues>) => onChange({ ...form, ...fields })
  const hint = lastReadingHint(form)

  return (
    // While it saves, nothing is taken: the save opens another page, so what
    // came in after Save would be lost.
    <div className="form-page" inert={saving}>
      <div className="form-field">
        <label className="form-field__label"><Trans>Name *</Trans></label>
        <input placeholder={i18n._('e.g. Main Engine')} value={form.name} onChange={e => set({ name: e.target.value })} />
      </div>
      <div className="form-field">
        <label className="form-field__label"><Trans>Notes</Trans></label>
        <textarea placeholder={i18n._('Optional notes')} value={form.description} onChange={e => set({ description: e.target.value })}></textarea>
      </div>
      {/* The main photo, saved at once on its own route, whatever Save or Cancel does. */}
      <div className="form-field" ref={photoFieldRef}>
        <label className="form-field__label"><Trans>Main photo</Trans></label>
        {photo != null && !photo.missing ? (
          <div className="equipment-photo-field">
            <img className="equipment-photo-field__thumb" src={photoThumbnailUrl(photo.url, 'small')} alt={photo.originalName} />
            <MainPhotoButton
              className="button button--secondary"
              label={i18n._('Change')}
              busyLabel={i18n._('Changing...')}
              busy={photoBusy === 'change'}
              disabled={saving || photoBusy != null}
              choosable={choosable}
              onOpen={onChoose}
              onFile={onPhotoChange}
            />
            <button type="button" className="button button--secondary" onClick={onShowIcon} disabled={saving || photoBusy != null}>
              <Trans>Show the icon instead</Trans>
            </button>
          </div>
        ) : (
          <MainPhotoButton
            className="button button--secondary"
            label={i18n._('Add its photo')}
            busyLabel={i18n._('Adding...')}
            busy={photoBusy === 'add'}
            disabled={saving || photoBusy != null}
            choosable={choosable}
            onOpen={onChoose}
            onFile={onPhotoChange}
          />
        )}
        {photoError && <div className="flash flash--error">{photoError}</div>}
      </div>
      <div className="form-field">
        <label className="form-field__label"><Trans>Icon</Trans></label>
        <IconPicker current={form.icon} onSelect={icon => set({ icon })} />
        <p className="form-field__hint"><Trans>Shown in lists and on Home. Defaults to 🔧.</Trans></p>
      </div>
      <div className="form-field">
        <label className="form-field__label"><Trans id="Group">Group</Trans></label>
        <GroupPicker
          slug={slug}
          groups={groups}
          current={form.groupId}
          onSelect={groupId => set({ groupId })}
          onCreated={onGroupCreated}
        />
      </div>
      <div className="form-field">
        <label className="form-field__label" htmlFor="commissioned-at"><Trans id="In service since">In service since</Trans></label>
        {/* "Set date" opens the form here. The form shows once loaded, too late for the browser to follow the hash itself. */}
        <input id="commissioned-at" type="date" autoFocus={window.location.hash === COMMISSIONED_AT_HASH} value={form.commissionedAt} onChange={e => set({ commissionedAt: e.target.value })} />
        <p className="form-field__hint">{commissionedAtHint()}</p>
      </div>
      <div className="form-field">
        <label className="form-field__label" htmlFor="decommissioned-at"><Trans id="Out of service since">Out of service since</Trans></label>
        {/* "Set it out of service" on the delete page opens the form here. */}
        <input
          id="decommissioned-at"
          type="date"
          autoFocus={window.location.hash === DECOMMISSIONED_AT_HASH}
          min={form.commissionedAt}
          max={today}
          value={form.decommissionedAt}
          onChange={e => set({ decommissionedAt: e.target.value })}
        />
        <p className="form-field__hint">{decommissionedAtHint()}</p>
        {decommissioningInvalid(form, today) && <p className="form-field__error"><Trans>Cannot be after today, nor before the in-service date.</Trans></p>}
      </div>
      <div className="toggle-row">
        <span className="toggle-row__label"><Trans id="It has an hour meter">It has an hour meter</Trans></span>
        <label className="toggle-switch">
          <input
            type="checkbox"
            aria-label={i18n._('It has an hour meter')}
            checked={form.tracksHours}
            onChange={() => set({ tracksHours: !form.tracksHours })}
          />
          <span className="toggle-slider"></span>
        </label>
      </div>
      {turningOn(form) && (
        <div className="form-field">
          <label className="form-field__label"><Trans id="Reading now">Reading now</Trans></label>
          <input
            type="number"
            aria-label={i18n._('Reading now')}
            min={String(form.minHours ?? 0)}
            value={form.hours == null ? '' : String(form.hours)}
            onChange={e => set({ hours: readingFromInput(e.target.value) })}
          />
          {hint && <p className="form-field__hint">{hint}</p>}
          {form.minHours == null && <p className="form-field__hint">{emptyReadingHint()}</p>}
        </div>
      )}
      <div className="form__actions">
        <a href={backHref} className="button button--secondary"><Trans id="Cancel">Cancel</Trans></a>
        <button className="button button--main" onClick={onSubmit} disabled={saving || photoBusy != null || !canSaveEdit(form, today)}>
          {saving ? i18n._('Saving...') : i18n._('Save')}
        </button>
      </div>
    </div>
  )
}

/**
 * Asked when the save turns the hour-meter on and a task has an hours
 * interval. A click anywhere in the overlay closes it, the
 * modal's own content included (the click bubbles up to the overlay).
 */
function ConfirmTracksModal({ onCancel, onEnable }: { onCancel: () => void, onEnable: () => void }) {
  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div className="modal">
        <h2 className="modal__title"><Trans>Follow the hour meter?</Trans></h2>
        <p className="confirm-text"><Trans>This equipment has tasks with hour-based intervals. Enabling hour meter tracking will link those intervals to the equipment's hour meter.</Trans></p>
        <div className="modal__actions">
          <button className="button button--secondary" onClick={onCancel}><Trans id="Cancel">Cancel</Trans></button>
          <button className="button button--main" onClick={onEnable}><Trans>Enable</Trans></button>
        </div>
      </div>
    </div>
  )
}

/**
 * Asked when the save turns the hour-meter off and a task has an hours
 * interval. A click anywhere in the overlay closes it, the modal's own
 * content included (the click bubbles up to the overlay): the hour-meter
 * stays on.
 */
function ConfirmTurnOffModal({ onCancel, onTurnOff }: { onCancel: () => void, onTurnOff: () => void }) {
  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div className="modal">
        <h2 className="modal__title"><Trans>Stop following the hour meter?</Trans></h2>
        <p className="confirm-text"><Trans>This equipment has tasks with hour-based intervals. Turning off hour meter tracking will stop those intervals from counting until it is turned back on.</Trans></p>
        <div className="modal__actions">
          <button className="button button--secondary" onClick={onCancel}><Trans id="Cancel">Cancel</Trans></button>
          <button className="button button--main" onClick={onTurnOff}><Trans>Turn off</Trans></button>
        </div>
      </div>
    </div>
  )
}
