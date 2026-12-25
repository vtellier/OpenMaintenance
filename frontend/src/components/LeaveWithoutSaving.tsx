import { LEAVE_WITHOUT_SAVING } from '@/lib/formDialog'

interface LeaveWithoutSavingProps {
  onLeave: () => void
  onKeep: () => void
}

/**
 * The question a form asks before closing with changes (doc/gui/design.md,
 * "Common parts": "Leave without saving?"). Leave discards the changes;
 * Keep editing is focused, like Keep it in a confirm. Leave is not red:
 * red means late and the Delete of its confirm dialog, nothing else
 * (principle 4).
 */
export function LeaveWithoutSaving({ onLeave, onKeep }: LeaveWithoutSavingProps) {
  return (
    <div className="dialog-overlay leave-question" onClick={e => { if (e.target === e.currentTarget) onKeep() }}>
      <div className="dialog" role="alertdialog" aria-modal="true" aria-label={LEAVE_WITHOUT_SAVING}>
        <h2 className="dialog__title">{LEAVE_WITHOUT_SAVING}</h2>
        <div className="dialog__actions">
          <button type="button" className="button button--text" onClick={onLeave}>
            Leave
          </button>
          <button type="button" className="button button--secondary" onClick={onKeep} autoFocus>
            Keep editing
          </button>
        </div>
      </div>
    </div>
  )
}
