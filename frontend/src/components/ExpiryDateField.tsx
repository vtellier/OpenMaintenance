import { i18n } from '@lingui/core'
import { Trans } from '@lingui/react/macro'
import type { CalendarDate } from '@/lib/calendar-date'

export interface ExpiryDateFieldProps {
  /** The expiry date entered; '' when none is. */
  value: CalendarDate | ''
  onChange: (expiryDate: CalendarDate | '') => void
}

/**
 * The required New expiry date field of an intervention on an expiry task, in
 * the intervention form (doc/gui/interventions.md, "Edit past work"). The form
 * shows it only for an expiry task (isExpiryTask in lib/interventionForm.ts).
 */
export function ExpiryDateField({ value, onChange }: ExpiryDateFieldProps) {
  return (
    <div className="form-field">
      <label className="form-field__label"><Trans>New expiry date *</Trans></label>
      <input type="date" aria-label={i18n._('New expiry date')} value={value} onChange={e => onChange(e.target.value)} />
    </div>
  )
}
