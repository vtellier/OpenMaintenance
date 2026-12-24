import { useState } from 'react'
import type { MouseEvent } from 'react'
import { InterventionApi } from '@generated/api'
import type { Equipment } from '@generated/api/models/Equipment'
import type { Task } from '@generated/api/models/Task'
import { apiConfig } from '@/api/config'
import { ExpiryDateField } from '@/components/ExpiryDateField'
import { Photos } from '@/components/Photos'
import { today } from '@/lib/calendar-date'
import type { DecommissionableEquipment } from '@/lib/decommissioning'
import { readingFromInput } from '@/lib/hoursForm'
import {
  canSave, dateAfterToday, equipmentChoices, formTitle, hoursWarning, isExpiryTask, prefill, questionAfterSave, save, selectEquipment, showsHours, taskChoices, withExceptional,
} from '@/lib/interventionForm'
import type { InterventionFormSource, InterventionFormValues } from '@/lib/interventionForm'
import { counterHint } from '@/lib/meterReplacement'
import { taskName } from '@/lib/interventions'
import type { InterventionReading, ReadingQuestion } from '@/lib/readingDoubt'

const interventionApi = new InterventionApi(apiConfig)

export interface FullInterventionModalProps {
  /** The space the intervention is logged in. */
  slug: string
  /** What the form opens for: a new log, Done on a task row, an hour-meter replacement, or an intervention to edit. */
  source: InterventionFormSource
  equipments: (Pick<Equipment, 'id' | 'name' | 'tracksHours' | 'hours'> & DecommissionableEquipment)[]
  /** Every task the page has loaded; the Task picker offers the picked equipment's. */
  tasks: Pick<Task, 'id' | 'name' | 'equipmentId' | 'kind'>[]
  /** The interventions the page has loaded, to tell which counter a reading is on and whether an edit leaves the reading in doubt. */
  interventions: InterventionReading[]
  /** Hides the equipment picker: the form is opened from that equipment's page. */
  equipmentIdFixed?: number
  onClose: () => void
  /** Called once saved, with what to ask about the equipment's reading, if anything. */
  onSaved: (question: ReadingQuestion | null) => void | Promise<void>
}

/**
 * The full intervention form (log, Done and edit; doc/gui/interventions.md).
 * It prefills itself once, when it opens, from what it opens for and the
 * page's data then; data that arrives later updates its pickers but never
 * resets what the user typed (#73). It validates and saves through
 * lib/interventionForm.ts. The page renders it while open, closes it, and
 * reloads its data once it has saved.
 */
export function FullInterventionModal({ slug, source, equipments, tasks, interventions, equipmentIdFixed, onClose, onSaved }: FullInterventionModalProps) {
  const ctx = { equipments, tasks, interventions }
  const [form, setForm] = useState<InterventionFormValues>(() => prefill(source, ctx))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const set = (fields: Partial<InterventionFormValues>) => setForm({ ...form, ...fields })
  // The reading entered can be lower than the equipment's current one: the
  // save stays allowed, the warning under Hours just says what it does.
  const warning = hoursWarning(form, ctx)
  const { replacement } = form
  const hint = replacement ? null : counterHint(interventions, form.equipmentId, form.date)
  // What the photos belong to, for their alt text: the task's name, or the
  // label of a one-off repair or an hour-meter replacement.
  const photoOwnerName = form.taskId != null ? taskName(tasks, form.taskId) : form.exceptionalLabel.trim()

  function chooseEquipment(value: string) {
    const next = { ...form }
    selectEquipment(next, value ? parseInt(value, 10) : null, ctx)
    setForm(next)
  }

  async function onSave() {
    if (saving || !canSave(form, ctx)) return
    setSaving(true)
    setError(null)
    // From the reading and the interventions as they are before the save.
    const question = questionAfterSave(source, form, ctx)
    const failure = await save(form, ctx, slug, interventionApi)
    setSaving(false)
    if (failure) setError(failure)
    else await onSaved(question)
  }

  // Any overlay closes the form, the photo delete confirmation's included: a
  // click on it bubbles up to this one.
  function onOverlayClick(e: MouseEvent) {
    if ((e.target as HTMLElement).classList.contains('modal-overlay')) onClose()
  }

  return (
    <div className="modal-overlay" onClick={onOverlayClick}>
      <div className="modal">
        <h2 className="modal__title">{formTitle(form)}</h2>
        {error && <div className="flash flash--error">{error}</div>}

        {equipmentIdFixed == null && (
          <div className="form-field">
            <label className="form-field__label">Equipment *</label>
            <select aria-label="Equipment" value={form.equipmentId != null ? String(form.equipmentId) : ''} onChange={e => chooseEquipment(e.target.value)} disabled={replacement != null}>
              <option value="">-- Select equipment --</option>
              {equipmentChoices(equipments).map(eq => (
                <option key={eq.id} value={String(eq.id)}>{eq.label}</option>
              ))}
            </select>
          </div>
        )}

        <div className="form-field form-field--inline">
          <label className="form-field__checkbox-label">
            <input type="checkbox" checked={form.isExceptional} disabled={replacement != null} onChange={e => setForm(withExceptional(form, e.target.checked))} /> One-off repair
          </label>
          <span className="info-icon" data-tooltip="A one-off repair is not part of your maintenance program (e.g. replacing a broken part). It appears in the history but changes no due date.">ⓘ</span>
        </div>

        <div className="form-field">
          <label className="form-field__label">Task *</label>
          <select
            aria-label="Task"
            value={form.taskId != null ? String(form.taskId) : ''}
            onChange={e => set({ taskId: e.target.value ? parseInt(e.target.value, 10) : null })}
            disabled={form.isExceptional}
          >
            <option value="">-- Select task --</option>
            {taskChoices(form, tasks).map(t => (
              <option key={t.id} value={String(t.id)}>{t.name}</option>
            ))}
          </select>
        </div>

        {form.isExceptional && (
          <div className="form-field">
            <label className="form-field__label">What was fixed *</label>
            <input placeholder="e.g. Replaced broken impeller" value={form.exceptionalLabel} onChange={e => set({ exceptionalLabel: e.target.value })} />
          </div>
        )}

        <div className="form-field">
          <label className="form-field__label">Date *</label>
          <input type="date" aria-label="Date" max={today()} value={form.date} onChange={e => set({ date: e.target.value })} />
          {dateAfterToday(form) && <p className="form-field__error">Cannot be after today.</p>}
        </div>

        {showsHours(form, ctx) && (
          <div className="form-field">
            <label className="form-field__label">{replacement ? 'Old counter\'s last reading *' : 'Hours'}</label>
            <input
              type="number"
              min="0"
              aria-label={replacement ? 'Old counter\'s last reading' : 'Hours'}
              value={form.hours == null ? '' : String(form.hours)}
              onChange={e => set({ hours: readingFromInput(e.target.value) })}
            />
            {hint && <p className="form-field__hint">{hint}</p>}
            {warning && <p className="form-field__warning" role="alert">{warning}</p>}
          </div>
        )}

        {replacement && (
          <div className="form-field">
            <label className="form-field__label">New counter&apos;s first reading *</label>
            <input
              type="number"
              min="0"
              aria-label="New counter's first reading"
              value={replacement.meterStart == null ? '' : String(replacement.meterStart)}
              onChange={e => set({ replacement: { meterStart: readingFromInput(e.target.value) } })}
            />
            <p className="form-field__hint">What the new or reset counter showed when it started, usually 0.</p>
          </div>
        )}

        {isExpiryTask(form, ctx) && <ExpiryDateField value={form.expiryDate} onChange={expiryDate => set({ expiryDate })} />}

        <div className="form-field">
          <label className="form-field__label">Place</label>
          <input placeholder="e.g. Marina X, Home garage" aria-label="Place" value={form.location} onChange={e => set({ location: e.target.value })} />
        </div>

        <div className="form-field">
          <label className="form-field__label">Done by</label>
          <input placeholder="e.g. Self, Garage du Port" value={form.performedBy} onChange={e => set({ performedBy: e.target.value })} />
        </div>

        <div className="form-field">
          <label className="form-field__label">Comment</label>
          <textarea placeholder="Optional notes" value={form.comments} onChange={e => set({ comments: e.target.value })}></textarea>
        </div>

        {/* Photos attach to a saved intervention only: they need its id. */}
        {form.editId != null
          ? <Photos owner="intervention" ownerId={form.editId} ownerName={photoOwnerName} equipmentId={form.equipmentId ?? undefined} />
          : <p className="photo-hint">Save the job to attach photos.</p>}

        <div className="modal__actions">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn--accent" onClick={onSave} disabled={saving || !canSave(form, ctx)}>
            {saving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}
