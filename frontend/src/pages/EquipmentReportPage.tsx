import { useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import { EquipmentApi, InterventionApi, TaskApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { browserStorage } from '@/lib/browserStorage'
import { apiToday, formatCalendarDate, today } from '@/lib/calendar-date'
import { isDecommissioned } from '@/lib/decommissioning'
import { equipmentInterventions } from '@/lib/interventions'
import { buildReport, clearReportPrefs, defaultReportPrefs, defaultReportTitle, interventionCountText, interventionDays, moveTask, moveTaskBefore, readReportPrefs, reportLoadError, reportSelectionText, reportShortcutDisabled, sortedOrder, storedTitle, writeReportPrefs } from '@/lib/report'
import type { CalendarDate } from '@/lib/calendar-date'
import type { ReportColumn, ReportDocument, ReportPrefs, ReportRow, ReportSort } from '@/lib/report'
import { REPORT_LANG_NAMES, REPORT_LANGS } from '@/lib/reportStrings'
import type { ReportLang } from '@/lib/reportStrings'
import { toEquipmentRow, toInterventionRow, toTaskRow } from '@/lib/rows'
import type { EquipmentRow, InterventionRow, TaskRow } from '@/lib/rows'
import { spacePath } from '@/lib/spaceAddress'
import { exportShortcuts, selectionFor } from '@/lib/taskExport'
import { dueIndicator } from '@/lib/taskRow'
import { byUrgency } from '@/lib/urgency'

const equipmentApi = new EquipmentApi(apiConfig)
const taskApi = new TaskApi(apiConfig)
const interventionApi = new InterventionApi(apiConfig)

/** What the report is built from, once loaded. */
interface ReportData {
  equipment: EquipmentRow
  /** The equipment's tasks, in urgency order. */
  tasks: TaskRow[]
  /** The equipment's interventions. */
  interventions: InterventionRow[]
}

const sorts: { sort: ReportSort; label: string }[] = [
  { sort: 'urgency', label: 'Urgency' },
  { sort: 'oldest', label: 'Oldest intervention' },
  { sort: 'name', label: 'Name' },
]

/**
 * The equipment's Report page: controls to pick what is printed and a live
 * preview of the document (doc/gui/report.md). The rules are in lib/report.ts.
 */
export function EquipmentReportPage({ slug, equipmentId }: { slug: string; equipmentId: number }) {
  const [data, setData] = useState<ReportData | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      try {
        const [eq, ts, invs] = await Promise.all([
          equipmentApi.getEquipment({ id: equipmentId }, { signal }),
          taskApi.listTasksByEquipment({ equipmentId, today: apiToday() }, { signal }),
          interventionApi.listInterventions({ slug }, { signal }),
        ])
        if (signal.aborted) return
        const tasks = ts.map(toTaskRow).sort(byUrgency)
        setData({
          equipment: toEquipmentRow(eq),
          tasks,
          interventions: equipmentInterventions(invs.map(toInterventionRow), equipmentId, tasks),
        })
      } catch (err: unknown) {
        if (signal.aborted) return
        setLoadError(reportLoadError(err))
      }
    }
    load()
    return () => controller.abort()
  }, [slug, equipmentId])

  if (loadError) return <section className="page"><div className="flash flash--error">{loadError}</div></section>
  if (!data) return <section className="page"><p className="page__empty">Loading...</p></section>
  return <ReportView slug={slug} equipmentId={equipmentId} {...data} />
}

interface ReportViewProps extends ReportData {
  slug: string
  equipmentId: number
}

/** The controls of a task row that a move can leave focused. */
type MoveControl = 'handle' | 'up' | 'down'

/** The id of the first listed task, other than the dragged one, whose vertical middle is below the pointer; null when none is. */
function dropBefore(list: HTMLElement | null, draggedId: number, pointerY: number): number | null {
  if (!list) return null
  for (const row of list.querySelectorAll<HTMLElement>('[data-task-id]')) {
    const id = Number(row.dataset.taskId)
    if (id === draggedId) continue
    const box = row.getBoundingClientRect()
    if (pointerY < box.top + box.height / 2) return id
  }
  return null
}

const SCROLL_EDGE = 48
const SCROLL_STEP = 16

/** Scrolls the page while the pointer is near the top or the bottom of the viewport. */
function autoScroll(pointerY: number) {
  if (pointerY < SCROLL_EDGE) window.scrollBy(0, -SCROLL_STEP)
  else if (pointerY > window.innerHeight - SCROLL_EDGE) window.scrollBy(0, SCROLL_STEP)
}

/** The loaded report: the toolbar, the controls and the document. */
function ReportView({ slug, equipmentId, equipment, tasks, interventions }: ReportViewProps) {
  const days = useMemo(() => interventionDays(interventions, tasks), [interventions, tasks])
  const [prefs, setPrefs] = useState<ReportPrefs>(() => readReportPrefs(
    browserStorage,
    equipmentId,
    defaultReportPrefs(equipment, tasks, navigator.language),
    tasks,
    days.map(day => day.date),
  ))
  const decommissioned = isDecommissioned(equipment)
  const defaultTitle = defaultReportTitle(equipment)
  const doc = buildReport({ equipment, tasks, interventions, prefs, today: today() })
  const listed = prefs.order.flatMap(id => tasks.filter(t => t.id === id))

  /** Applies a change to the preferences and remembers the result. */
  function update(changes: (p: ReportPrefs) => Partial<ReportPrefs>) {
    const next = { ...prefs, ...changes(prefs) }
    setPrefs(next)
    writeReportPrefs(browserStorage, equipmentId, next)
  }

  function change(changes: Partial<ReportPrefs>) {
    update(() => changes)
  }

  function reset() {
    clearReportPrefs(browserStorage, equipmentId)
    setPrefs(defaultReportPrefs(equipment, tasks, navigator.language))
  }

  /** The control that takes focus once a move has re-rendered the list. */
  const focusAfter = useRef<{ id: number; control: MoveControl } | null>(null)
  /** The task being dragged and the task it would be dropped before (null: at the end). */
  const [drag, setDrag] = useState<{ id: number; before: number | null } | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  /** The pointer's last vertical position while dragging, which the scroll loop keeps reading. */
  const pointerY = useRef(0)
  const dragging = drag !== null
  const draggedId = drag?.id

  // While a drag lasts, the page scrolls on every frame the pointer is near an edge, held still or not.
  useEffect(() => {
    if (!dragging) return
    let frame = requestAnimationFrame(function step() {
      autoScroll(pointerY.current)
      const before = dropBefore(listRef.current, draggedId ?? -1, pointerY.current)
      setDrag(d => (d && d.before !== before ? { id: d.id, before } : d))
      frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [dragging, draggedId])

  useEffect(() => {
    const target = focusAfter.current
    if (!target) return
    focusAfter.current = null
    const row = listRef.current?.querySelector(`[data-task-id="${target.id}"]`)
    const control = row?.querySelector<HTMLButtonElement>(`[data-control="${target.control}"]`)
    const fallback = row?.querySelector<HTMLButtonElement>('[data-control="handle"]')
    ;(control && !control.disabled ? control : fallback)?.focus()
  })

  function move(id: number, delta: number, control: MoveControl) {
    focusAfter.current = { id, control }
    update(p => ({ order: moveTask(p.order, id, delta) }))
  }

  function onHandleKeyDown(e: KeyboardEvent<HTMLButtonElement>, id: number) {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault()
    move(id, e.key === 'ArrowUp' ? -1 : 1, 'handle')
  }

  function onHandlePointerDown(e: PointerEvent<HTMLButtonElement>, id: number) {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    pointerY.current = e.clientY
    setDrag({ id, before: dropBefore(listRef.current, id, e.clientY) })
  }

  function onHandlePointerMove(e: PointerEvent<HTMLButtonElement>) {
    if (!drag) return
    pointerY.current = e.clientY
    const before = dropBefore(listRef.current, drag.id, e.clientY)
    if (before !== drag.before) setDrag({ id: drag.id, before })
  }

  function onHandlePointerEnd(e: PointerEvent<HTMLButtonElement>, drop: boolean) {
    if (!drag) return
    if (drop) {
      focusAfter.current = { id: drag.id, control: 'handle' }
      update(p => ({ order: moveTaskBefore(p.order, drag.id, drag.before) }))
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    setDrag(null)
  }

  function toggleDay(day: CalendarDate) {
    update(p => ({ days: p.days.includes(day) ? p.days.filter(d => d !== day) : [...p.days, day] }))
  }

  function toggle(id: number) {
    update(p => ({ selected: p.selected.includes(id) ? p.selected.filter(i => i !== id) : [...p.selected, id] }))
  }

  return (
    <section className="page report-page">
      <div className="report-toolbar">
        <a href={spacePath(slug, '/equipments/' + equipment.id)} className="back-link">&larr; {defaultTitle}</a>
        <div className="report-toolbar__actions">
          <button className="button button--secondary" onClick={reset}>Reset</button>
          <button className="button button--main" onClick={() => window.print()}>Print</button>
        </div>
      </div>
      <div className="report-layout">
        <div className="report-controls">
          <fieldset className="report-group">
            <legend>Document</legend>
            <div className="form-field">
              <label className="form-field__label" htmlFor="report-lang">Report language</label>
              <select id="report-lang" value={prefs.lang} onChange={e => change({ lang: e.target.value as ReportLang })}>
                {REPORT_LANGS.map(lang => <option key={lang} value={lang}>{REPORT_LANG_NAMES[lang]}</option>)}
              </select>
            </div>
            <div className="form-field">
              <label className="form-field__label" htmlFor="report-title">Title</label>
              <input id="report-title" type="text" value={prefs.title ?? defaultTitle} onChange={e => change({ title: storedTitle(e.target.value, equipment) })} />
            </div>
            <div className="form-field">
              <label className="form-field__label" htmlFor="report-subtitle">Subtitle</label>
              <input
                id="report-subtitle"
                type="text"
                placeholder="e.g. boat name, serial number"
                value={prefs.subtitle}
                onChange={e => change({ subtitle: e.target.value })}
              />
            </div>
          </fieldset>
          <fieldset className="report-group">
            <legend>Tasks</legend>
            <p className="report-group__count">{reportSelectionText(prefs.selected.length, tasks.length)}</p>
            <div className="export-shortcuts">
              {exportShortcuts.map(({ shortcut, label }) => (
                <button
                  key={shortcut}
                  className="button button--secondary report-shortcut"
                  disabled={reportShortcutDisabled(shortcut, tasks, decommissioned)}
                  onClick={() => change({ selected: selectionFor(shortcut, tasks) })}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="export-shortcuts">
              <span className="report-group__sort-label">Sort:</span>
              {sorts.map(({ sort, label }) => (
                <button
                  key={sort}
                  className="button button--secondary report-shortcut"
                  onClick={() => change({ order: sortedOrder(sort, tasks, interventions) })}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="report-task-list" ref={listRef}>
              {listed.map((t, i) => {
                const id = t.id
                if (id == null) return null
                const indicator = dueIndicator(t)
                const name = t.name ?? ''
                const dropClass = drag && drag.id !== id && drag.before === id ? ' report-task--drop-before' : ''
                return (
                  <div key={id} className={'report-task' + (drag?.id === id ? ' report-task--dragged' : '') + dropClass} data-task-id={id}>
                    <label className="report-task__label">
                      <input
                        type="checkbox"
                        aria-label={name}
                        checked={prefs.selected.includes(id)}
                        onChange={() => toggle(id)}
                      />
                      <span className="export-task__name">{t.name}</span>
                      {indicator && <span className={indicator.className}>{indicator.text}</span>}
                    </label>
                    <button
                      type="button"
                      className="report-task__handle"
                      data-control="handle"
                      aria-label={`Move ${name}`}
                      onKeyDown={e => onHandleKeyDown(e, id)}
                      onPointerDown={e => onHandlePointerDown(e, id)}
                      onPointerMove={onHandlePointerMove}
                      onPointerUp={e => onHandlePointerEnd(e, true)}
                      onPointerCancel={e => onHandlePointerEnd(e, false)}
                    >
                      &#8942;&#8942;
                    </button>
                    <button
                      type="button"
                      className="button button--text report-task__move"
                      data-control="up"
                      aria-label={`Move ${name} up`}
                      disabled={i === 0}
                      onClick={() => move(id, -1, 'up')}
                    >
                      &uarr;
                    </button>
                    <button
                      type="button"
                      className="button button--text report-task__move"
                      data-control="down"
                      aria-label={`Move ${name} down`}
                      disabled={i === listed.length - 1}
                      onClick={() => move(id, 1, 'down')}
                    >
                      &darr;
                    </button>
                  </div>
                )
              })}
              {drag && drag.before === null && <div className="report-task__drop-end" aria-hidden="true" />}
            </div>
          </fieldset>
          <fieldset className="report-group">
            <legend>Last interventions</legend>
            {days.length === 0 && <p className="report-group__count">No interventions yet.</p>}
            {days.length > 0 && (
              <div className="report-day-list">
                {days.map(day => (
                  <label key={day.date} className="report-day">
                    <input type="checkbox" checked={prefs.days.includes(day.date)} onChange={() => toggleDay(day.date)} />
                    <span className="export-task__name">{formatCalendarDate(day.date)}</span>
                    <span className="report-day__detail">{interventionCountText(day.count)}</span>
                    {day.labels && <span className="report-day__detail">{day.labels}</span>}
                  </label>
                ))}
              </div>
            )}
            {days.length > 0 && (
              <label className="report-day">
                <input type="checkbox" checked={prefs.comments} onChange={e => change({ comments: e.target.checked })} />
                Show comments
              </label>
            )}
          </fieldset>
        </div>
        <div className="report-preview">
          <ReportSheet doc={doc} />
        </div>
      </div>
    </section>
  )
}

/** The document, as it prints: a header and the Work to do table. */
function ReportSheet({ doc }: { doc: ReportDocument }) {
  return (
    <article className="report-doc" lang={doc.lang} aria-label="Report document">
      <header>
        <h1>{doc.title}</h1>
        {doc.subtitle && <p className="report-doc__subtitle">{doc.subtitle}</p>}
        <p className="report-doc__meta">{doc.meta}</p>
        {doc.replacements.map(line => <p key={line} className="report-doc__meta">{line}</p>)}
      </header>
      {doc.history && (
        <section className="report-doc__history">
          <h2>{doc.history.heading}</h2>
          <ul>
            {doc.history.lines.map(line => (
              <li key={line.date}>
                {line.date}
                {line.hours && <> · {line.hours}</>}
                {' '}
                <span className="report-doc__bold">{line.labels}</span>
                {line.details}
                {line.comments.map(comment => <p key={comment.id} className="report-doc__comment">{comment.text}</p>)}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className={'report-doc__work' + (doc.workStartsNewPage ? ' report-doc__work--new-page' : '')}>
        <h2>{doc.heading}</h2>
        {doc.empty !== null && <p>{doc.empty}</p>}
        {doc.empty === null && (
          <table className="report-doc__table">
            <thead>
              <tr>
                {doc.columns.map(c => (
                  <th key={c.key} scope="col">
                    {c.label}
                    {c.sub && <small>{c.sub}</small>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {doc.rows.map(row => (
                <tr key={row.id}>
                  {doc.columns.map(c => <td key={c.key}>{cellOf(c, row)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {doc.note !== null && <p className="report-doc__note">{doc.note}</p>}
      </section>
    </article>
  )
}

/** What a row prints under a column. */
function cellOf(column: ReportColumn, row: ReportRow) {
  switch (column.key) {
    case 'number':
      return row.number
    case 'task':
      return row.task
    case 'overdue':
      return (
        <>
          <span className={row.overdue.bold ? 'report-doc__bold' : undefined}>{row.overdue.text}</span>
          <small>{row.lastDate}</small>
        </>
      )
    case 'hours':
      return unknownOr(row.hours)
    case 'doneBy':
      return unknownOr(row.doneBy)
    case 'location':
      return unknownOr(row.location)
  }
}

function unknownOr(cell: { text: string; unknown: boolean }) {
  return cell.unknown ? <em>{cell.text}</em> : cell.text
}
