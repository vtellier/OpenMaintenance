import type { SpaceMember } from '@generated/api/models/SpaceMember'
import type { SetSpaceMemberRoleRequest } from '@generated/api/models/SetSpaceMemberRoleRequest'
import { failureOf } from '@/lib/accountFailure'

// The space page's members, leaving, and the delete page (doc/gui/spaces.md,
// "Members", "Leave the space", "Delete page"). The page only renders.

// ── Members ──

/** A row of the members list: owners first, then by username, as the server gives them. */
export interface MemberRow {
  username: string
  role: 'owner' | 'member'
  /** The account's own row, shown with "(you)". */
  you: boolean
}

export function memberRowsOf(members: ReadonlyArray<SpaceMember>, me: string | null): MemberRow[] {
  return members.map(m => ({ username: m.username, role: m.role, you: m.username === me }))
}

/**
 * What an owner can do to a member. `step-down` is Make member on one's own
 * row, which asks first; `make-member` on another owner is applied at once.
 */
export type MemberAction = 'make-owner' | 'make-member' | 'step-down' | 'remove'

/** The actions in a row's menu (⋯), in order; none for a member, who has no menu. */
export function memberActions(row: MemberRow, iAmOwner: boolean): MemberAction[] {
  if (!iAmOwner) return []
  // An owner's own row has no Remove: Leave the space does that.
  if (row.you) return row.role === 'owner' ? ['step-down'] : []
  return row.role === 'owner' ? ['make-member', 'remove'] : ['make-owner', 'remove']
}

export interface MemberActionInfo {
  /** The menu item. */
  label: string
  /** The confirmation's title. */
  title: string
  /** The confirmation's question: about `username`, in the space called `spaceName`. */
  text: (username: string, spaceName: string) => string
  /** The confirmation's button. */
  confirmLabel: string
  danger: boolean
  /** False: the action is applied at once. */
  needsConfirmation: boolean
}

export const memberActionInfo: Record<MemberAction, MemberActionInfo> = {
  'make-owner': {
    label: 'Make owner',
    title: 'Make owner',
    text: (username, spaceName) => `Make ${username} an owner of ${spaceName}? An owner invites and removes people, changes roles, renames the space and deletes it.`,
    confirmLabel: 'Make owner',
    danger: false,
    needsConfirmation: true,
  },
  'make-member': {
    label: 'Make member',
    title: 'Make member',
    text: () => '',
    confirmLabel: 'Make member',
    danger: false,
    needsConfirmation: false,
  },
  'step-down': {
    label: 'Make member',
    title: 'Stop being an owner',
    text: (_username, spaceName) => `Stop being an owner of ${spaceName}? You will no longer invite people, change roles, rename or delete the space. Another owner can make you one again.`,
    confirmLabel: 'Make member',
    danger: false,
    needsConfirmation: true,
  },
  remove: {
    label: 'Remove',
    title: 'Remove member',
    text: (username, spaceName) => `Remove ${username} from ${spaceName}? ${username} loses access to its data at once, on every device. The data stays.`,
    confirmLabel: 'Remove',
    danger: true,
    needsConfirmation: true,
  },
}

/** The part of the generated SpacesApi that changes and ends memberships. */
export interface MemberChanger {
  setSpaceMemberRole(req: { slug: string, username: string, setSpaceMemberRoleRequest: SetSpaceMemberRoleRequest }): Promise<unknown>
  removeSpaceMember(req: { slug: string, username: string }): Promise<unknown>
}

/** What a failed members request says; a `409` is the last owner's, in the server's words. */
async function memberReason(err: unknown, fallback: string): Promise<string> {
  const failure = await failureOf(err, {
    fallback,
    byStatus: { 403: 'Only an owner can do this.', 404: 'This account is no longer in the space.' },
  })
  return failure.message
}

/**
 * Applies an action to the member `username` of the space at `slug`. Resolves
 * to null on success, or to the reason it failed.
 */
export async function runMemberAction(action: MemberAction, slug: string, username: string, api: MemberChanger): Promise<string | null> {
  try {
    if (action === 'remove') await api.removeSpaceMember({ slug, username })
    else await api.setSpaceMemberRole({ slug, username, setSpaceMemberRoleRequest: { role: action === 'make-owner' ? 'owner' : 'member' } })
    return null
  } catch (err: unknown) {
    return memberReason(err, 'Could not change the member. Try again.')
  }
}

// ── Leaving ──

export const lastOwnerLeaveMessage = 'You are the last owner. Make someone else an owner first, or delete the space.'

/** The part of the generated SpacesApi that removes a member. */
export interface MemberRemover {
  removeSpaceMember(req: { slug: string, username: string }): Promise<unknown>
}

/** The account leaves the space at `slug`. Resolves to null on success, or to the reason it failed. */
export async function leaveSpace(slug: string, me: string, api: MemberRemover): Promise<string | null> {
  try {
    await api.removeSpaceMember({ slug, username: me })
    return null
  } catch (err: unknown) {
    const failure = await failureOf(err, { fallback: 'Could not leave the space. Try again.', byStatus: { 409: lastOwnerLeaveMessage } })
    return failure.message
  }
}

// ── The delete page ──

/** What deleting the space takes with it, from the space's lists. */
export interface DeleteCounts {
  equipments: number
  tasks: number
  interventions: number
  photos: number
}

/** The equipments (decommissioned included), tasks and interventions of the space, and the sum of the interventions' photo counts. */
export function deleteCountsOf(
  equipments: ReadonlyArray<unknown>,
  tasks: ReadonlyArray<unknown>,
  interventions: ReadonlyArray<{ photoCount?: number }>,
): DeleteCounts {
  return {
    equipments: equipments.length,
    tasks: tasks.length,
    interventions: interventions.length,
    photos: interventions.reduce((sum, i) => sum + (i.photoCount ?? 0), 0),
  }
}

const noun = (n: number, singular: string, plural = singular + 's') => `${n} ${n === 1 ? singular : plural}`

/**
 * The delete page's sentence: what is lost (a count of zero is left out), and
 * that the members keep their accounts. A space with no equipment is empty.
 */
export function deleteSummary(counts: DeleteCounts, members: number): string {
  const parts = [
    counts.equipments > 0 && noun(counts.equipments, 'equipment'),
    counts.tasks > 0 && noun(counts.tasks, 'task'),
    counts.interventions > 0 && noun(counts.interventions, 'intervention'),
    counts.photos > 0 && noun(counts.photos, 'photo'),
  ].filter((p): p is string => p !== false)
  const lost = parts.length === 0
    ? 'The space is empty.'
    : `This deletes ${parts.length === 1 ? parts[0] : parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1]}, with the equipments' documents.`
  const people = members === 1
    ? 'Its 1 member loses access; their account stays.'
    : `Its ${members} members lose access; their accounts stay.`
  return `${lost} ${people} This cannot be undone.`
}

/** Delete is enabled once the field holds the space's name exactly, ignoring spaces at either end. */
export function canDeleteSpace(name: string, typed: string): boolean {
  return typed.trim() === name
}

/** The part of the generated SpacesApi that deletes a space. */
export interface SpaceDeleter {
  deleteSpace(req: { slug: string }): Promise<unknown>
}

/** Deletes the space with all its data. Resolves to null on success, or to the reason it failed. */
export async function deleteSpace(slug: string, api: SpaceDeleter): Promise<string | null> {
  try {
    await api.deleteSpace({ slug })
    return null
  } catch (err: unknown) {
    const failure = await failureOf(err, { fallback: 'Could not delete the space. Try again.' })
    return failure.message
  }
}
