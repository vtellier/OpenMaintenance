import type { Space } from '@generated/api/models/Space'
import type { SpaceDrawing } from '@generated/api/models/SpaceDrawing'
import type { SpaceRole } from '@generated/api/models/SpaceRole'
import type { UpdateSpaceRequest } from '@generated/api/models/UpdateSpaceRequest'
import { i18n } from '@lingui/core'
import { failureOf } from '@/lib/accountFailure'
import { addressTakenText } from '@/lib/refusals'
import { isSpaceSettingsPage, parseSpaceAddress } from '@/lib/spaceAddress'

// The space page's name and address, and which screen a space's own address
// shows (doc/gui/spaces.md, "Space page", "Delete page"). The page only renders.

/** What `/s/<slug>/space` and `/s/<slug>/space/delete` show, given the account's role in the space. */
export type SpaceScreen = 'space' | 'space-delete' | 'not-found'

/**
 * An open instance's one space has no role: it cannot be renamed, shared or
 * deleted, so neither page exists there. A member who opens the delete page
 * gets the space page instead.
 */
export function spaceScreen(page: 'space' | 'space-delete', role: SpaceRole | null | undefined): SpaceScreen {
  if (role !== 'owner' && role !== 'member') return 'not-found'
  return page === 'space-delete' && role !== 'owner' ? 'space' : page
}

/** Whether the account is an owner of the space: only an owner renames it, invites, changes roles and deletes it. */
export function isOwner(space: Pick<Space, 'role'>): boolean {
  return space.role === 'owner'
}

/** The rules of an address, which the browser checks before sending and the server checks again. */
export function addressHint(): string {
  return i18n._('2 to 40 characters: a–z, 0–9 and -, not at the start or the end.')
}

export function isValidSlug(slug: string): boolean {
  return /^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$/.test(slug)
}

/** What an owner edits on the space page. */
export interface SpaceForm {
  name: string
  slug: string
  drawing: SpaceDrawing
}

export function spaceFormOf(space: Space): SpaceForm {
  return { name: space.name, slug: space.slug, drawing: space.drawing ?? 'none' }
}

/** Save is enabled once something changed, and what changed follows the rules. */
export function canSaveSpace(saved: Space, form: SpaceForm): boolean {
  const savedDrawing = saved.drawing ?? 'none'
  const changed = form.name !== saved.name || form.slug !== saved.slug || form.drawing !== savedDrawing
  return changed && form.name.trim() !== '' && isValidSlug(form.slug)
}

/** The warning shown while the address differs from the saved one; null otherwise. */
export function addressWarning(saved: Space, form: SpaceForm): string | null {
  return form.slug === saved.slug
    ? null
    : i18n._("Links to this space's pages will stop working. Links to an equipment keep working.")
}

/** The part of the generated SpacesApi that renames a space and changes its address. */
export interface SpaceUpdater {
  updateSpace(req: { slug: string, updateSpaceRequest: UpdateSpaceRequest }): Promise<Space>
}

/** How a save failed. `lost` says the account's standing changed: it is no longer an owner, or the space is gone. */
export type SaveSpaceResult =
  | { space: Space }
  | { field: 'name' | 'address' | null, error: string }
  | { lost: 'not-owner' | 'not-found' }

/**
 * Saves the name, the address and the drawing of the space at `slug`.
 * Resolves to the space saved, the reason and the field to show it under, or
 * `lost`. Call only when canSaveSpace.
 */
export async function saveSpace(slug: string, form: SpaceForm, api: SpaceUpdater): Promise<SaveSpaceResult> {
  try {
    return { space: await api.updateSpace({ slug, updateSpaceRequest: { name: form.name.trim(), slug: form.slug, drawing: form.drawing } }) }
  } catch (err: unknown) {
    const failure = await failureOf(err, { fallback: i18n._('Could not save the space. Try again.') })
    if (failure.status === 403) return { lost: 'not-owner' }
    if (failure.status === 404) return { lost: 'not-found' }
    if (failure.status === 409) return { field: 'address', error: addressTakenText() }
    if (failure.status === 400) {
      const aboutName = failure.code?.startsWith('space_name_') ?? /^name\b/i.test(failure.message)
      return { field: aboutName ? 'name' : 'address', error: failure.message }
    }
    return { field: null, error: failure.message }
  }
}

/**
 * Where ← Back leads: the page the space page was opened from, or Settings when
 * it was opened from a link (no referrer, another site). A space's own pages
 * lead to Settings too: after a save the page's old address is the referrer.
 */
export function backHref(referrer: string, origin: string): string {
  const fallback = '/settings'
  if (referrer === '') return fallback
  let url: URL
  try {
    url = new URL(referrer)
  } catch {
    return fallback
  }
  if (url.origin !== origin) return fallback
  const inside = parseSpaceAddress(url.pathname)
  if (inside && isSpaceSettingsPage(inside.rest)) return fallback
  if (url.pathname === '/sign-in') return fallback
  // `//host/path` as a link target leaves for another site.
  if (url.pathname.startsWith('//')) return fallback
  return url.pathname + url.search
}

/** What a save adds to the address it moves to, so that page says "Saved." (a full page load loses state). */
export const savedHash = '#saved'

export function wasJustSaved(hash: string): boolean {
  return hash === savedHash
}
