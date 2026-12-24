import { useState } from 'react'
import { TaskApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import {
  asksCurrentExpiryDate, canSaveTask, howOftenText, intervalError, newTaskForm, saveTask, taskFormOf, taskFormTitle, taskKindText,
} from '@/lib/taskForm'
import type { TaskFormValues } from '@/lib/taskForm'
import type { TaskRow } from '@/lib/rows'
import { spacePath } from '@/lib/spaceAddress'

const taskApi = new TaskApi(apiConfig)

interface TaskFormModalProps {
  slug: string
  equipmentId: number
  /** The task to edit; none for Add task. */
  task?: TaskRow
  /** Whether the task has an intervention: an expiry task's form then no longer asks for its current expiry date. */
  hasIntervention: boolean
  /** Opens with the focus on Expiry date printed on it ("Set expiry date"). */
  atExpiryDate?: boolean
  /** The hours interval shows only on an equipment that tracks hours. */
  tracksHours: boolean
  onClose: () => void | Promise<void>
  /** Called once an edit is saved; the page closes the form and reloads. A new task opens its page instead. */
  onSaved: () => void | Promise<void>
}

/**
 * Add task and Edit task (doc/gui/tasks.md, "Task form"). A new task's form
 * is titled "New task in the program" and offers the kind ("When is it
 * due?"); Edit task shows it as text, since it cannot change. The form starts
 * from the task, or empty, each time it opens: its state is its own, dropped
 * when it closes. It saves through saveTask, and stays open with the reason
 * when the save fails. Saving a new task opens its page, where its photos
 * are added; an edit stays and reloads.
 */
export function TaskFormModal({ slug, equipmentId, task, hasIntervention, atExpiryDate = false, tracksHours, onClose, onSaved }: TaskFormModalProps) {
  const isNew = task == null
  const title = taskFormTitle(isNew)
  const [form, setForm] = useState<TaskFormValues>(() => (task ? taskFormOf(task) : newTaskForm()))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const set = (fields: Partial<TaskFormValues>) => setForm({ ...form, ...fields })
  const hoursError = intervalError(form.hoursInterval)
  const monthsError = intervalError(form.monthsInterval)

  async function onSave() {
    if (saving || !canSaveTask(form, tracksHours)) return
    setSaving(true)
    setError(null)
    const result = await saveTask(form, { equipmentId, taskId: task?.id ?? null, tracksHours }, slug, taskApi)
    if (result.failure !== null) {
      setError(result.failure)
      setSaving(false)
      return
    }
    // A new task opens its page; an edit stays and reloads.
    if (result.newTaskId != null) {
      window.location.href = spacePath(slug, '/tasks/' + result.newTaskId)
      return
    }
    await onSaved()
  }

  return (
    <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <h2 className="modal__title">{title}</h2>
        {isNew && <p className="form-field__hint">Copy it from the maintenance schedule in the manual.</p>}
        {error && <div className="flash flash--error">{error}</div>}
        {isNew
          ? (
            <fieldset className="form-field form-field--inline task-kind">
              <legend className="form-field__label">When is it due?</legend>
              <label className="form-field__checkbox-label">
                <input type="radio" name="task-kind" value="interval" checked={form.kind === 'interval'} onChange={() => set({ kind: 'interval' })} /> After a time or a number of hours
              </label>
              <label className="form-field__checkbox-label">
                <input type="radio" name="task-kind" value="expiry" checked={form.kind === 'expiry'} onChange={() => set({ kind: 'expiry' })} /> On the date printed on it
              </label>
            </fieldset>
          )
          : <p className="form-field__hint">{taskKindText(form.kind)}</p>}
        <div className="form-field">
          <label className="form-field__label" htmlFor="task-name">Name *</label>
          <input id="task-name" placeholder="e.g. Oil change" value={form.name} onChange={e => set({ name: e.target.value })} />
        </div>
        <div className="form-field">
          <label className="form-field__label" htmlFor="task-description">What to do</label>
          <textarea id="task-description" placeholder="Optional" value={form.description} onChange={e => set({ description: e.target.value })}></textarea>
        </div>
        {form.kind !== 'expiry' && (
          <div>
            <p className="form-field__hint">{howOftenText(tracksHours)}</p>
            <div className="form-field">
              <label className="form-field__label" htmlFor="task-months-interval">Every, in months</label>
              <input
                id="task-months-interval"
                type="number"
                min="1"
                placeholder="e.g. 6"
                value={form.monthsInterval}
                onChange={e => set({ monthsInterval: e.target.value })}
                aria-invalid={monthsError ? 'true' : undefined}
                aria-describedby={monthsError ? 'task-months-interval-error' : undefined}
              />
              {monthsError && <p className="form-field__error" id="task-months-interval-error">{monthsError}</p>}
            </div>
            {tracksHours && (
              <div className="form-field">
                <label className="form-field__label" htmlFor="task-hours-interval">Or every, in hours</label>
                <input
                  id="task-hours-interval"
                  type="number"
                  min="1"
                  placeholder="e.g. 100"
                  value={form.hoursInterval}
                  onChange={e => set({ hoursInterval: e.target.value })}
                  aria-invalid={hoursError ? 'true' : undefined}
                  aria-describedby={hoursError ? 'task-hours-interval-error' : undefined}
                />
                {hoursError && <p className="form-field__error" id="task-hours-interval-error">{hoursError}</p>}
              </div>
            )}
          </div>
        )}
        {asksCurrentExpiryDate(form, hasIntervention) && (
          <div className="form-field">
            <label className="form-field__label" htmlFor="task-expiry-date">Expiry date printed on it</label>
            <input id="task-expiry-date" type="date" autoFocus={atExpiryDate} value={form.currentExpiryDate} onChange={e => set({ currentExpiryDate: e.target.value })} />
            <p className="form-field__hint">Leave empty if you don't know it yet. The app will remind you to give it.</p>
          </div>
        )}
        <div className="modal__actions">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn--accent" onClick={onSave} disabled={saving || !canSaveTask(form, tracksHours)}>
            {saving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}
