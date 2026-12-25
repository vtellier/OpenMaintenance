// A space's pages live under /s/<slug>/ (doc/gui/navigation.md, "URL
// structure"; doc/spaces.md, "Web addresses"). These are the rules that build
// and read those addresses, and choose the space `/` opens.

import type { DetailTab } from '@/lib/equipmentDetail'

/** An equipment's page, other than its detail: Edit, Update hours, Correct reading, Delete, Report. */
export type EquipmentView = 'edit' | 'hours' | 'correct-hours' | 'delete' | 'report'

/** A page of a space, read from its address under `/s/<slug>`. */
export type SpacePageKind =
  | { page: 'dashboard' }
  | { page: 'equipments' }
  | { page: 'history' }
  | { page: 'past-work', id: number }
  | { page: 'space' }
  | { page: 'space-delete' }
  | { page: 'equipment', id: number, view: 'detail', tab: DetailTab }
  | { page: 'equipment', id: number, view: EquipmentView }
  | { page: 'task', id: number }
  | { page: 'set-aside' }
  | { page: 'log' }
  | { page: 'search' }

/**
 * The address of a page of the space: `rest` is the page's path inside the
 * space (`/equipments`), none for the Dashboard.
 */
export function spacePath(slug: string, rest = ''): string {
  return '/s/' + slug + (rest === '' ? '/' : rest)
}

/**
 * The slug and the rest of the path (`/` for the Dashboard) of an address
 * under `/s/`, or null for any other address.
 */
export function parseSpaceAddress(pathname: string): { slug: string, rest: string } | null {
  const match = pathname.match(/^\/s\/([^/]+)(\/.*)?$/)
  if (!match) return null
  return { slug: match[1], rest: match[2] ?? '/' }
}

const equipmentDetailRe = /^\/equipments\/(\d+)(?:\/(history|documents|info))?$/
const taskRe = /^\/tasks\/(\d+)$/
const pastWorkRe = /^\/history\/(\d+)$/
const equipmentViews: ReadonlyArray<[RegExp, EquipmentView]> = [
  [/^\/equipments\/(\d+)\/edit$/, 'edit'],
  [/^\/equipments\/(\d+)\/edit\/hours$/, 'hours'],
  [/^\/equipments\/(\d+)\/edit\/hours\/correct$/, 'correct-hours'],
  [/^\/equipments\/(\d+)\/delete$/, 'delete'],
  [/^\/equipments\/(\d+)\/report$/, 'report'],
]

/** The page of a space that `rest` (its path inside the space) names, or null. */
export function spacePage(rest: string): SpacePageKind | null {
  if (rest === '/') return { page: 'dashboard' }
  if (rest === '/equipments') return { page: 'equipments' }
  if (rest === '/history') return { page: 'history' }
  if (rest === '/set-aside') return { page: 'set-aside' }
  if (rest === '/log') return { page: 'log' }
  if (rest === '/search') return { page: 'search' }
  if (rest === '/space') return { page: 'space' }
  if (rest === '/space/delete') return { page: 'space-delete' }
  for (const [re, view] of equipmentViews) {
    const match = rest.match(re)
    if (match) return { page: 'equipment', id: Number(match[1]), view }
  }
  const detail = rest.match(equipmentDetailRe)
  if (detail) return { page: 'equipment', id: Number(detail[1]), view: 'detail', tab: (detail[2] ?? '') as DetailTab }
  const task = rest.match(taskRe)
  if (task) return { page: 'task', id: Number(task[1]) }
  const pastWork = rest.match(pastWorkRe)
  if (pastWork) return { page: 'past-work', id: Number(pastWork[1]) }
  return null
}

/** Whether `rest` is the space's own page or its delete page, which are reached from Settings. */
export function isSpaceSettingsPage(rest: string): boolean {
  const page = spacePage(rest)?.page
  return page === 'space' || page === 'space-delete'
}

/**
 * The page an address from before v2.1.0 names (`/equipments`, `/history`,
 * `/equipments/12/edit`), or null. `/` is not one: it opens a space.
 */
export function legacySpacePage(pathname: string): SpacePageKind | null {
  if (pathname === '/') return null
  const page = isSpaceSettingsPage(pathname) ? null : spacePage(pathname)
  // The task page, the Can't do yet page, the Log work page, the past-work
  // page and the Search page are new (v3.0.0 and this release): no address
  // from before v2.1.0 names one.
  return page?.page === 'task' || page?.page === 'set-aside' || page?.page === 'log' || page?.page === 'past-work' || page?.page === 'search' ? null : page
}

/**
 * The space `/` opens (doc/gui/navigation.md, "Default landing"): the last one
 * used on this device while it is still one of the account's, otherwise the
 * first listed; null for an account in no space.
 */
export function landingSpace(spaces: ReadonlyArray<{ slug: string }>, lastUsed: string | null): string | null {
  if (lastUsed !== null && spaces.some(s => s.slug === lastUsed)) return lastUsed
  return spaces.length > 0 ? spaces[0].slug : null
}

/** Where `/` leads: a space, none (the account is in no space), or nowhere known (the list could not be read and no space is remembered). */
export type Landing = { kind: 'space', slug: string } | { kind: 'none' } | { kind: 'unreadable' }

/**
 * What `/` opens (doc/gui/navigation.md, "Default landing"). `spaces` is null
 * when the list could not be read: the last space used is then trusted, and
 * with none remembered the answer is `unreadable`, not `none`: a server error
 * must not tell the account it has no space.
 */
export function landingOf(spaces: ReadonlyArray<{ slug: string }> | null, lastUsed: string | null): Landing {
  const slug = spaces === null ? lastUsed : landingSpace(spaces, lastUsed)
  if (slug !== null) return { kind: 'space', slug }
  return spaces === null ? { kind: 'unreadable' } : { kind: 'none' }
}
