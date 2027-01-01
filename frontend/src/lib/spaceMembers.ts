import { i18n } from '@lingui/core'
import type { SpaceMember } from '@generated/api/models/SpaceMember'
import type { SetSpaceMemberRoleRequest } from '@generated/api/models/SetSpaceMemberRoleRequest'
import { failureOf } from '@/lib/accountFailure'
import { noSuchMemberText, ownersOnlyText } from '@/lib/refusals'
import { spaceGone } from '@/lib/spaces'

// The space page's members and leaving (doc/gui/spaces.md, "Members",
// "Leave the space"). The page only renders.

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

/** What an action asks before it is applied. */
export interface MemberConfirmation {
  /** The confirmation's title. */
  title: string
  /** The confirmation's question: about `username`, in the space called `spaceName`. */
  text: (username: string, spaceName: string) => string
  /** The confirmation's button. */
  confirmLabel: string
}

export interface MemberActionInfo {
  /** The menu item. */
  label: string
  danger: boolean
  /** What the action asks first; null when it is applied at once. */
  confirmation: MemberConfirmation | null
}

export const memberActionInfo: Record<MemberAction, MemberActionInfo> = {
  'make-owner': {
    label: 'Make owner',
    danger: false,
    confirmation: {
      title: 'Make owner',
      text: (username, spaceName) => `Make ${username} an owner of ${spaceName}? An owner invites and removes people, changes roles, renames the space and deletes it.`,
      confirmLabel: 'Make owner',
    },
  },
  'make-member': { label: 'Make member', danger: false, confirmation: null },
  'step-down': {
    label: 'Make member',
    danger: false,
    confirmation: {
      title: 'Stop being an owner',
      text: (_username, spaceName) => `Stop being an owner of ${spaceName}? You will no longer invite people, change roles, rename or delete the space. Another owner can make you one again.`,
      confirmLabel: 'Make member',
    },
  },
  remove: {
    label: 'Remove',
    danger: true,
    confirmation: {
      title: 'Remove member',
      text: (username, spaceName) => `Remove ${username} from ${spaceName}? ${username} loses access to its data at once, on every device. The data stays.`,
      confirmLabel: 'Remove',
    },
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
    byStatus: { 403: ownersOnlyText(), 404: noSuchMemberText() },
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

export const lastOwnerLeaveMessage = () => i18n._('You are the last owner. Make someone else an owner first, or delete the space.')

/** The part of the generated SpacesApi that removes a member. */
export interface MemberRemover {
  removeSpaceMember(req: { slug: string, username: string }): Promise<unknown>
}

/** The account leaves the space at `slug`; a 404 means this address names none of its spaces, so it is not a success. Resolves to null, to `spaceGone` (404), or to the reason it failed. */
export async function leaveSpace(slug: string, me: string, api: MemberRemover): Promise<string | typeof spaceGone | null> {
  try {
    await api.removeSpaceMember({ slug, username: me })
    return null
  } catch (err: unknown) {
    const failure = await failureOf(err, { fallback: 'Could not leave the space. Try again.', byStatus: { 409: lastOwnerLeaveMessage() } })
    return failure.status === 404 ? spaceGone : failure.message
  }
}
