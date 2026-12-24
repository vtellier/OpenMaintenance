import { useState } from 'react'
import { TaskApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { Photos } from '@/components/Photos'
import {
  asksCurrentExpiryDate, canSaveTask, intervalError, newTaskForm, saveTask, taskFormOf, taskKindText,
} from '@/lib/taskForm'
import type { TaskFormValues } from '@/lib/taskForm'
import type { TaskRow } from '@/lib/rows'

const taskApi = new TaskApi(apiConfig)

interface TaskFormModalProps {
  slug: string
  equipmentId: number
  /** The task to edit; none for Add task. */
  task?: TaskRow
  /** Whether the task has an intervention: an expiry task's form then no longer asks for its current expiry date. */
  hasIntervention: boolean
  /** Opens with the focus on Current expiry date ("Set expiry date"). */
  atExpiryDate?: boolean
  /** The hours interval shows only on an equipment that tracks hours. */
  tracksHours: boolean
  onClose: () => void | Promise<void>
  /** Called once saved; the page closes the form and reloads. */
  onSaved: () => void | Promise<void>
}

/**
 * Add task and Edit task (doc/gui/tasks.md, "Task form"). Add task offers the
 * kind; Edit task shows it as text, since it cannot change. The form starts
 * from the task, or empty, each time it opens: its state is
 * its own, dropped when it closes. It saves through saveTask, and stays open
 * with the reason when the save fails.
 */
export function TaskFormModal({ slug, equipmentId, task, hasIntervention, atExpiryDate = false, tracksHours, onClose, onSaved }: TaskFormModalProps) {
  const isNew = task == null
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
    const failure = await saveTask(form, { equipmentId, taskId: task?.id ?? null, tracksHours }, slug, taskApi)
    if (failure !== null) {
      setError(failure)
      setSaving(false)
      return
    }
    await onSaved()
  }

  return (
    <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={isNew ? 'Add task' : 'Edit task'}>
        <h2 className="modal__title">{isNew ? 'Add task' : 'Edit task'}</h2>
        {error && <div className="flash flash--error">{error}</div>}
        <div className="form-field">
          <label className="form-field__label">Name *</label>
          <input placeholder="e.g. Oil change" value={form.name} onChange={e => set({ name: e.target.value })} />
        </div>
        <div className="form-field">
          <label className="form-field__label">What to do</label>
          <textarea placeholder="Optional" value={form.description} onChange={e => set({ description: e.target.value })}></textarea>
        </div>
        {isNew
          ? (
            <fieldset className="form-field form-field--inline task-kind">
              <legend className="form-field__label">Kind</legend>
              <label className="form-field__checkbox-label">
                <input type="radio" name="task-kind" value="interval" checked={form.kind === 'interval'} onChange={() => set({ kind: 'interval' })} /> Interval
              </label>
              <label className="form-field__checkbox-label">
                <input type="radio" name="task-kind" value="expiry" checked={form.kind === 'expiry'} onChange={() => set({ kind: 'expiry' })} /> Expiry date
              </label>
            </fieldset>
          )
          : <p className="form-field__hint">{taskKindText(form.kind)}</p>}
        {asksCurrentExpiryDate(form, hasIntervention) && (
          <div className="form-field">
            <label className="form-field__label">Current expiry date</label>
            <input type="date" aria-label="Current expiry date" autoFocus={atExpiryDate} value={form.currentExpiryDate} onChange={e => set({ currentExpiryDate: e.target.value })} />
            <p className="form-field__hint">Leave empty if you don't know it yet. The task will show as may be overdue until you enter it.</p>
          </div>
        )}
        {form.kind !== 'expiry' && (
          <div>
            {tracksHours && (
              <div className="form-field">
                <label className="form-field__label" htmlFor="task-hours-interval">Hours interval</label>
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
            <div className="form-field">
              <label className="form-field__label" htmlFor="task-months-interval">Months interval</label>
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
          </div>
        )}
        {/* Photos attach to a saved task only: they need its id. */}
        {task?.id != null
          ? <Photos owner="task" ownerId={task.id} equipmentId={equipmentId} />
          : <p className="photo-hint">Save the task to attach photos.</p>}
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
