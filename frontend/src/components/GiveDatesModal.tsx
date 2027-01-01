import { i18n } from '@lingui/core'
import { useState } from 'react'
import { EquipmentApi, InterventionApi, TaskApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { FormDialog } from '@/components/FormDialog'
import { today } from '@/lib/calendar-date'
import {
  asksMeterNow, atHoursLacksDate, atHoursNeedsDate, canSaveGiveDates,
  completedTasks, giveDatesHint, giveDatesTitle, neverDoneHref, neverDoneLabel, neverDoneLinkText, newGiveDatesForm, saveGivenDates, taskDateFields,
} from '@/lib/giveDates'
import type { FilledValue, GiveDatesApi, GiveDatesFailure, GiveDatesValues } from '@/lib/giveDates'
import { keepOnlyFailed } from '@/lib/keepOnlyFailed'
import type { EquipmentRow, TaskRow } from '@/lib/rows'

const taskApi = new TaskApi(apiConfig)
const equipmentApi = new EquipmentApi(apiConfig)
const interventionApi = new InterventionApi(apiConfig)

const giveDatesApi: GiveDatesApi = {
  createIntervention: req => interventionApi.createIntervention(req),
  updateTask: req => taskApi.updateTask(req),
  updateEquipmentHours: req => equipmentApi.updateEquipmentHours(req),
}

interface GiveDatesModalProps {
  slug: string
  /** The incomplete tasks the form is opened with: one from a task page, all of the space's from Home. */
  tasks: TaskRow[]
  /** Their equipments, for the fields that depend on the hour-meter and the reading. */
  equipments: EquipmentRow[]
  onClose: () => void
  /**
   * Called once every given value is saved, with how many tasks became
   * complete over the form's saves: the page closes the form, shows the
   * message and reloads.
   */
  onSaved: (completed: number) => void | Promise<void>
}

/**
 * The Give the missing dates form (doc/gui/tasks.md, "Give the missing
 * dates"): one form for every incomplete task it is opened with, each value
 * saved on its own. Its state is its own, dropped when it closes. A refused
 * value keeps the form open with the server's reason beside it, and the
 * others are saved.
 */
export function GiveDatesModal({ slug, tasks, equipments, onClose, onSaved }: GiveDatesModalProps) {
  const [form, setForm] = useState<GiveDatesValues>(() => newGiveDatesForm())
  const [saving, setSaving] = useState(false)
  const [failures, setFailures] = useState<GiveDatesFailure[]>([])
  // The values saved over the form's saves, to count the tasks that became complete.
  const [filled, setFilled] = useState<FilledValue[]>([])

  const now = today()
  const title = giveDatesTitle(tasks)
  const several = tasks.length > 1
  const meterEquipments = equipments.filter(eq => eq.id != null && asksMeterNow(tasks, eq.id))
  const severalMeters = meterEquipments.length > 1

  const setLastDone = (taskId: number, value: string) => setForm(f => ({ ...f, lastDone: { ...f.lastDone, [taskId]: value } }))
  const setAtHours = (taskId: number, value: string) => setForm(f => ({ ...f, atHours: { ...f.atHours, [taskId]: value } }))
  const setExpiryDate = (taskId: number, value: string) => setForm(f => ({ ...f, expiryDate: { ...f.expiryDate, [taskId]: value } }))
  const setMeterNow = (equipmentId: number, value: string) => setForm(f => ({ ...f, meterNow: { ...f.meterNow, [equipmentId]: value } }))

  const taskFailure = (taskId: number) => failures.find(f => f.kind === 'task' && f.taskId === taskId)?.reason
  const equipmentFailure = (equipmentId: number) => failures.find(f => f.kind === 'equipment' && f.equipmentId === equipmentId)?.reason

  async function onSave() {
    if (saving || !canSaveGiveDates(form, tasks, equipments, now)) return
    setSaving(true)
    setFailures([])
    const result = await saveGivenDates(form, tasks, equipments, slug, giveDatesApi)
    const all = [...filled, ...result.filled]
    if (result.failures.length === 0) {
      await onSaved(completedTasks(tasks, all))
      return
    }
    setFilled(all)
    setFailures(result.failures)
    // The values saved are cleared, so a second Save does not save them
    // again. What is left was refused: it differs from the empty form, so
    // closing still asks.
    const failedTasks = new Set(result.failures.filter(f => f.kind === 'task').map(f => f.taskId))
    const failedEquipments = new Set(result.failures.filter(f => f.kind === 'equipment').map(f => f.equipmentId))
    const kept = keepOnlyFailed(form, {
      lastDone: failedTasks, atHours: failedTasks, expiryDate: failedTasks, meterNow: failedEquipments,
    })
    setForm(kept)
    setSaving(false)
  }

  // Closing after a partly refused save reports what was saved and reloads
  // the page, as a save that went through does; with nothing saved yet, the
  // form simply closes.
  function dismiss() {
    if (filled.length === 0) {
      onClose()
      return
    }
    void onSaved(completedTasks(tasks, filled))
  }

  return (
    <FormDialog
      title={title}
      initialValues={newGiveDatesForm()}
      values={form}
      saveLabel={i18n._('Save')}
      saveDisabled={!canSaveGiveDates(form, tasks, equipments, now)}
      onSave={onSave}
      saving={saving}
      onClose={dismiss}
    >
      <p className="form-field__hint">{giveDatesHint()}</p>
      {tasks.map(task => {
        if (task.id == null) return null
        const taskId = task.id
        const eq = equipments.find(e => e.id === task.equipmentId)
        const fields = taskDateFields(task, eq)
        const failure = taskFailure(taskId)
        return (
          <div key={taskId}>
            {several && (
              <>
                <h3>{task.name}</h3>
                <p className="form-field__hint">{eq?.name}</p>
              </>
            )}
            {failure && <div className="flash flash--error">{failure}</div>}
            {fields.lastDone && task.equipmentId != null && (
              <div className="form-field">
                <label className="form-field__label" htmlFor={`last-done-${taskId}`}>{i18n._('Last done')}</label>
                <input
                  id={`last-done-${taskId}`}
                  type="date"
                  max={now}
                  value={form.lastDone[taskId] ?? ''}
                  onChange={e => setLastDone(taskId, e.target.value)}
                />
                <p className="form-field__hint">
                  {neverDoneLabel()}{' '}
                  <a href={neverDoneHref(slug, task.equipmentId)}>{neverDoneLinkText()}</a>
                </p>
              </div>
            )}
            {fields.atHours && (
              <div className="form-field">
                <label className="form-field__label" htmlFor={`at-hours-${taskId}`}>{i18n._('At how many hours')}</label>
                <input
                  id={`at-hours-${taskId}`}
                  type="number"
                  min={0}
                  step="any"
                  value={form.atHours[taskId] ?? ''}
                  onChange={e => setAtHours(taskId, e.target.value)}
                />
                {atHoursLacksDate(form, taskId) && <p className="form-field__error">{atHoursNeedsDate()}</p>}
              </div>
            )}
            {fields.expiryDate && (
              <div className="form-field">
                <label className="form-field__label" htmlFor={`expiry-date-${taskId}`}>{i18n._('Expiry date printed on it')}</label>
                <input
                  id={`expiry-date-${taskId}`}
                  type="date"
                  value={form.expiryDate[taskId] ?? ''}
                  onChange={e => setExpiryDate(taskId, e.target.value)}
                />
              </div>
            )}
          </div>
        )
      })}
      {meterEquipments.map(eq => {
        if (eq.id == null) return null
        const equipmentId = eq.id
        const failure = equipmentFailure(equipmentId)
        return (
          <div className="form-field" key={equipmentId}>
            <label className="form-field__label" htmlFor={`meter-now-${equipmentId}`}>
              {severalMeters ? i18n._('Hour meter now ({name})', { name: eq.name ?? '' }) : i18n._('Hour meter now')}
            </label>
            <input
              id={`meter-now-${equipmentId}`}
              type="number"
              min={0}
              step="any"
              value={form.meterNow[equipmentId] ?? ''}
              onChange={e => setMeterNow(equipmentId, e.target.value)}
            />
            {failure && <div className="flash flash--error">{failure}</div>}
          </div>
        )
      })}
    </FormDialog>
  )
}
