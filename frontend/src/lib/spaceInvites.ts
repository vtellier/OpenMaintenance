import type { CreatedInvite } from '@generated/api/models/CreatedInvite'
import { failureOf } from '@/lib/accountFailure'
import { inviteLink } from '@/lib/instance'
import type { LinkResult } from '@/lib/instance'

// The space page's Invites (doc/gui/spaces.md, "Invites"; the rules are in
// doc/spaces.md, "Invites into a space"). The admin's invites are in
// `instance.ts`. The page only renders.

/** What the dialog says about the link: how long, once, and who can use it. */
export function spaceInviteNote(spaceName: string): string {
  return `Valid for 7 days, once. Anyone with this link can join ${spaceName}, with their account or a new one.`
}

const ownersOnlyMessage = 'Only an owner can do this.'
const spaceGoneMessage = 'This space does not exist, or you are not a member of it.'

/** The part of the generated SpacesApi that creates an invite into a space. */
export interface SpaceInviteCreator {
  createSpaceInvite(req: { slug: string }): Promise<CreatedInvite>
}

/** Creates an invite into the space: resolves to the link to send, or to the reason it failed. */
export async function createSpaceInvite(slug: string, origin: string, api: SpaceInviteCreator): Promise<LinkResult> {
  try {
    const created = await api.createSpaceInvite({ slug })
    return { link: inviteLink(origin, created.token) }
  } catch (err: unknown) {
    const failure = await failureOf(err, {
      fallback: 'Could not create the invite. Try again.',
      byStatus: { 403: ownersOnlyMessage, 404: spaceGoneMessage },
    })
    return { message: failure.message }
  }
}

/** The part of the generated InvitesApi that cancels an invite. */
export interface SpaceInviteCanceller {
  deleteInvite(req: { id: number }): Promise<unknown>
}

/** Cancels an invite into a space; one that is already gone (404) counts as cancelled. Resolves to null, or to the reason it failed. */
export async function cancelSpaceInvite(id: number, api: SpaceInviteCanceller): Promise<string | null> {
  try {
    await api.deleteInvite({ id })
    return null
  } catch (err: unknown) {
    const failure = await failureOf(err, {
      fallback: 'Could not cancel the invite. Try again.',
      byStatus: { 403: ownersOnlyMessage },
      serverReason: false,
    })
    return failure.status === 404 ? null : failure.message
  }
}
