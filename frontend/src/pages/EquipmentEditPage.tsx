import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { EquipmentApi, GroupApi, TaskApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { GroupPicker } from '@/components/GroupPicker'
import { IconPicker } from '@/components/IconPicker'
import { today } from '@/lib/calendar-date'
import type { CalendarDate } from '@/lib/calendar-date'
import { equipmentLoadError } from '@/lib/equipmentDetail'
import { canSaveEdit, decommissioningInvalid, editFormOf, EMPTY_READING_HINT, lastReadingHint, saveEdit, turningOn } from '@/lib/equipmentForm'
import type { EquipmentEditValues } from '@/lib/equipmentForm'
import { readingFromInput } from '@/lib/hoursForm'
import { COMMISSIONED_AT_HASH } from '@/lib/incomplete'
import { toEquipmentRow, toGroupRow } from '@/lib/rows'
import type { GroupRow } from '@/lib/rows'
import { spacePath } from '@/lib/spaceAddress'

const equipmentApi = new EquipmentApi(apiConfig)
const taskApi = new TaskApi(apiConfig)
const groupApi = new GroupApi(apiConfig)

/**
 * Edit equipment: its fields, its group, its decommissioning date and its
 * hour-meter, which asks for a reading only while turning it on
 * (doc/gui/equipments.md).
 */
export function EquipmentEditPage({ slug, equipmentId }: { slug: string; equipmentId: number }) {
  const backHref = spacePath(slug, '/equipments/' + equipmentId)
  // Null until the equipment has loaded.
  const [form, setForm] = useState<EquipmentEditValues | null>(null)
  const [groups, setGroups] = useState<GroupRow[]>([])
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
        if (signal.aborted) return
        setGroups(loadedGroups.map(toGroupRow))
        setForm(editFormOf(toEquipmentRow(equipment)))
      } catch (err: unknown) {
        if (signal.aborted) return
        setError(equipmentLoadError(err))
      }
      setLoaded(true)
    }
    load()
    return () => controller.abort()
  }, [slug, equipmentId])

  const todayDate = today()

  // confirmed: the user has confirmed turning the hour-meter on or off.
  async function onSubmit(confirmed: boolean) {
    if (saving || !form || !canSaveEdit(form, todayDate)) return
    setSaving(true)
    setError(null)
    const result = await saveEdit(form, equipmentId, { equipments: equipmentApi, tasks: taskApi }, confirmed)
    if ('saved' in result) {
      window.location.href = backHref
      return
    }
    if ('needsConfirmation' in result) setShowConfirmTracks(true)
    else setError(result.error)
    setSaving(false)
  }

  let content: ReactNode
  if (!loaded) content = <p className="page__empty">Loading...</p>
  else if (!form || (error && !form.name)) content = <div className="flash flash--error">{error}</div>
  else {
    content = (
      <>
        <h1>Edit equipment</h1>

        {error && <div className="flash flash--error">{error}</div>}

        <EditForm
          slug={slug}
          form={form}
          groups={groups}
          today={todayDate}
          backHref={backHref}
          saving={saving}
          onChange={setForm}
          onGroupCreated={g => setGroups(gs => [...gs, g])}
          onSubmit={() => onSubmit(false)}
        />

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
      <a href={backHref} className="back-link">&larr; Back</a>
      {content}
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
  onChange: (form: EquipmentEditValues) => void
  onGroupCreated: (group: GroupRow) => void
  onSubmit: () => void
}

/** The edit form's fields and its Cancel and Save buttons. */
function EditForm({ slug, form, groups, today, backHref, saving, onChange, onGroupCreated, onSubmit }: EditFormProps) {
  const set = (fields: Partial<EquipmentEditValues>) => onChange({ ...form, ...fields })
  const hint = lastReadingHint(form)

  return (
    <div className="form-page">
      <div className="form-field">
        <label className="form-field__label">Name *</label>
        <input placeholder="e.g. Main Engine" value={form.name} onChange={e => set({ name: e.target.value })} />
      </div>
      <div className="form-field">
        <label className="form-field__label">Description</label>
        <textarea placeholder="Optional description" value={form.description} onChange={e => set({ description: e.target.value })}></textarea>
      </div>
      <div className="form-field">
        <label className="form-field__label">Icon</label>
        <IconPicker current={form.icon} onSelect={icon => set({ icon })} />
        <p className="form-field__hint">Shown in lists and the dashboard. Defaults to 🔧.</p>
      </div>
      <div className="form-field">
        <label className="form-field__label">Group</label>
        <GroupPicker
          slug={slug}
          groups={groups}
          current={form.groupId}
          onSelect={groupId => set({ groupId })}
          onCreated={onGroupCreated}
        />
      </div>
      <div className="form-field">
        <label className="form-field__label" htmlFor="commissioned-at">Date of commissioning</label>
        {/* "Set date" opens the form here. The form shows once loaded, too late for the browser to follow the hash itself. */}
        <input id="commissioned-at" type="date" autoFocus={window.location.hash === COMMISSIONED_AT_HASH} value={form.commissionedAt} onChange={e => set({ commissionedAt: e.target.value })} />
      </div>
      <div className="form-field">
        <label className="form-field__label" htmlFor="decommissioned-at">Decommissioned on</label>
        <input
          id="decommissioned-at"
          type="date"
          min={form.commissionedAt}
          max={today}
          value={form.decommissionedAt}
          onChange={e => set({ decommissionedAt: e.target.value })}
        />
        <p className="form-field__hint">Set when the equipment leaves service. Its tasks are no longer due; its history is kept.</p>
        {decommissioningInvalid(form, today) && <p className="form-field__error">Cannot be after today, nor before the date of commissioning.</p>}
      </div>
      <div className="toggle-row">
        <span className="toggle-row__label">This equipment has an hour-meter</span>
        <label className="toggle-switch">
          <input
            type="checkbox"
            aria-label="This equipment has an hour-meter"
            checked={form.tracksHours}
            onChange={() => set({ tracksHours: !form.tracksHours })}
          />
          <span className="toggle-slider"></span>
        </label>
      </div>
      {turningOn(form) && (
        <div className="form-field">
          <label className="form-field__label">Current hours</label>
          <input
            type="number"
            aria-label="Current hours"
            min={String(form.minHours ?? 0)}
            value={form.hours == null ? '' : String(form.hours)}
            onChange={e => set({ hours: readingFromInput(e.target.value) })}
          />
          {hint && <p className="form-field__hint">{hint}</p>}
          {form.minHours == null && <p className="form-field__hint">{EMPTY_READING_HINT}</p>}
        </div>
      )}
      <div className="form__actions">
        <a href={backHref} className="btn">Cancel</a>
        <button className="btn btn--accent" onClick={onSubmit} disabled={saving || !canSaveEdit(form, today)}>
          {saving ? 'Saving...' : 'Save'}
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
        <h2 className="modal__title">Enable hour-meter tracking?</h2>
        <p className="confirm-text">This equipment has tasks with hour-based intervals. Enabling hour-meter tracking will link those intervals to the equipment's hour-meter.</p>
        <div className="modal__actions">
          <button className="btn" onClick={onCancel}>Cancel</button>
          <button className="btn btn--accent" onClick={onEnable}>Enable</button>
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
        <h2 className="modal__title">Turn off hour-meter tracking?</h2>
        <p className="confirm-text">This equipment has tasks with hour-based intervals. Turning off hour-meter tracking will stop those intervals from counting until it is turned back on.</p>
        <div className="modal__actions">
          <button className="btn" onClick={onCancel}>Cancel</button>
          <button className="btn btn--accent" onClick={onTurnOff}>Turn off</button>
        </div>
      </div>
    </div>
  )
}
