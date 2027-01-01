import { i18n } from '@lingui/core'
import { t } from '@lingui/core/macro'
import { useState } from 'react'
import { TaskApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { FormDialog } from '@/components/FormDialog'
import { today } from '@/lib/calendar-date'
import {
  SET_ASIDE_REASONS, canSaveSetAside, firstReturnDate, newSetAsideForm, reasonLabel, saveSetAside,
  setAsideFormOf, setAsideLead, setAsideNoteError, toSetAsideInput,
} from '@/lib/setAside'
import type { SetAsideFormValues } from '@/lib/setAside'
import { toTaskRow } from '@/lib/rows'
import type { SetAsideRow, TaskRow } from '@/lib/rows'

const taskApi = new TaskApi(apiConfig)

interface SetAsideFormModalProps {
  /** The task to set aside, or to change the set-aside of (the note's Change). */
  task: TaskRow
  onClose: () => void
  /**
   * Called once saved, with the task the API answers and the set-aside it had
   * before (null when it had none): the page shows the note and the message
   * with Undo, which sends the previous values back.
   */
  onSaved: (task: TaskRow, previous: SetAsideRow | null) => void | Promise<void>
}

/**
 * The Set aside form (doc/gui/tasks.md, "Set aside"): what the task needs
 * first, who or what, and when to bring it back. Opened on a task already set
 * aside, it is prefilled. Its state is its own, dropped when it closes. It
 * saves through saveSetAside and stays open with the reason when the save
 * fails.
 */
export function SetAsideFormModal({ task, onClose, onSaved }: SetAsideFormModalProps) {
  const previous = task.setAside ?? null
  const [initialForm] = useState<SetAsideFormValues>(() => (previous ? setAsideFormOf(previous) : newSetAsideForm()))
  const [form, setForm] = useState<SetAsideFormValues>(initialForm)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const set = (fields: Partial<SetAsideFormValues>) => setForm({ ...form, ...fields })
  const now = today()
  const noteError = setAsideNoteError(form)

  async function onSave() {
    if (saving || task.id == null || !canSaveSetAside(form, now)) return
    setSaving(true)
    setError(null)
    const result = await saveSetAside(task.id, toSetAsideInput(form), taskApi)
    if (result.task == null) {
      setError(result.failure ?? i18n._('Failed to set the task aside'))
      setSaving(false)
      return
    }
    await onSaved(toTaskRow(result.task), previous)
  }

  return (
    <FormDialog
      title={t`Set aside`}
      initialValues={initialForm}
      values={form}
      saveLabel={i18n._('Save')}
      saveDisabled={!canSaveSetAside(form, now)}
      onSave={onSave}
      saving={saving}
      onClose={onClose}
    >
      <p className="form-field__hint">{setAsideLead(task.name ?? '')}</p>
      {error && <div className="flash flash--error">{error}</div>}
      <fieldset className="form-field form-field--choices">
        <legend className="form-field__label">{i18n._('What does it need first?')}</legend>
        {SET_ASIDE_REASONS.map(reason => (
          <label key={reason} className="form-field__checkbox-label">
            <input type="radio" name="set-aside-reason" value={reason} checked={form.reason === reason} onChange={() => set({ reason })} /> {reasonLabel(reason)}
          </label>
        ))}
      </fieldset>
      <div className="form-field">
        <label className="form-field__label" htmlFor="set-aside-note">{i18n._('Who or what')}</label>
        <input
          id="set-aside-note"
          maxLength={100}
          placeholder={i18n._('Optional, such as Rigger or Spring haul-out')}
          value={form.note}
          onChange={e => set({ note: e.target.value })}
          aria-invalid={noteError ? 'true' : undefined}
          aria-describedby={noteError ? 'set-aside-note-error' : undefined}
        />
        {noteError && <p className="form-field__error" id="set-aside-note-error">{noteError}</p>}
      </div>
      <div className="form-field">
        <label className="form-field__label" htmlFor="set-aside-until">{i18n._('Bring it back on')}</label>
        <input
          id="set-aside-until"
          type="date"
          min={firstReturnDate(now)}
          value={form.until}
          onChange={e => set({ until: e.target.value })}
        />
        <p className="form-field__hint">{i18n._('Without a date, it stays there until you bring it back.')}</p>
      </div>
    </FormDialog>
  )
}
