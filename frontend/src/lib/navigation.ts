import type { IconName } from '@/components/icons'
import { isSpaceSettingsPage, parseSpaceAddress, spacePath } from '@/lib/spaceAddress'

// The entries of the navigation of the new look (doc/gui/navigation.md,
// "Navigation pattern (responsive)"; the words of doc/gui/design.md, "Words on
// screen"). Components only render them.
//
// The switch is on the viewport's width, 1024 px: from it up the top bar, below
// it the bottom tabs. Search is left out of both until its screen exists; on a
// phone Settings is the gear at the top right of Home, not a tab. Log work is
// an action, not a link: until its screen exists it opens the present form, so
// its entry has no address.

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

/** An entry of the navigation: a link of the top bar or a tab of the bottom bar. */
export interface NavEntry {
  label: string
  icon: IconName
  /** The link's address; null for the Log work action, which opens the present form. */
  href: string | null
  active: boolean
}

// `path` is the section's page inside the space, or, for Settings, its own address.
const sections: ReadonlyArray<{ path: string, label: string, icon: IconName, inSpace: boolean }> = [
  { path: '/', label: 'Home', icon: 'home', inSpace: true },
  { path: '/equipments', label: 'Equipment', icon: 'box', inSpace: true },
  { path: '/history', label: 'History', icon: 'clock', inSpace: true },
  { path: '/settings', label: 'Settings', icon: 'gear', inSpace: false },
]

/** The Log work action, after the sections of the top bar and in the middle of the bottom tabs. */
const logWork: NavEntry = { label: 'Log work', icon: 'plus', href: null, active: false }

/**
 * The entries of the navigation for the page at `currentPath`
 * (doc/gui/navigation.md). Home, Equipment and History link to the current
 * space's pages; Settings belongs to no space. With no current space (an
 * account in none), the space sections link to `/`, which says what to do. A
 * page under `/s/<slug>/` highlights the section its path inside the space
 * starts like; the space page and its delete page highlight Settings. Log work
 * is never the highlighted section: it is an action, and with no current space
 * (an account in none) it is left out: there is nothing to log work on.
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
      }
    })
  if (slug === null) return list
  return withSettings ? [...list, logWork] : [list[0], list[1], logWork, list[2]]
}

/**
 * The top bar's entries, 1024 px and wider (doc/gui/navigation.md): Home,
 * Equipment, History, Settings, then the Log work button. The space switcher
 * comes first when the account has two spaces or more, and the search box
 * after Settings — left out until its screen exists. The component renders
 * them; the switcher and the search box are not entries here.
 */
export function topBarEntries(slug: string | null, currentPath: string): NavEntry[] {
  return entries(slug, currentPath, true)
}

/**
 * The bottom tabs' entries, narrower than 1024 px (doc/gui/navigation.md):
 * Home, Equipment, Log work in the middle, History. Settings is the gear at
 * the top right of Home and Search is left out until its screen exists, so
 * neither is a tab. Log work is highlighted, as the spec asks.
 */
export function bottomTabEntries(slug: string | null, currentPath: string): NavEntry[] {
  return entries(slug, currentPath, false)
}
