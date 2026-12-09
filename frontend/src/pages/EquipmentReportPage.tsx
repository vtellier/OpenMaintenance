import { useEffect, useState } from 'react'
import { EquipmentApi, InterventionApi, TaskApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { today } from '@/lib/calendar-date'
import { isDecommissioned } from '@/lib/decommissioning'
import { equipmentLoadError } from '@/lib/equipmentDetail'
import { shownIcon } from '@/lib/equipmentForm'
import { equipmentInterventions } from '@/lib/interventions'
import { buildReport, defaultReportPrefs, reportSelectionText, sortedOrder } from '@/lib/report'
import type { ReportColumn, ReportDocument, ReportPrefs, ReportRow, ReportSort } from '@/lib/report'
import { REPORT_LANGS } from '@/lib/reportStrings'
import type { ReportLang } from '@/lib/reportStrings'
import { toEquipmentRow, toInterventionRow, toTaskRow } from '@/lib/rows'
import type { EquipmentRow, InterventionRow, TaskRow } from '@/lib/rows'
import { spacePath } from '@/lib/spaceAddress'
import { selectionFor, shortcutDisabled } from '@/lib/taskExport'
import type { ExportShortcut } from '@/lib/taskExport'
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

const languageNames: Record<ReportLang, string> = {
  en: 'English',
  fr: 'Français',
  es: 'Español',
  de: 'Deutsch',
}

const shortcuts: { shortcut: ExportShortcut; label: string }[] = [
  { shortcut: 'all', label: 'All' },
  { shortcut: 'overdue', label: 'Overdue' },
  { shortcut: 'due_soon', label: 'Due soon' },
  { shortcut: 'none', label: 'None' },
]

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
          taskApi.listTasksByEquipment({ equipmentId }, { signal }),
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
        setLoadError(equipmentLoadError(err))
      }
    }
    load()
    return () => controller.abort()
  }, [slug, equipmentId])

  if (loadError) return <section className="page"><div className="flash flash--error">{loadError}</div></section>
  if (!data) return <section className="page"><p className="page__empty">Loading...</p></section>
  return <ReportView slug={slug} {...data} />
}

interface ReportViewProps extends ReportData {
  slug: string
}

/** The loaded report: the toolbar, the controls and the document. */
function ReportView({ slug, equipment, tasks, interventions }: ReportViewProps) {
  const [prefs, setPrefs] = useState<ReportPrefs>(() => defaultReportPrefs(equipment, tasks, navigator.language))
  const decommissioned = isDecommissioned(equipment)
  const defaultTitle = `${shownIcon(equipment.icon)} ${equipment.name ?? ''}`
  const doc = buildReport({ equipment, tasks, interventions, prefs, today: today() })
  const listed = prefs.order.flatMap(id => tasks.filter(t => t.id === id))

  function change(changes: Partial<ReportPrefs>) {
    setPrefs(p => ({ ...p, ...changes }))
  }

  function toggle(id: number) {
    setPrefs(p => ({ ...p, selected: p.selected.includes(id) ? p.selected.filter(i => i !== id) : [...p.selected, id] }))
  }

  return (
    <section className="page report-page">
      <div className="report-toolbar">
        <a href={spacePath(slug, '/equipments/' + equipment.id)} className="back-link">&larr; {defaultTitle}</a>
        <div className="report-toolbar__actions">
          <button className="btn" onClick={() => setPrefs(defaultReportPrefs(equipment, tasks, navigator.language))}>Reset</button>
          <button className="btn btn--accent" onClick={() => window.print()}>Print</button>
        </div>
      </div>
      <div className="report-layout">
        <div className="report-controls">
          <fieldset className="report-group">
            <legend>Document</legend>
            <div className="form-field">
              <label className="form-field__label" htmlFor="report-lang">Report language</label>
              <select id="report-lang" value={prefs.lang} onChange={e => change({ lang: e.target.value as ReportLang })}>
                {REPORT_LANGS.map(lang => <option key={lang} value={lang}>{languageNames[lang]}</option>)}
              </select>
            </div>
            <div className="form-field">
              <label className="form-field__label" htmlFor="report-title">Title</label>
              <input id="report-title" type="text" value={prefs.title ?? defaultTitle} onChange={e => change({ title: e.target.value })} />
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
              {shortcuts.map(({ shortcut, label }) => (
                <button
                  key={shortcut}
                  className="btn btn--small"
                  disabled={shortcutDisabled(shortcut, decommissioned)}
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
                  className="btn btn--small"
                  onClick={() => change({ order: sortedOrder(sort, tasks, interventions) })}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="export-list">
              {listed.map(t => {
                const indicator = dueIndicator(t)
                return (
                  <label key={t.id} className="export-task">
                    <input
                      type="checkbox"
                      aria-label={t.name ?? ''}
                      checked={t.id != null && prefs.selected.includes(t.id)}
                      onChange={() => t.id != null && toggle(t.id)}
                    />
                    <span className="export-task__name">{t.name}</span>
                    {indicator && <span className={indicator.className}>{indicator.text}</span>}
                  </label>
                )
              })}
            </div>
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
      </header>
      <section className="report-doc__work">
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
