import type { InviteLookupRequest } from '@generated/api/models/InviteLookupRequest'
import type { SessionInfo } from '@generated/api/models/SessionInfo'
import type { UseInviteRequest } from '@generated/api/models/UseInviteRequest'
import { failureOf, httpsRefusedMessage } from '@/lib/accountFailure'
import { accountViewOf, passwordFormProblem } from '@/lib/passwordForm'

// The invite page (doc/gui/sign-in.md, "Invite page"; the rules are in
// doc/accounts.md, "Invite links").

export const inviteExpiredMessage =
  'This invite has expired or was already used. Ask the person who sent it for a new one.'

/** The hint under the Username field. */
export const usernameHint = '3 to 32 characters: a–z, 0–9, . _ -'

const usernameProblemMessage = 'A username has 3 to 32 characters: a–z, 0–9, . _ -'

const usernameTakenMessage = 'This username is taken.'

/** The `code` the backend gives for a username that is taken. */
const usernameTakenCode = 'username_taken'

const httpsMessage = httpsRefusedMessage()

// Whatever the case: the server stores the username in lower case.
const usernameRe = /^[a-z0-9._-]{3,32}$/i

/** The browser's own check of the username before it is sent. Null when it may be sent. */
export function usernameProblem(username: string): string | null {
  return usernameRe.test(username) ? null : usernameProblemMessage
}

/** The part of the generated InvitesApi that the invite page looks an invite up through. */
export interface InviteLookup {
  lookupInvite(req: { inviteLookupRequest: InviteLookupRequest }, init?: { signal?: AbortSignal }): Promise<unknown>
}

export type InviteLookupResult =
  | { kind: 'ready' }
  | { kind: 'expired' }
  | { kind: 'failed', message: string }

/** Looks the invite up: valid, or expired, used or cancelled (a 404). */
export async function lookupInvite(token: string, api: InviteLookup, signal?: AbortSignal): Promise<InviteLookupResult> {
  try {
    await api.lookupInvite({ inviteLookupRequest: { token } }, { signal })
    return { kind: 'ready' }
  } catch (err: unknown) {
    const failure = await failureOf(err, { fallback: 'Could not check this invite. Try again.', https: httpsMessage })
    if (failure.status === 404) return { kind: 'expired' }
    return { kind: 'failed', message: failure.message }
  }
}

/** The part of the generated AccountsApi that the invite page reads the session through. */
export interface SessionReader {
  getSession(init?: { signal?: AbortSignal }): Promise<SessionInfo>
}

/** The username this browser is signed in as, or null (open instance, no session, no answer). */
export async function signedInUsername(api: SessionReader, signal?: AbortSignal): Promise<string | null> {
  try {
    const view = accountViewOf(await api.getSession({ signal }))
    return view?.kind === 'signed-in' ? view.username : null
  } catch {
    return null
  }
}

/** The part of the generated InvitesApi that the invite page creates the account through. */
export interface InviteUser {
  useInvite(req: { useInviteRequest: UseInviteRequest }): Promise<unknown>
}

export interface InviteForm {
  username: string
  password: string
  repeat: string
}

export type InviteResult =
  | { kind: 'created' }
  | { kind: 'expired' }
  /** `field` says where the reason shows: under the username, or under the fields. */
  | { kind: 'failed', field: 'username' | 'form', message: string }

/**
 * Checks the fields in the browser, then creates the account. The username
 * goes as typed (the server stores it in lower case).
 */
export async function acceptInvite(token: string, form: InviteForm, api: InviteUser): Promise<InviteResult> {
  const usernameFault = usernameProblem(form.username)
  if (usernameFault) return { kind: 'failed', field: 'username', message: usernameFault }
  const passwordFault = passwordFormProblem(form.password, form.repeat)
  if (passwordFault) return { kind: 'failed', field: 'form', message: passwordFault }
  try {
    await api.useInvite({ useInviteRequest: { token, username: form.username, password: form.password } })
    return { kind: 'created' }
  } catch (err: unknown) {
    const failure = await failureOf(err, { fallback: 'Could not create the account. Try again.', https: httpsMessage })
    if (failure.status === 404) return { kind: 'expired' }
    if (failure.code === usernameTakenCode) return { kind: 'failed', field: 'username', message: usernameTakenMessage }
    return { kind: 'failed', field: 'form', message: failure.message }
  }
}
