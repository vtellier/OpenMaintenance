import { parseSpaceAddress, spacePath } from '@/lib/spaceAddress'

// The app's four sections, in the desktop navbar and the mobile tab bar
// (doc/gui/navigation.md). Components only render them.

/**
 * Whether the section at `sectionPath` is the one to highlight on the page at
 * `currentPath`. The Dashboard (`/`) only on `/` itself; any other section on
 * its own path and every path under it, so an equipment page highlights
 * Equipments. The match is on the start of the path, so `/settingsx` highlights
 * Settings too.
 */
export function isActiveSection(sectionPath: string, currentPath: string): boolean {
  if (sectionPath === '/') return currentPath === '/'
  return currentPath.startsWith(sectionPath)
}

/** A link of the navigation: the desktop navbar and the phone's tab bar show the same four. */
export interface NavSection {
  label: string
  icon: string
  href: string
  active: boolean
}

// `path` is the section's page inside the space, or, for Settings, its own address.
const sections = [
  { path: '/', label: 'Dashboard', icon: '📊', inSpace: true },
  { path: '/equipments', label: 'Equipments', icon: '📦', inSpace: true },
  { path: '/history', label: 'History', icon: '🕘', inSpace: true },
  { path: '/settings', label: 'Settings', icon: '⚙️', inSpace: false },
]

/**
 * The four sections for the page at `currentPath` (doc/gui/navigation.md).
 * Dashboard, Equipments and History link to the current space's pages;
 * Settings belongs to no space. With no current space (an account in none),
 * the space sections link to `/`, which says what to do. A page under
 * `/s/<slug>/` highlights the section its path inside the space starts like; the space page and its delete page highlight Settings.
 */
export function navSections(slug: string | null, currentPath: string): NavSection[] {
  const inside = parseSpaceAddress(currentPath)
  // The space page and its delete page are reached from Settings.
  const inSpaceSettings = inside !== null && (inside.rest === '/space' || inside.rest.startsWith('/space/'))
  return sections.map(s => {
    if (!s.inSpace) return { label: s.label, icon: s.icon, href: s.path, active: isActiveSection(s.path, currentPath) || inSpaceSettings }
    return {
      label: s.label,
      icon: s.icon,
      href: slug === null ? '/' : spacePath(slug, s.path === '/' ? '' : s.path),
      active: isActiveSection(s.path, inside ? inside.rest : currentPath),
    }
  })
}
