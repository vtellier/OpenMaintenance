import type { CreateSpaceRequest } from '@generated/api/models/CreateSpaceRequest'
import type { Space } from '@generated/api/models/Space'
import type { SpaceDrawing } from '@generated/api/models/SpaceDrawing'
import type { SpaceRole } from '@generated/api/models/SpaceRole'
import { extractErrorMessage } from '@/lib/format'
import type { AccountView } from '@/lib/passwordForm'
import { compareNames } from '@/lib/locale'
import { parseSpaceAddress, spacePage, spacePath } from '@/lib/spaceAddress'
import { i18n } from '@lingui/core'

/**
 * What deleting or leaving a space resolves to when the server answers 404: the
 * address no longer names a space of the account's. It may have been deleted,
 * or an owner may have changed its address; the browser cannot tell, so it is
 * never reported as done.
 */
export const spaceGone = Symbol('spaceGone')

// The ways into the spaces: the switcher, the Spaces section of Settings and
// the New space dialog (doc/gui/navigation.md, "The space switcher";
// doc/gui/settings.md, "Spaces"; doc/gui/spaces.md, "New space"). Components
// only render what is below.

/**
 * Whether the navigation shows the space switcher: only for an account in two
 * spaces or more. `spaces` is null when the list could not be read. An open
 * instance has one space, so it never has one.
 */
export function showSwitcher(spaces: ReadonlyArray<Space> | null): boolean {
  return spaces !== null && spaces.length >= 2
}

/** Whether Settings shows its Spaces section: for a signed-in account, not on an open instance (doc/gui/settings.md, "Spaces"). */
export function showSpacesSection(view: AccountView | null): boolean {
  return view?.kind === 'signed-in'
}

/** A line of the switcher's menu. */
export interface SwitcherEntry {
  slug: string
  name: string
  /** The space's address, shown after its name when another space has the same name; otherwise null. */
  hint: string | null
  current: boolean
}

export function spacesByName<S extends { name: string }>(spaces: ReadonlyArray<S>): S[] {
  return [...spaces].sort((a, b) => compareNames(a.name, b.name, { sensitivity: 'accent' }))
}

/** The switcher's menu lines, by name: the current space marked, and the address added where two names are alike. */
export function switcherEntries(spaces: ReadonlyArray<Space>, currentSlug: string | null): SwitcherEntry[] {
  return spacesByName(spaces).map(s => ({
    slug: s.slug,
    name: s.name,
    hint: spaces.filter(other => other.name === s.name).length > 1 ? s.slug : null,
    current: s.slug === currentSlug,
  }))
}

/** What Space not found says (doc/gui/spaces.md, "Space not found"): the route's page, and a space page that finds its space gone. */
export const spaceNotFoundText = {
  heading: (): string => i18n._('Space not found.'),
  body: (): string => i18n._('This space does not exist, or you are not a member of it.'),
}

/**
 * Where picking another space leads: the same section in it (Dashboard,
 * Equipments, History). From any other page (an equipment's, the space's own,
 * Settings, a page of no space) its Dashboard.
 */
export function switchTarget(slug: string, currentPath: string): string {
  const inside = parseSpaceAddress(currentPath)
  const page = inside ? spacePage(inside.rest)?.page : undefined
  return spacePath(slug, page === 'equipments' || page === 'history' ? inside!.rest : '')
}

/** The page of a space's own settings: name, address, members (doc/gui/spaces.md, "Space page"). */
export function spaceSettingsPath(slug: string): string {
  return spacePath(slug, '/space')
}

/** "owner" or "member"; an open instance's space has no role, which Settings never shows. */
export function roleText(role: SpaceRole | null | undefined): string {
  return role === 'owner' ? i18n._('owner') : i18n._('member')
}

/** A row of Settings → Spaces. */
export interface SpaceRow {
  slug: string
  name: string
  role: string
  /** The space's own page. */
  href: string
}

export function spaceRowOf(space: Space): SpaceRow {
  return { slug: space.slug, name: space.name, role: roleText(space.role), href: spaceSettingsPath(space.slug) }
}

export function spaceRowsOf(spaces: ReadonlyArray<Space>): SpaceRow[] {
  return spacesByName(spaces).map(spaceRowOf)
}

/** A name is all the New space dialog requires; the browser's `maxLength` keeps it to 100 characters. */
export function canCreateSpace(name: string): boolean {
  return name.trim() !== ''
}

export const MAX_SPACE_NAME = 100

/** The drawings a space's header can show, None the default (doc/spaces.md, "Drawing"). */
export function drawingOptions(): { value: SpaceDrawing; label: string }[] {
  return [
    { value: 'boat', label: i18n._('Boat') },
    { value: 'car', label: i18n._('Car') },
    { value: 'house', label: i18n._('House') },
    { value: 'none', label: i18n._('None') },
  ]
}

/** The part of the generated SpacesApi that creates a space. */
export interface SpaceCreator {
  createSpace(req: { createSpaceRequest: CreateSpaceRequest }): Promise<Space>
}

/**
 * Creates the space, its name trimmed and its drawing (none when absent).
 * Resolves to the space created, or to the reason it failed, as the server
 * gives it. Call only when canCreateSpace.
 */
export async function saveNewSpace(name: string, api: SpaceCreator, drawing?: SpaceDrawing): Promise<{ space: Space } | { error: string }> {
  try {
    return { space: await api.createSpace({ createSpaceRequest: { name: name.trim(), drawing } }) }
  } catch (err: unknown) {
    return { error: await extractErrorMessage(err, i18n._('Could not create the space. Try again.')) }
  }
}
