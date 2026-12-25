import type { IconName } from '@/components/icons'
import { isSpaceSettingsPage, parseSpaceAddress, spacePath } from '@/lib/spaceAddress'
import { TOUR_TARGET } from '@/lib/tour'

// The entries of the navigation of the new look (doc/gui/navigation.md,
// "Navigation pattern (responsive)"; the words of doc/gui/design.md, "Words on
// screen"). Components only render them.
//
// The switch is on the viewport's width, 1024 px: from it up the top bar, below
// it the bottom tabs. Search is a tab of the bottom bar, which opens the
// space's Search page; the top bar's search box is not one of these entries.
// On a phone Settings is the gear at the top right of Home, not a tab. Log work
// is an action, styled as one, but a link like the others: it opens the Log work
// page of the current space, or `/` with no current space. While that page is
// open the tabs hide on a phone, so its own button has the place (logWorkPageOpen).

/**
 * Whether the section at `sectionPath` is the one to highlight on the page at
 * `currentPath`. Home (`/`) only on `/` itself; any other section on its own
 * path and every path under it, so an equipment page highlights Equipment. The
 * match is on the start of the path, so `/settingsx` highlights Settings too.
 */
export function isActiveSection(sectionPath: string, currentPath: string): boolean {
  if (sectionPath === '/') return currentPath === '/'
  return currentPath.startsWith(sectionPath)
}

/**
 * Whether the page at `currentPath` is the current space's Log work page,
 * whose own button takes the place of the bottom tabs on a phone while it is
 * open (doc/gui/navigation.md): the component hides the tabs by this rule.
 * Back leaves the page, and the tabs come back.
 */
export function logWorkPageOpen(slug: string | null, currentPath: string): boolean {
  return slug !== null && currentPath === spacePath(slug, '/log')
}

/**
 * Where Back on a page below a section leads (navigation.md, "Pages below a
 * section"): the page the user came from when it was in the app, otherwise
 * the page above it, given as `aboveHref`. A referrer of another site, the
 * sign-in page or an address off the app leads to the page above too.
 */
export function backHref(referrer: string, origin: string, aboveHref: string): string {
  if (referrer === '') return aboveHref
  let url: URL
  try {
    url = new URL(referrer)
  } catch {
    return aboveHref
  }
  if (url.origin !== origin) return aboveHref
  if (url.pathname === '/sign-in') return aboveHref
  // `//host/path` as a link target leaves for another site.
  if (url.pathname.startsWith('//')) return aboveHref
  return url.pathname + url.search
}

/** An entry of the navigation: a link of the top bar or a tab of the bottom bar. */
export interface NavEntry {
  label: string
  icon: IconName
  /** The link's address. */
  href: string
  active: boolean
  /** The Log work entry, which the bars style as the action it is (doc/gui/navigation.md). */
  logWork?: boolean
  /** The tour step that points at this entry, as a `data-tour` key (doc/gui/dashboard.md, "Tour"). */
  tour?: string
}

// `path` is the section's page inside the space, or, for Settings, its own address.
const sections: ReadonlyArray<{ path: string, label: string, icon: IconName, inSpace: boolean, tour?: string }> = [
  { path: '/', label: 'Home', icon: 'home', inSpace: true },
  { path: '/equipments', label: 'Equipment', icon: 'box', inSpace: true, tour: TOUR_TARGET.equipmentNav },
  { path: '/history', label: 'History', icon: 'clock', inSpace: true },
  { path: '/settings', label: 'Settings', icon: 'gear', inSpace: false },
]

/** The Log work action, after the sections of the top bar and in the middle of the bottom tabs: a link to the space's Log work page, or to `/` with no current space (doc/gui/spaces.md, "Create your first space"). */
function logWork(slug: string | null): NavEntry {
  return { label: 'Log work', icon: 'plus', href: slug === null ? '/' : spacePath(slug, '/log'), active: false, logWork: true, tour: TOUR_TARGET.logWork }
}

/**
 * The entries of the navigation for the page at `currentPath`
 * (doc/gui/navigation.md). Home, Equipment and History link to the current
 * space's pages; Settings belongs to no space. With no current space (an
 * account in none), the space sections link to `/`, which says what to do. A
 * page under `/s/<slug>/` highlights the section its path inside the space
 * starts like; the space page and its delete page highlight Settings. Log work
 * is never the highlighted section: it is an action, and with no current space
 * (an account in none) it leads to `/`, as the space sections do
 * (doc/gui/spaces.md, "Create your first space").
 */
function entries(slug: string | null, currentPath: string, withSettings: boolean): NavEntry[] {
  const inside = parseSpaceAddress(currentPath)
  // The space page and its delete page are reached from Settings.
  const inSpaceSettings = inside !== null && isSpaceSettingsPage(inside.rest)
  // The path a page highlights its section by: a task page highlights
  // Equipment, the section its equipment belongs to, and the Can't do yet
  // page highlights Home (navigation.md, "Navigation pattern"); every other
  // page highlights by its own path.
  const highlighted = inside !== null && inside.rest.startsWith('/tasks/')
    ? '/equipments' + inside.rest.slice('/tasks'.length)
    : inside !== null && inside.rest === '/set-aside'
      ? '/'
      : inside?.rest
  const list = sections
    .filter(s => withSettings || s.inSpace)
    .map(s => {
      if (!s.inSpace) {
        return { label: s.label, icon: s.icon, href: s.path, active: isActiveSection(s.path, currentPath) || inSpaceSettings }
      }
      return {
        label: s.label,
        icon: s.icon,
        href: slug === null ? '/' : spacePath(slug, s.path === '/' ? '' : s.path),
        active: isActiveSection(s.path, highlighted ?? currentPath),
        tour: s.tour,
      }
    })
  if (withSettings) return [...list, logWork(slug)]
  // The bottom tabs: Home, Equipment, Log work in the middle, History, and
  // Search, which opens the space's Search page (doc/gui/navigation.md).
  const tabs = [list[0], list[1], logWork(slug), list[2]]
  const search: NavEntry = {
    label: 'Search',
    icon: 'search',
    href: slug === null ? '/' : spacePath(slug, '/search'),
    active: isActiveSection('/search', highlighted ?? currentPath),
    tour: TOUR_TARGET.searchTab,
  }
  return [...tabs, search]
}

/**
 * The top bar's entries, 1024 px and wider (doc/gui/navigation.md): Home,
 * Equipment, History, Settings, then the Log work button, a link to the
 * space's Log work page. The space switcher comes first when the account has
 * two spaces or more. The top bar's search box is not one of these entries.
 * The component renders them; the switcher and the search box are not entries
 * here.
 */
export function topBarEntries(slug: string | null, currentPath: string): NavEntry[] {
  return entries(slug, currentPath, true)
}

/**
 * The bottom tabs' entries, narrower than 1024 px (doc/gui/navigation.md):
 * Home, Equipment, Log work in the middle, History, Search. Settings is the
 * gear at the top right of Home, not a tab. Log work links to the space's Log
 * work page, styled highlighted as the spec asks, and is never the highlighted
 * section; Search opens the space's Search page and is highlighted on it.
 */
export function bottomTabEntries(slug: string | null, currentPath: string): NavEntry[] {
  return entries(slug, currentPath, false)
}
