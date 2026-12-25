import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { EquipmentApi, GroupApi, InterventionApi, TaskApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { FullInterventionModal } from '@/components/FullInterventionModal'
import { Icon } from '@/components/icons'
import { apiToday, formatCalendarDate } from '@/lib/calendar-date'
import { equipmentLabel } from '@/lib/decommissioning'
import { byName, groupOptionLabel } from '@/lib/equipmentGroups'
import { interventionReadingsText } from '@/lib/format'
import { interventionTaskLabel } from '@/lib/interventions'
import {
  datesButtonText,
  filterValue,
  HISTORY_PAGE_SIZE,
  historyEmptyState,
  historyFiltersOf,
  historyHref,
  historyItemSubtitle,
  historyList,
  historyYearSections,
  parseFilterValue,
  stashHistoryView,
  stashedHistoryView,
  clearStashedHistoryView,
  visibleHistoryRows,
} from '@/lib/history'
import type { HistoryFilters } from '@/lib/history'
import type { InterventionFormSource } from '@/lib/interventionForm'
import { logWorkHref } from '@/lib/logWorkStep1'
import { replacedEquipmentIds } from '@/lib/meterReplacement'
import { pastWorkHref } from '@/lib/pastWork'
import { photoThumbnailUrl } from '@/lib/photos'
import { toEquipmentRow, toGroupRow, toInterventionRow, toTaskRow } from '@/lib/rows'
import type { EquipmentRow, GroupRow, InterventionRow, TaskRow } from '@/lib/rows'
import { spacePath } from '@/lib/spaceAddress'

const equipmentApi = new EquipmentApi(apiConfig)
const taskApi = new TaskApi(apiConfig)
const interventionApi = new InterventionApi(apiConfig)
const groupApi = new GroupApi(apiConfig)

interface HistoryRowProps {
  inv: InterventionRow
  equipments: EquipmentRow[]
  tasks: TaskRow[]
  /** The equipments with an hour-meter replacement: their rows also show total hours. */
  replacedEquipments: ReadonlySet<number>
  /** The address of the intervention's past-work page, which the row opens. */
  href: string
  /** Called when the row is opened, before the full page load: stashes the list's state. */
  onOpen: () => void
}

/**
 * One row of the History page (doc/gui/history.md, "History page"): its
 * picture (first photo, or a check mark), what was done, its equipment and
 * the start of its comment, its date on the right, and on a computer the
 * reading, the place and who did it. The row is a link that opens the
 * past-work page and carries no button: Edit and Delete live on that page
 * (#324, slice 3).
 */
function HistoryRow({ inv, equipments, tasks, replacedEquipments, href, onOpen }: HistoryRowProps) {
  const withTotal = inv.equipmentId != null && replacedEquipments.has(inv.equipmentId)
  return (
    <a className="history-item" href={href} onClick={onOpen}>
      <span className="history-item__thumb">
        {inv.photoUrl != null && inv.photoUrl !== ''
          ? <img className="history-item__photo" src={photoThumbnailUrl(inv.photoUrl)} alt="" />
          : <span className="history-item__check"><Icon name="check" /></span>}
      </span>
      <span className="history-item__text">
        <span className="history-item__title">{interventionTaskLabel(inv, tasks)}</span>
        <span className="history-item__subtitle">{historyItemSubtitle(inv, equipments, tasks)}</span>
      </span>
      <span className="history-item__reading">{interventionReadingsText(inv, withTotal)}</span>
      <span className="history-item__place">{inv.location ?? ''}</span>
      <span className="history-item__by">{inv.performedBy ?? ''}</span>
      <span className="history-item__date">{formatCalendarDate(inv.date)}</span>
    </a>
  )
}

/** Whether two filter sets name the same equipment or group and the same days. */
function sameFilters(a: HistoryFilters, b: HistoryFilters): boolean {
  return filterValue(a.filter) === filterValue(b.filter) && a.from === b.from && a.to === b.to
}

/**
 * History: every intervention, newest first, one section per year, with the
 * equipment (or group) and date filters in the address, "+ Log work", and
 * rows that open the past-work page (doc/gui/history.md). Editing and
 * deleting a job live on that page (#324, slice 3).
 */
export function HistoryPage({ slug }: { slug: string }) {
  const [equipments, setEquipments] = useState<EquipmentRow[]>([])
  const [groups, setGroups] = useState<GroupRow[]>([])
  const [tasks, setTasks] = useState<TaskRow[]>([])
  const [interventions, setInterventions] = useState<InterventionRow[]>([])
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  // The filters live in the address (?equipment=4, ?group=2, ?from=…&to=…),
  // read once on load and after every Back; a change pushes a new address.
  const [filters, setFilters] = useState<HistoryFilters>(() => historyFiltersOf(window.location.search))
  // The handler below reads the current filters through this ref: an effect
  // with no deps closes over the first render's state.
  const filtersRef = useRef(filters)
  const [showAll, setShowAll] = useState(false)
  // On a phone the date inputs hide behind the Dates button until it is opened.
  const [datesOpen, setDatesOpen] = useState(false)

  // What the intervention form is open for; null while it is closed. A new
  // log only: editing and deleting a job live on its past-work page.
  const [formSource, setFormSource] = useState<InterventionFormSource | null>(null)

  // Two reloads can overlap, and the older one's response can land last. Each
  // reload counts itself, and only the latest one sets state; leaving the page
  // counts too, so a reload still in flight when it goes sets nothing (#214,
  // as on Equipment detail, #196).
  const reloads = useRef(0)

  // Resolves to the equipments loaded, or null when the load failed or was
  // aborted. A reload a newer one has overtaken sets nothing, and resolves to
  // what it loaded all the same. A later success leaves a load error in place: kept on purpose
  // (React skill, "A reload shared by the effect and the handlers"); changing
  // it is its own issue.
  const reload = useCallback(async (signal?: AbortSignal): Promise<EquipmentRow[] | null> => {
    const call = ++reloads.current
    let fresh: EquipmentRow[] | null = null
    try {
      const [eqs, ts, invs, gs] = await Promise.all([
        equipmentApi.listEquipments({ slug }, { signal }),
        taskApi.listTasks({ slug, today: apiToday() }, { signal }),
        interventionApi.listInterventions({ slug }, { signal }),
        groupApi.listGroups({ slug }, { signal }),
      ])
      if (signal?.aborted) return null
      fresh = eqs.map(toEquipmentRow)
      if (call !== reloads.current) return fresh
      setGroups(gs.map(toGroupRow))
      setEquipments(fresh)
      setTasks(ts.map(toTaskRow))
      setInterventions(invs.map(toInterventionRow))
    } catch {
      if (signal?.aborted || call !== reloads.current) return null
      setLoadError('Failed to load history')
    }
    setLoaded(true)
    return fresh
  }, [slug])

  useEffect(() => {
    const controller = new AbortController()
    reload(controller.signal)
    return () => {
      controller.abort()
      reloads.current += 1
    }
  }, [reload])

  // A row opens the past-work page on a full page load, which loses the
  // list's state: the row stashed how many rows showed and the scroll
  // position, and Back returns to this address. Restore them once the list
  // is loaded — the rows Show more added first, so the scroll position has
  // the height to land on (navigation.md, "Pages below a section").
  const viewRestored = useRef(false)
  useEffect(() => {
    if (!loaded || viewRestored.current) return
    const view = stashedHistoryView(window.location.pathname + window.location.search)
    if (view === null) {
      viewRestored.current = true
      return
    }
    if (view.showAll && !showAll) {
      setShowAll(true)
      return
    }
    viewRestored.current = true
    clearStashedHistoryView()
    window.scrollTo(0, view.scrollY)
  }, [loaded, showAll])

  // Back and Forward return to the filters an address carried. A popstate
  // whose address carries the same filters sets nothing: the photo viewer
  // closes by popping the history entry it pushed, and a re-render here
  // would re-render the open form, whose viewer re-runs its own history
  // effect on the new onClose and so misses the popstate that was closing
  // it — the viewer would stay open.
  useEffect(() => {
    const onPopState = () => {
      const next = historyFiltersOf(window.location.search)
      if (sameFilters(filtersRef.current, next)) return
      filtersRef.current = next
      setFilters(next)
      setShowAll(false)
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  function applyFilters(next: HistoryFilters, replace = false) {
    filtersRef.current = next
    setFilters(next)
    setShowAll(false)
    // A date input changes keystroke by keystroke: its changes replace the
    // address, so typing pushes no browser history entry per keystroke. The
    // equipment filter, a single choice, pushes one, so Back returns to it.
    const href = historyHref(slug, next)
    if (replace) window.history.replaceState(null, '', href)
    else window.history.pushState(null, '', href)
  }

  // Once a new log is saved: close the form and reload the list.
  async function onFormSaved() {
    setFormSource(null)
    await reload()
  }

  let listContent: ReactNode = null
  if (loaded && !loadError) {
    const list = historyList(interventions, filters, equipments, tasks)
    if (list.length === 0) {
      const empty = historyEmptyState({
        interventionCount: interventions.length,
        equipmentCount: equipments.length,
        filters,
      })
      listContent = (
        <div className="page__empty">
          <p>{empty.text}</p>
          {empty.action === 'clear-filters' && (
            <button className="btn" style={{ marginTop: '12px' }} onClick={() => applyFilters({ filter: null, from: '', to: '' })}>
              Clear the filters
            </button>
          )}
          {empty.action === 'log-work' && (
            <a className="btn" style={{ marginTop: '12px', display: 'inline-flex' }} href={logWorkHref(slug, { taskId: null, equipmentId: null })}>
              Log work
            </a>
          )}
          {empty.action === 'add-equipment' && (
            <a className="btn" style={{ marginTop: '12px', display: 'inline-flex' }} href={spacePath(slug, '/equipments')}>
              Add your first equipment
            </a>
          )}
        </div>
      )
    } else {
      const replaced = replacedEquipmentIds(interventions)
      const sections = historyYearSections(visibleHistoryRows(list, showAll))
      listContent = (
        <>
          <div className="history-years">
            {sections.map(section => (
              <section key={section.year === '' ? 'undated' : section.year} className="history-year">
                {section.year !== '' && <h2>{section.year}</h2>}
                {section.rows.map(inv => (
                  <HistoryRow
                    key={inv.id}
                    inv={inv}
                    equipments={equipments}
                    tasks={tasks}
                    replacedEquipments={replaced}
                    href={pastWorkHref(slug, inv.id!)}
                    onOpen={() => stashHistoryView(window.location.pathname + window.location.search, { showAll, scrollY: window.scrollY })}
                  />
                ))}
              </section>
            ))}
          </div>
          {list.length > HISTORY_PAGE_SIZE && !showAll && (
            <button className="btn history-more" onClick={() => setShowAll(true)}>Show more</button>
          )}
        </>
      )
    }
  }

  return (
    <section className="page">
      <div className="page__header">
        <h1>History</h1>
        <button className="btn btn--accent" onClick={() => setFormSource({ new: { equipmentId: null } })}>+ Log work</button>
      </div>

      <div className="history-body">
        <div className="history-filters">
          <div className="form-field">
            <select aria-label="Equipment" value={filterValue(filters.filter)} onChange={e => applyFilters({ ...filters, filter: parseFilterValue(e.target.value) })}>
              <option value="">All equipment</option>
              {groups.length > 0 && (
                <optgroup label="Groups">
                  {[...groups].sort(byName).map(g => (
                    <option key={g.id} value={filterValue({ groupId: g.id! })}>{groupOptionLabel(g)}</option>
                  ))}
                </optgroup>
              )}
              <optgroup label="Equipment">
                {[...equipments].sort(byName).map(eq => (
                  // A decommissioned equipment is still listed, marked.
                  <option key={eq.id} value={filterValue({ equipmentId: eq.id! })}>{equipmentLabel(eq)}</option>
                ))}
              </optgroup>
            </select>
          </div>
          <button
            type="button"
            className="btn history-dates__toggle"
            aria-expanded={datesOpen}
            onClick={() => setDatesOpen(open => !open)}
          >
            {datesButtonText(filters)}
          </button>
          <div className={datesOpen ? 'history-dates history-dates--open' : 'history-dates'}>
            <div className="form-field">
              <label className="form-field__label" htmlFor="history-from">From</label>
              <input id="history-from" type="date" value={filters.from} onChange={e => applyFilters({ ...filters, from: e.target.value }, true)} />
            </div>
            <div className="form-field">
              <label className="form-field__label" htmlFor="history-to">To</label>
              <input id="history-to" type="date" value={filters.to} onChange={e => applyFilters({ ...filters, to: e.target.value }, true)} />
            </div>
          </div>
        </div>
        {!loaded && <p className="page__empty">Loading...</p>}
        {loadError && <div className="flash flash--error">{loadError}</div>}
        {listContent}
      </div>

      {formSource && (
        <FullInterventionModal
          slug={slug}
          source={formSource}
          equipments={equipments}
          tasks={tasks}
          interventions={interventions}
          onClose={() => setFormSource(null)}
          onSaved={onFormSaved}
        />
      )}
    </section>
  )
}
