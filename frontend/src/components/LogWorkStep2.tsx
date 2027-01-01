import { i18n } from '@lingui/core'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { Icon } from '@/components/icons'
import { ReadingNote } from '@/components/ReadingNote'
import { today } from '@/lib/calendar-date'
import { readingFromInput } from '@/lib/hoursForm'
import { dateAfterToday } from '@/lib/interventionForm'
import {
  canSaveDetails, commonCommentLabel, expiryTasksOf, hourMeterEquipments, jobKey, lowerReadingWarning,
  pastReadingHint, saveLabel, showsOwnComments, showsSharedNote,
} from '@/lib/logWorkStep2'
import type { LogWorkDetailsValues, LogWorkJob } from '@/lib/logWorkStep2'
import type { PickedPhoto } from '@/lib/logWorkSave'
import { counterHint } from '@/lib/meterReplacement'
import type { EquipmentRow, InterventionRow } from '@/lib/rows'
import { Trans } from '@lingui/react/macro'

export interface LogWorkStep2Props {
  /** The jobs of step 2, in the order they were ticked, the one-off repair last. */
  jobs: LogWorkJob[]
  equipments: EquipmentRow[]
  /** The interventions loaded, to tell which counter a reading is on. */
  interventions: InterventionRow[]
  /** The form's values, held by the page so that going back to step 1 loses nothing. */
  values: LogWorkDetailsValues
  onChange: (values: LogWorkDetailsValues) => void
  /** The step's title, which the page focuses when the step changes. */
  titleRef: RefObject<HTMLHeadingElement | null>
  /** Back to step 1, losing nothing. */
  onBack: () => void
  /** The photos picked, kept on the page until the save. */
  photos: PickedPhoto[]
  onPickPhotos: (files: File[]) => void
  /** The save, and whether it is running. */
  onSave: () => void
  saving: boolean
  /** The last refusal: the server's reason, and the refused job's place when the answer names it. */
  refusal: { index: number | null, reason: string } | null
  /** The notes under the fields whose reading changed elsewhere, by equipment: the save stopped there. */
  readingNotes: Record<number, string>
}

/**
 * A chosen photo. One the browser cannot display (HEIC, in most) shows its
 * name in place of the picture: it is sent all the same, and the server
 * turns it into a JPEG.
 */
function ChosenPhoto({ url, name }: { url: string, name: string }) {
  const [unshown, setUnshown] = useState(false)
  return (
    <div className="photo-thumb">
      {unshown
        ? (
          <div className="photo-thumb__unshown">
            <Icon name="image" size={32} />
            <span>{name}</span>
          </div>
        )
        : <img className="photo-thumb__img" style={{ cursor: 'default' }} src={url} alt={name} onError={() => setUnshown(true)} />}
    </div>
  )
}

/**
 * Log work's step 2, details (doc/gui/interventions.md, "Step 2: details"):
 * the jobs each with its equipment and, with more than one, its own comment;
 * the date; one hour-meter field per equipment among the jobs that tracks
 * hours, with the spec's hints and warning; the new expiry date of each
 * expiry task; the photos picked, kept until the save; the comment common to
 * every job, place and done by; and the Save button, always in view, disabled
 * until the required fields are filled. While a save runs the whole form is
 * locked, Add or remove jobs included, so the batch in flight is not changed
 * under it. The page holds the values, the photos and the save's state, and
 * renders this view.
 */
export function LogWorkStep2({ jobs, equipments, interventions, values, onChange, titleRef, onBack, photos, onPickPhotos, onSave, saving, refusal, readingNotes }: LogWorkStep2Props) {
  const set = (fields: Partial<LogWorkDetailsValues>) => onChange({ ...values, ...fields })
  const count = jobs.length
  const many = showsOwnComments(count)
  const equipmentNameOf = (id: number | null | undefined) => equipments.find(e => e.id === id)?.name ?? ''
  const meters = hourMeterEquipments(jobs, equipments)
  const expiryTasks = expiryTasksOf(jobs)
  const commentLabel = commonCommentLabel(count)

  // A refusal shows under the job concerned, which the Save bar can leave
  // off-screen: the page scrolls to it.
  const refusalRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (refusal === null) return
    refusalRef.current?.scrollIntoView({ block: 'center' })
  }, [refusal])

  return (
    <section className="page log-work">
      <h1 ref={titleRef} tabIndex={-1}><Trans id="Log work">Log work</Trans></h1>
      <div className="log-work__jobs">
        {jobs.map((job, index) => (
          <JobRow
            key={jobKey(job)}
            job={job}
            equipmentName={equipmentNameOf(job.kind === 'task' ? job.task.equipmentId : job.equipmentId)}
            many={many}
            values={values}
            onChange={onChange}
            locked={saving}
            refusal={refusal !== null && refusal.index === index ? refusal.reason : null}
            rowRef={refusal !== null && refusal.index === index ? refusalRef : null}
          />
        ))}
      </div>
      <button type="button" className="button button--secondary log-work__back" onClick={onBack} disabled={saving}>
        <Trans>Add or remove jobs</Trans>
      </button>

      <div className="log-work__pair">
        <div className="form-field">
          <label className="form-field__label" htmlFor="log-work-date"><Trans id="Date">Date</Trans></label>
          <input
            id="log-work-date"
            type="date"
            max={today()}
            value={values.date}
            disabled={saving}
            onChange={e => set({ date: e.target.value })}
          />
          {dateAfterToday({ date: values.date }) && <p className="form-field__error"><Trans>Cannot be after today.</Trans></p>}
        </div>
        {meters.map(eq => {
          const id = eq.id
          if (id == null) return null
          // An equipment absent from values.hours keeps its prefilled reading,
          // untouched; a present null is a field the user cleared.
          const entered = id in values.hours ? values.hours[id] : undefined
          const prefill = eq.hours ?? null
          const value = entered === undefined ? prefill : entered
          const hint = counterHint(interventions, id, values.date)
          const past = pastReadingHint(values.date, entered !== undefined, prefill)
          const warning = lowerReadingWarning(value, prefill, values.date, id, interventions)
          return (
            <div className="form-field" key={id}>
              <label className="form-field__label" htmlFor={`log-work-hours-${id}`}>{i18n._('{name}, hours', { name: eq.name })}</label>
              <input
                id={`log-work-hours-${id}`}
                type="number"
                min="0"
                value={value == null ? '' : String(value)}
                disabled={saving}
                onChange={e => set({ hours: { ...values.hours, [id]: readingFromInput(e.target.value) } })}
              />
              {hint !== null && <p className="form-field__hint">{hint}</p>}
              {past !== null && <p className="form-field__hint">{past}</p>}
              {warning !== null && <p className="form-field__warning" role="alert">{warning}</p>}
              {id in readingNotes && <ReadingNote text={readingNotes[id]} />}
            </div>
          )
        })}
      </div>

      {expiryTasks.map(task => {
        const id = task.id
        if (id == null) return null
        return (
          <div className="form-field" key={id}>
            <label className="form-field__label" htmlFor={`log-work-expiry-${id}`}>{i18n._('{name}: new expiry date', { name: task.name })}</label>
            <input
              id={`log-work-expiry-${id}`}
              type="date"
              value={values.expiryDates[id] ?? ''}
              disabled={saving}
              onChange={e => set({ expiryDates: { ...values.expiryDates, [id]: e.target.value } })}
            />
          </div>
        )
      })}

      <section className="photo-section">
        {photos.length > 0 && (
          <div className="photo-grid">
            {photos.map(photo => <ChosenPhoto key={photo.url} url={photo.url} name={photo.file.name} />)}
          </div>
        )}
        <label className="photo-add">
          <Icon name="plus" />
          <Trans>Add photos</Trans>
          <input
            type="file"
            accept="image/*"
            multiple
            disabled={saving}
            style={{ display: 'none' }}
            onChange={e => {
              const input = e.currentTarget
              const files = Array.from(input.files ?? [])
              input.value = ''
              if (files.length > 0) onPickPhotos(files)
            }}
          />
        </label>
      </section>

      <div className="form-field">
        <label className="form-field__label" htmlFor="log-work-comment">{commentLabel}</label>
        <textarea
          id="log-work-comment"
          value={values.comment}
          disabled={saving}
          onChange={e => set({ comment: e.target.value })}
        />
      </div>

      <div className="log-work__pair">
        <div className="form-field">
          <label className="form-field__label" htmlFor="log-work-place"><Trans id="Place">Place</Trans></label>
          <input
            id="log-work-place"
            type="text"
            value={values.place}
            disabled={saving}
            onChange={e => set({ place: e.target.value })}
          />
        </div>
        <div className="form-field">
          <label className="form-field__label" htmlFor="log-work-done-by"><Trans id="Done by">Done by</Trans></label>
          <input
            id="log-work-done-by"
            type="text"
            value={values.doneBy}
            disabled={saving}
            onChange={e => set({ doneBy: e.target.value })}
          />
        </div>
      </div>

      {showsSharedNote(count) && (
        <p className="log-work__note"><Trans>The date, photos, place, name and this comment go on every job above.</Trans></p>
      )}

      {refusal !== null && refusal.index === null && (
        <div ref={refusalRef} className="flash flash--error">{refusal.reason}</div>
      )}

      <div className="log-work__continue-bar">
        <button
          type="button"
          className="button button--main log-work__continue"
          disabled={saving || count === 0 || !canSaveDetails(values, expiryTasks)}
          onClick={onSave}
        >
          {saving ? <Trans id="Saving...">Saving...</Trans> : saveLabel(count)}
        </button>
      </div>
    </section>
  )
}

/** A job of step 2: its name and equipment, and with more than one job its own comment. */
function JobRow({ job, equipmentName, many, values, onChange, locked, refusal, rowRef }: {
  job: LogWorkJob
  equipmentName: string
  many: boolean
  values: LogWorkDetailsValues
  onChange: (values: LogWorkDetailsValues) => void
  /** The form is locked while a save runs. */
  locked: boolean
  /** The server's reason when this job was the refused one, under the job. */
  refusal: string | null
  /** The row's ref when this job is the refused one: the page scrolls to it. */
  rowRef: RefObject<HTMLDivElement | null> | null
}) {
  const key = jobKey(job)
  const own = values.jobComments[key] ?? ''
  const open = values.openComments[key] === true || own !== ''
  const name = job.kind === 'task' ? job.task.name : job.label
  const subtitle = job.kind === 'task' ? equipmentName : i18n._('{name} · one-off repair', { name: equipmentName })
  return (
    <div className="log-work__job" ref={rowRef ?? undefined}>
      <div className="list-row">
        <span className="list-row__text">
          <span className="list-row__title">{name}</span>
          <span className="list-row__subtitle">{subtitle}</span>
        </span>
        {many && !open && (
          <button
            type="button"
            className="button button--text"
            disabled={locked}
            onClick={() => onChange({ ...values, openComments: { ...values.openComments, [key]: true } })}
          >
            <Trans>+ Comment</Trans>
          </button>
        )}
      </div>
      {refusal !== null && <p className="form-field__error" role="alert">{refusal}</p>}
      {many && open && (
        <div className="form-field">
          <label className="form-field__label" htmlFor={`log-work-own-comment-${key}`}><Trans>Comment for this job only</Trans></label>
          <textarea
            id={`log-work-own-comment-${key}`}
            value={own}
            disabled={locked}
            onChange={e => onChange({ ...values, jobComments: { ...values.jobComments, [key]: e.target.value } })}
          />
        </div>
      )}
    </div>
  )
}
