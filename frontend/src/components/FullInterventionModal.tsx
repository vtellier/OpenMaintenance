import { i18n } from '@lingui/core'
import { Trans } from '@lingui/react/macro'
import { useState } from 'react'
import { EquipmentApi, InterventionApi } from '@generated/api'
import type { Equipment } from '@generated/api/models/Equipment'
import type { Task } from '@generated/api/models/Task'
import { apiConfig, saveStepConfig } from '@/api/config'
import { ExpiryDateField } from '@/components/ExpiryDateField'
import { FormDialog } from '@/components/FormDialog'
import { ReadingNote } from '@/components/ReadingNote'
import { today } from '@/lib/calendar-date'
import type { DecommissionableEquipment } from '@/lib/decommissioning'
import { readingFromInput } from '@/lib/hoursForm'
import {
  canSave, dateAfterToday, equipmentChoices, formTitle, hoursFieldLabel, hoursLabel, hoursWarning, isExpiryTask, prefill, questionAfterSave, readingFieldsOf, readingHint, save, selectEquipment, showsHours, taskChoices, whatWasDoneMode, whatWasDoneText, withExceptional, withReadingNow,
} from '@/lib/interventionForm'
import type { InterventionFormSource, InterventionFormValues } from '@/lib/interventionForm'
import { counterHint } from '@/lib/meterReplacement'
import { changedNotes, checkReadings, withReadings } from '@/lib/readingChanged'
import type { ReadingNow } from '@/lib/readingChanged'
import type { InterventionReading, ReadingQuestion } from '@/lib/readingDoubt'

const interventionApi = new InterventionApi(apiConfig)
// The read before the save is a step of it: a 401 fails it instead of leaving the page.
const stepEquipmentApi = new EquipmentApi(saveStepConfig)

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
 * The full intervention form (log, Done and edit; doc/gui/interventions.md),
 * the shared form of the new look (FormDialog: a dialog on a computer, a
 * full-screen sheet on a phone, Save always in view; closing with changes
 * asks "Leave without saving?"; Escape closes).
 * It prefills itself once, when it opens, from what it opens for and the
 * page's data then; data that arrives later updates its pickers but never
 * resets what the user typed (#73). It validates and saves through
 * lib/interventionForm.ts. The page renders it while open, closes it, and
 * reloads its data once it has saved.
 *
 * What was done follows whatWasDoneMode: the pickers of a new log or a task
 * marked done, the text of an edit with Change to pick another task, another
 * equipment or a one-off repair instead, or the fixed text of an hour-meter
 * replacement, which cannot move. Photos are added on the job's past-work
 * page, not in the form.
 *
 * An equipment's current reading that the form put in the field and the user
 * left is read again before the save: when it changed elsewhere, nothing is
 * saved and the field takes the new one (doc/gui/interventions.md, "A reading
 * that changed elsewhere").
 */
export function FullInterventionModal({ slug, source, equipments, tasks, interventions, equipmentIdFixed, onClose, onSaved }: FullInterventionModalProps) {
  // The readings read again, when one had changed elsewhere, over the page's.
  const [readNow, setReadNow] = useState<Record<number, ReadingNow>>({})
  const ctx = { equipments: withReadings(equipments, readNow), tasks, interventions }
  // The values the form opened with: FormDialog asks before leaving when the
  // current ones differ from these.
  const [initialValues, setInitialValues] = useState<InterventionFormValues>(() => prefill(source, ctx))
  const [form, setForm] = useState<InterventionFormValues>(initialValues)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [readingNote, setReadingNote] = useState<string | null>(null)
  // On an edit, what was done shows as text until Change reveals the pickers.
  const [changing, setChanging] = useState(false)

  const set = (fields: Partial<InterventionFormValues>) => setForm({ ...form, ...fields })
  // The reading entered can be lower than the equipment's current one: the
  // save stays allowed, the warning under Hours just says what it does.
  const warning = hoursWarning(form, ctx)
  const { replacement } = form
  const hint = replacement ? null : counterHint(interventions, form.equipmentId, form.date)
  // The reading field holds today's reading, untouched, on a past date.
  const past = readingHint(form)
  const mode = whatWasDoneMode(form)
  // The pickers show on a new log or a task marked done, and on an edit once
  // Change is asked for; never on an hour-meter replacement (mode 'fixed').
  const pickers = mode === 'pickers' || changing

  function chooseEquipment(value: string) {
    const next = { ...form }
    selectEquipment(next, value ? parseInt(value, 10) : null, ctx)
    setForm(next)
    setReadingNote(null)
  }

  async function onSave() {
    if (saving || !canSave(form, ctx)) return
    setSaving(true)
    setError(null)
    setReadingNote(null)
    const check = await checkReadings(readingFieldsOf(form), stepEquipmentApi)
    if (check.kind === 'failed') {
      setError(check.reason)
      setSaving(false)
      return
    }
    const [changed] = check.changed
    if (changed !== undefined) {
      const { hours } = check.readings[changed]
      setReadNow(now => ({ ...now, ...check.readings }))
      // In the values the form opened with too, when it opened with that
      // reading: nothing was typed in the field.
      setInitialValues(values => (values.hoursCurrent && values.equipmentId === changed ? withReadingNow(values, hours) : values))
      setForm(withReadingNow(form, hours))
      setReadingNote(changedNotes(check.changed, check.readings, 'form')[changed])
      setSaving(false)
      return
    }
    // From the reading and the interventions as they are before the save.
    const question = questionAfterSave(source, form, ctx)
    const failure = await save(form, ctx, slug, interventionApi)
    setSaving(false)
    if (failure) setError(failure)
    else await onSaved(question)
  }

  return (
    <FormDialog
      title={formTitle(form)}
      initialValues={initialValues}
      values={form}
      saveLabel={i18n._('Save')}
      saveDisabled={!canSave(form, ctx)}
      saving={saving}
      onSave={() => { void onSave() }}
      onClose={onClose}
    >
      {error && <div className="flash flash--error">{error}</div>}

      {mode !== 'pickers' && (
        <div className="form-field">
          <span className="form-field__label"><Trans>What was done</Trans></span>
          <p className="form-field__text">{whatWasDoneText(form, ctx)}</p>
          {mode === 'changeable' && !changing && (
            <button type="button" className="button button--secondary" onClick={() => setChanging(true)}><Trans id="Change">Change</Trans></button>
          )}
        </div>
      )}

      {pickers && (
        <>
          {equipmentIdFixed == null && (
            <div className="form-field">
              <label className="form-field__label"><Trans>Equipment *</Trans></label>
              <select aria-label={i18n._('Equipment')} value={form.equipmentId != null ? String(form.equipmentId) : ''} onChange={e => chooseEquipment(e.target.value)}>
                <option value=""><Trans>-- Select equipment --</Trans></option>
                {equipmentChoices(equipments).map(eq => (
                  <option key={eq.id} value={String(eq.id)}>{eq.label}</option>
                ))}
              </select>
            </div>
          )}

          <div className="form-field form-field--inline">
            <label className="form-field__checkbox-label">
              <input type="checkbox" checked={form.isExceptional} onChange={e => setForm(withExceptional(form, e.target.checked))} /> <Trans>One-off repair</Trans>
            </label>
            <span className="info-icon" data-tooltip={i18n._('A one-off repair is not part of your maintenance program (e.g. replacing a broken part). It appears in the history but changes no due date.')}>ⓘ</span>
          </div>

          <div className="form-field">
            <label className="form-field__label"><Trans>Task *</Trans></label>
            <select
              aria-label={i18n._('Task')}
              value={form.taskId != null ? String(form.taskId) : ''}
              onChange={e => set({ taskId: e.target.value ? parseInt(e.target.value, 10) : null })}
              disabled={form.isExceptional}
            >
              <option value=""><Trans>-- Select task --</Trans></option>
              {taskChoices(form, tasks).map(t => (
                <option key={t.id} value={String(t.id)}>{t.name}</option>
              ))}
            </select>
          </div>
        </>
      )}

      {form.isExceptional && (
        <div className="form-field">
          <label className="form-field__label"><Trans>What was fixed *</Trans></label>
          <input placeholder={i18n._('e.g. Replaced broken impeller')} aria-label={i18n._('What was fixed')} value={form.exceptionalLabel} onChange={e => set({ exceptionalLabel: e.target.value })} />
        </div>
      )}

      <div className="form-field">
        <label className="form-field__label"><Trans>Date *</Trans></label>
        <input type="date" aria-label={i18n._('Date')} max={today()} value={form.date} onChange={e => set({ date: e.target.value })} />
        {dateAfterToday(form) && <p className="form-field__error"><Trans>Cannot be after today.</Trans></p>}
      </div>

      {showsHours(form, ctx) && (
        <div className="form-field">
          <label className="form-field__label">{hoursFieldLabel(form)}</label>
          <input
            type="number"
            min="0"
            aria-label={hoursLabel(form)}
            value={form.hours == null ? '' : String(form.hours)}
            onChange={e => set({ hours: readingFromInput(e.target.value), hoursCurrent: false })}
          />
          {hint && <p className="form-field__hint">{hint}</p>}
          {past && <p className="form-field__hint">{past}</p>}
          {warning && <p className="form-field__warning" role="alert">{warning}</p>}
          {readingNote !== null && <ReadingNote text={readingNote} />}
        </div>
      )}

      {replacement && (
        <div className="form-field">
          <label className="form-field__label"><Trans>New counter's first reading *</Trans></label>
          <input
            type="number"
            min="0"
            aria-label={i18n._("New counter's first reading")}
            value={replacement.meterStart == null ? '' : String(replacement.meterStart)}
            onChange={e => set({ replacement: { meterStart: readingFromInput(e.target.value) } })}
          />
          <p className="form-field__hint"><Trans>What the new or reset counter showed when it started, usually 0.</Trans></p>
        </div>
      )}

      {isExpiryTask(form, ctx) && <ExpiryDateField value={form.expiryDate} onChange={expiryDate => set({ expiryDate })} />}

      <div className="form-field">
        <label className="form-field__label"><Trans id="Place">Place</Trans></label>
        <input placeholder={i18n._('e.g. Marina X, Home garage')} aria-label={i18n._('Place')} value={form.location} onChange={e => set({ location: e.target.value })} />
      </div>

      <div className="form-field">
        <label className="form-field__label"><Trans id="Done by">Done by</Trans></label>
        <input placeholder={i18n._('e.g. Self, Garage du Port')} value={form.performedBy} onChange={e => set({ performedBy: e.target.value })} />
      </div>

      <div className="form-field">
        <label className="form-field__label"><Trans id="Comment">Comment</Trans></label>
        <textarea placeholder={i18n._('Optional notes')} value={form.comments} onChange={e => set({ comments: e.target.value })}></textarea>
      </div>

      {/* Photos are added on the job's past-work page, not in the form. */}
      {form.editId == null && <p className="photo-hint"><Trans>Save the job to attach photos.</Trans></p>}
    </FormDialog>
  )
}
