import { useState } from 'react'
import { EquipmentApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { detectLocale, formatCalendarDate } from '@/lib/locale'
import { formatHours } from '@/lib/format'
import { saveCorrection } from '@/lib/hoursForm'
import type { CounterQuestion } from '@/lib/readingDoubt'

const equipmentApi = new EquipmentApi(apiConfig)

export interface CounterQuestionModalProps {
  /** The question still standing once the replacement is saved (stillAsked). */
  question: CounterQuestion
  /** Closes the modal: the reading stays as it is. */
  onKeep: () => void
  /** Called once the reading is set to the new counter's first one. */
  onSet: () => void | Promise<void>
}

/**
 * Asks, after the equipment's latest hour-meter replacement is saved, whether
 * its reading was taken on the new counter (doc/gui/interventions.md, "Which
 * counter is the reading on?"). Keeping it is the default, and a click on the
 * overlay keeps it too.
 */
export function CounterQuestionModal({ question, onKeep, onSet }: CounterQuestionModalProps) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function onSetReading() {
    if (saving) return
    setSaving(true)
    setError(null)
    const failure = await saveCorrection(question.meterStart, question.equipmentId, equipmentApi)
    if (failure !== null) {
      setError(failure)
      setSaving(false)
      return
    }
    await onSet()
  }

  const { equipmentName, reading, meterStart } = question
  return (
    <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget) onKeep() }}>
      <div className="modal" role="dialog" aria-modal="true">
        <h2 className="modal__title">Which counter is the reading on?</h2>
        {error && <div className="flash flash--error">{error}</div>}
        {reading == null
          ? <p className="confirm-text"><strong>{equipmentName}</strong> has no reading yet.</p>
          : <p className="confirm-text"><strong>{equipmentName}</strong> reads {formatHours(reading)}. Was that read on the new hour meter, fitted on {formatCalendarDate(question.date, undefined, detectLocale())}?</p>}
        <div className="modal__actions">
          <button className="button button--secondary" onClick={onSetReading} disabled={saving}>Set it to {formatHours(meterStart)}</button>
          {/* Keep is the default: focused when the modal opens. */}
          <button className="button button--main" onClick={onKeep} autoFocus>
            {reading == null ? 'Not now' : `Yes, keep ${formatHours(reading)}`}
          </button>
        </div>
      </div>
    </div>
  )
}
