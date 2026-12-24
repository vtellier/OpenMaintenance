import { useState } from 'react'
import type { Space } from '@generated/api/models/Space'
import { EquipmentApi, InterventionApi, TaskApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { FullInterventionModal } from '@/components/FullInterventionModal'
import { Icon } from '@/components/icons'
import { Message } from '@/components/Message'
import { SpaceSwitcher } from '@/components/SpaceSwitcher'
import { apiToday } from '@/lib/calendar-date'
import { bottomTabEntries, topBarEntries } from '@/lib/navigation'
import type { NavEntry } from '@/lib/navigation'
import { toEquipmentRow, toInterventionRow, toTaskRow } from '@/lib/rows'
import type { EquipmentRow, InterventionRow, TaskRow } from '@/lib/rows'
import { showSwitcher } from '@/lib/spaces'

const equipmentApi = new EquipmentApi(apiConfig)
const taskApi = new TaskApi(apiConfig)
const interventionApi = new InterventionApi(apiConfig)

interface NavBarProps {
  /** The page's pathname, for the highlight. */
  currentPath: string
  /** The current space, which Home, Equipment and History open; null for an account in none. */
  slug: string | null
  /** The account's spaces; null when the list could not be read. The switcher shows from two on. */
  spaces: ReadonlyArray<Space> | null
}

/** The data the present form Log work opens needs, loaded once when it opens. */
interface LogFormData {
  equipments: EquipmentRow[]
  tasks: TaskRow[]
  interventions: InterventionRow[]
}

/**
 * The app's navigation of the new look (doc/gui/navigation.md, "Navigation
 * pattern (responsive)"): the top bar from 1024 px up (the space switcher
 * first when the account has two spaces or more, then Home, Equipment,
 * History, Settings, then the Log work button) and the bottom tabs below
 * (Home, Equipment, Log work in the middle, History). `style.css` shows one
 * or the other by the viewport's width. Search is left out of both until its
 * screen exists; on a phone Settings is the gear at the top right of Home.
 *
 * Log work is an action, not a link: until its screen exists it opens the
 * present form, whose data this loads when it opens. While the form is open
 * the tabs hide on a phone, so its own button has the place.
 */
export function NavBar({ currentPath, slug, spaces }: NavBarProps) {
  const top = topBarEntries(slug, currentPath)
  const tabs = bottomTabEntries(slug, currentPath)
  const switcher = spaces !== null && showSwitcher(spaces)
    ? <SpaceSwitcher spaces={spaces} currentSlug={slug} currentPath={currentPath} />
    : null

  // The present form Log work opens; null while it is closed.
  const [logData, setLogData] = useState<LogFormData | null>(null)
  const [logLoading, setLogLoading] = useState(false)
  const [logError, setLogError] = useState<string | null>(null)

  async function onLogWork() {
    if (slug === null || logLoading || logData !== null) return
    setLogLoading(true)
    setLogError(null)
    try {
      const [eqs, ts, invs] = await Promise.all([
        equipmentApi.listEquipments({ slug }),
        taskApi.listTasks({ slug, today: apiToday() }),
        interventionApi.listInterventions({ slug }),
      ])
      setLogData({
        equipments: eqs.map(toEquipmentRow),
        tasks: ts.map(toTaskRow),
        interventions: invs.map(toInterventionRow),
      })
    } catch {
      setLogError('Could not open the form. Try again.')
    }
    setLogLoading(false)
  }

  // A new log never leaves the reading in doubt, so the question the form
  // answers with is never asked here; the page reloads with the fresh data.
  function onLogSaved() {
    setLogData(null)
    window.location.reload()
  }

  return (
    <div className={logData !== null ? 'nav nav--log-open' : 'nav'}>
      <header className="navbar-desktop">
        <div className="navbar-desktop__inner">
          {switcher}
          <nav className="navbar__links" aria-label="Main">
            {top.map(e => topEntry(e, onLogWork, logLoading))}
          </nav>
        </div>
      </header>
      <nav className="navbar-mobile" aria-label="Main">
        {tabs.map(e => tabEntry(e, onLogWork, logLoading))}
      </nav>
      {logData !== null && slug !== null && (
        <FullInterventionModal
          slug={slug}
          source={{ new: { equipmentId: null } }}
          equipments={logData.equipments}
          tasks={logData.tasks}
          interventions={logData.interventions}
          onClose={() => setLogData(null)}
          onSaved={onLogSaved}
        />
      )}
      <Message text={logError} onExpire={() => setLogError(null)} />
    </div>
  )
}

/** An entry of the top bar: a section link, or the Log work button last. */
function topEntry(e: NavEntry, onLogWork: () => void, loading: boolean) {
  if (e.href === null) {
    return (
      <button key={e.label} type="button" className="button button--main navbar__log" onClick={onLogWork} disabled={loading}>
        {e.label}
      </button>
    )
  }
  return (
    <a key={e.label} href={e.href} className={'navbar__link' + (e.active ? ' active' : '')} aria-current={e.active ? 'page' : undefined}>
      {e.label}
    </a>
  )
}

/** A tab of the bottom bar: a section link with its icon, or the Log work button in the middle, highlighted. */
function tabEntry(e: NavEntry, onLogWork: () => void, loading: boolean) {
  if (e.href === null) {
    return (
      <button key={e.label} type="button" className="tabbar__tab tabbar__tab--log" onClick={onLogWork} disabled={loading}>
        <span className="tabbar__icon"><Icon name={e.icon} /></span>
        <span className="tabbar__label">{e.label}</span>
      </button>
    )
  }
  return (
    <a key={e.label} href={e.href} className={'tabbar__tab' + (e.active ? ' active' : '')} aria-current={e.active ? 'page' : undefined}>
      <span className="tabbar__icon"><Icon name={e.icon} /></span>
      <span className="tabbar__label">{e.label}</span>
    </a>
  )
}
