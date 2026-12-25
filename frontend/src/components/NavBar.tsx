import type { Space } from '@generated/api/models/Space'
import { Icon } from '@/components/icons'
import { SpaceSwitcher } from '@/components/SpaceSwitcher'
import { bottomTabEntries, logWorkPageOpen, topBarEntries } from '@/lib/navigation'
import type { NavEntry } from '@/lib/navigation'
import { showSwitcher } from '@/lib/spaces'

interface NavBarProps {
  /** The page's pathname, for the highlight. */
  currentPath: string
  /** The current space, which Home, Equipment and History open; null for an account in none. */
  slug: string | null
  /** The account's spaces; null when the list could not be read. The switcher shows from two on. */
  spaces: ReadonlyArray<Space> | null
}

/**
 * The app's navigation of the new look (doc/gui/navigation.md, "Navigation
 * pattern (responsive)"): the top bar from 1024 px up (the space switcher
 * first when the account has two spaces or more, then Home, Equipment,
 * History, Settings, then the Log work button) and the bottom tabs below
 * (Home, Equipment, Log work in the middle, History, Search). `style.css`
 * shows one or the other by the viewport's width. The top bar's search box is
 * not one of these entries; on a phone Settings is the gear at the top right
 * of Home.
 *
 * Log work is an action, styled as one, but a link like the others: it opens
 * the Log work page of the current space. While that page is open the tabs
 * hide on a phone, so its own button has the place (logWorkPageOpen).
 */
export function NavBar({ currentPath, slug, spaces }: NavBarProps) {
  const top = topBarEntries(slug, currentPath)
  const tabs = bottomTabEntries(slug, currentPath)
  const switcher = spaces !== null && showSwitcher(spaces)
    ? <SpaceSwitcher spaces={spaces} currentSlug={slug} currentPath={currentPath} />
    : null

  return (
    <div className={logWorkPageOpen(slug, currentPath) ? 'nav nav--log-open' : 'nav'}>
      <header className="navbar-desktop">
        <div className="navbar-desktop__inner">
          {switcher}
          <nav className="navbar__links" aria-label="Main">
            {top.map(e => topEntry(e))}
          </nav>
        </div>
      </header>
      <nav className="navbar-mobile" aria-label="Main">
        {tabs.map(e => tabEntry(e))}
      </nav>
    </div>
  )
}

/** An entry of the top bar: a section link, or the Log work link last, styled as the action it is. */
function topEntry(e: NavEntry) {
  if (e.logWork) {
    return (
      <a key={e.label} href={e.href} className="button button--main navbar__log">
        {e.label}
      </a>
    )
  }
  return (
    <a key={e.label} href={e.href} className={'navbar__link' + (e.active ? ' active' : '')} aria-current={e.active ? 'page' : undefined}>
      {e.label}
    </a>
  )
}

/** A tab of the bottom bar: a section link with its icon, or the Log work link in the middle, highlighted. */
function tabEntry(e: NavEntry) {
  if (e.logWork) {
    return (
      <a key={e.label} href={e.href} className="tabbar__tab tabbar__tab--log">
        <span className="tabbar__icon"><Icon name={e.icon} /></span>
        <span className="tabbar__label">{e.label}</span>
      </a>
    )
  }
  return (
    <a key={e.label} href={e.href} className={'tabbar__tab' + (e.active ? ' active' : '')} aria-current={e.active ? 'page' : undefined}>
      <span className="tabbar__icon"><Icon name={e.icon} /></span>
      <span className="tabbar__label">{e.label}</span>
    </a>
  )
}
