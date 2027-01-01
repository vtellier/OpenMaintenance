import { Trans } from '@lingui/react/macro'
import { formatHours } from '@/lib/format'
import { correctReadingHref } from '@/lib/readingDoubt'
import type { ReadingDoubt } from '@/lib/readingDoubt'

export interface ReadingDoubtModalProps {
  /** The space of the equipment, whose Correct reading page opens. */
  slug: string
  /** The doubt still standing once the change is saved (stillInDoubt). */
  doubt: ReadingDoubt
  /** Keep the reading: closes the modal, nothing changes. */
  onKeep: () => void
}

/**
 * Asks, after an intervention is deleted or edited, whether to keep the
 * equipment's reading it may have set (the default) or to correct it
 * (doc/gui/interventions.md, "Reading in doubt"). Keeping changes nothing;
 * a click on the overlay keeps it too. The page that asks holds the doubt,
 * and renders this only while there is one.
 */
export function ReadingDoubtModal({ slug, doubt, onKeep }: ReadingDoubtModalProps) {
  function onCorrect() {
    window.location.href = correctReadingHref(slug, doubt)
  }

  const hours = formatHours(doubt.reading)
  return (
    <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget) onKeep() }}>
      <div className="modal" role="dialog" aria-modal="true">
        <h2 className="modal__title"><Trans>Keep the hour meter reading?</Trans></h2>
        {doubt.replacement
          ? <p className="confirm-text"><Trans>This replacement started the counter <strong>{doubt.equipmentName}</strong>'s reading, {hours}, was read on.</Trans></p>
          : <p className="confirm-text"><Trans>This job recorded {hours}, the current reading of <strong>{doubt.equipmentName}</strong>. The reading may have come from it.</Trans></p>}
        <div className="modal__actions">
          <button className="button button--secondary" onClick={onCorrect}><Trans id="Correct the reading">Correct the reading</Trans></button>
          {/* Keep is the default: focused when the modal opens. */}
          <button className="button button--main reading-doubt__keep" onClick={onKeep} autoFocus><Trans>Keep the reading</Trans></button>
        </div>
      </div>
    </div>
  )
}
