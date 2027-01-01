import { i18n } from '@lingui/core'
import { t } from '@lingui/core/macro'
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { EquipmentApi } from '@generated/api'
import { apiConfig, saveStepConfig } from '@/api/config'
import { PageTopBar } from '@/components/PageTopBar'
import { ReadingNote } from '@/components/ReadingNote'
import { equipmentLoadError } from '@/lib/equipmentDetail'
import { canUpdateHours, hoursUpdateFormOf, readingFromInput, readingNowText, saveHoursUpdate, updateHoursFieldsOf } from '@/lib/hoursForm'
import type { HoursUpdateValues } from '@/lib/hoursForm'
import { changedNotes, checkReadings } from '@/lib/readingChanged'
import { toEquipmentRow } from '@/lib/rows'
import { spacePath } from '@/lib/spaceAddress'
import type { IsoTimestamp } from '@/lib/timestamp'
import { Trans } from '@lingui/react/macro'

const equipmentApi = new EquipmentApi(apiConfig)
// The read before the save is a step of it: a 401 fails it instead of leaving the page.
const stepEquipmentApi = new EquipmentApi(saveStepConfig)

/**
 * Update hours: a new hour-meter reading, not below the current one; the same
 * one confirms it (doc/gui/equipments.md, "Flow: Update hour-meter"). A field
 * left as prefilled whose reading changed elsewhere is not saved: it takes the
 * new one (doc/gui/interventions.md, "A reading that changed elsewhere").
 */
export function EquipmentHoursPage({ slug, equipmentId }: { slug: string; equipmentId: number }) {
  const backHref = spacePath(slug, '/equipments/' + equipmentId)
  const [name, setName] = useState('')
  const [form, setForm] = useState<HoursUpdateValues>({ currentHours: null, newHours: null })
  const [lastUpdated, setLastUpdated] = useState<IsoTimestamp | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Whether the user typed in the field: what was typed is saved as typed.
  const [typed, setTyped] = useState(false)
  const [readingNote, setReadingNote] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      try {
        const eq = toEquipmentRow(await equipmentApi.getEquipment({ id: equipmentId }, { signal }))
        if (signal.aborted) return
        setName(eq.name ?? '')
        setForm(hoursUpdateFormOf(eq))
        setLastUpdated(eq.hoursUpdatedAt ?? null)
      } catch (err: unknown) {
        if (signal.aborted) return
        setError(equipmentLoadError(err))
      }
      setLoaded(true)
    }
    load()
    return () => controller.abort()
  }, [equipmentId])

  async function onSubmit() {
    if (saving || !canUpdateHours(form)) return
    setSaving(true)
    setError(null)
    setReadingNote(null)
    const check = await checkReadings(updateHoursFieldsOf(form, typed, equipmentId), stepEquipmentApi)
    if (check.kind === 'failed') {
      setError(check.reason)
      setSaving(false)
      return
    }
    if (check.changed.length > 0) {
      const now = check.readings[equipmentId]
      setForm(hoursUpdateFormOf(now))
      setLastUpdated(now.hoursUpdatedAt ?? null)
      setReadingNote(changedNotes(check.changed, check.readings, 'page')[equipmentId])
      setSaving(false)
      return
    }
    const failure = await saveHoursUpdate(form, equipmentId, equipmentApi)
    if (failure === null) {
      window.location.href = backHref
      return
    }
    setError(failure)
    setSaving(false)
  }

  let content: ReactNode
  if (!loaded) content = <p className="page__empty">{i18n._('Loading...')}</p>
  else if (error && !name) content = <div className="flash flash--error">{error}</div>
  else {
    // The current reading and when it was taken; saving the same number
    // confirms it (doc/gui/equipments.md, "Flow: Update hour-meter").
    const readingNow = readingNowText(form.currentHours, lastUpdated)
    content = (
      <>
        <h1><Trans>Update hours</Trans></h1>

        {error && <div className="flash flash--error">{error}</div>}

        <div className="form-page">
          <p className="confirm-text"><Trans>Updating hours for <strong>{name}</strong></Trans></p>

          {readingNow != null && <p>{readingNow}</p>}

          <div className="form-field">
            <label className="form-field__label"><Trans id="Reading now">Reading now</Trans></label>
            <input
              type="number"
              aria-label={i18n._('Reading now')}
              min={String(form.currentHours ?? 0)}
              value={form.newHours == null ? '' : String(form.newHours)}
              disabled={saving}
              onChange={e => {
                setTyped(true)
                setForm({ ...form, newHours: readingFromInput(e.target.value) })
              }}
            />
            {readingNote !== null && <ReadingNote text={readingNote} />}
          </div>

          <div className="form__actions">
            <a href={backHref} className="button button--secondary">{i18n._('Cancel')}</a>
            <button className="button button--main" onClick={onSubmit} disabled={saving || !canUpdateHours(form)}>
              {saving ? i18n._('Saving...') : t`Update hours`}
            </button>
          </div>
        </div>
      </>
    )
  }

  return (
    <section className="page">
      {name !== '' && <PageTopBar back={{ href: backHref, label: name }} />}
      {content}
    </section>
  )
}
