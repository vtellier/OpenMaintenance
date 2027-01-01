import { i18n } from '@lingui/core'
import type { InviteLookupRequest } from '@generated/api/models/InviteLookupRequest'
import type { InviteLookupResponse } from '@generated/api/models/InviteLookupResponse'
import type { SignInRequest } from '@generated/api/models/SignInRequest'
import type { Space } from '@generated/api/models/Space'
import type { SessionInfo } from '@generated/api/models/SessionInfo'
import type { UseInviteRequest } from '@generated/api/models/UseInviteRequest'
import { failureOf, httpsRefusedMessage } from '@/lib/accountFailure'
import { responseOf } from '@/lib/format'
import { accountViewOf, passwordFormProblem } from '@/lib/passwordForm'
import { signIn, verifySessionCode } from '@/lib/signIn'
import type { SessionCodeChecker, SessionCreator } from '@/lib/signIn'

// The invite page (doc/gui/sign-in.md, "Invite page"; the rules are in
// doc/accounts.md, "Invite links").

export function inviteExpiredMessage(): string {
  return i18n._('This invite has expired or was already used. Ask the person who sent it for a new one.')
}

/** The hint under the Username field. */
export function usernameHint(): string {
  return i18n._('3 to 32 characters: a–z, 0–9, . _ -')
}

/** The `code` the backend gives for a username that is taken. */
const usernameTakenCode = 'username_taken'

// Whatever the case: the server stores the username in lower case.
const usernameRe = /^[a-z0-9._-]{3,32}$/i

/** The browser's own check of the username before it is sent. Null when it may be sent. */
export function usernameProblem(username: string): string | null {
  return usernameRe.test(username) ? null : i18n._('A username has 3 to 32 characters: a–z, 0–9, . _ -')
}

/** The part of the generated InvitesApi that the invite page looks an invite up through. */
export interface InviteLookup {
  lookupInvite(req: { inviteLookupRequest: InviteLookupRequest }, init?: { signal?: AbortSignal }): Promise<InviteLookupResponse>
}

export type InviteLookupResult =
  /** `spaceName` is the space an invite into a space is into; null for the admin's invite. */
  | { kind: 'ready', spaceName: string | null }
  | { kind: 'expired' }
  | { kind: 'failed', message: string }

/** Looks the invite up: valid, or expired, used or cancelled (a 404). */
export async function lookupInvite(token: string, api: InviteLookup, signal?: AbortSignal): Promise<InviteLookupResult> {
  try {
    const found = await api.lookupInvite({ inviteLookupRequest: { token } }, { signal })
    return { kind: 'ready', spaceName: found?.spaceName ?? null }
  } catch (err: unknown) {
    const failure = await failureOf(err, { fallback: i18n._('Could not check this invite. Try again.'), https: httpsRefusedMessage() })
    if (failure.status === 404) return { kind: 'expired' }
    return { kind: 'failed', message: failure.message }
  }
}

/** The invite page's lead: the instance for the admin's invite, the space (shown bold) for an invite into a space. */
export interface InviteLead {
  before: string
  /** The space's name, shown bold; null for the admin's invite. */
  name: string | null
  after: string
}

export function inviteLead(spaceName: string | null): InviteLead {
  if (spaceName === null) return { before: i18n._('You are invited to this OpenMaintenance.'), name: null, after: '' }
  const [before, name, after] = i18n._('You are invited to join <0>{name}</0>.', { name: spaceName }).split(/<\/?0>/)
  return { before, name, after }
}

export function alreadyMemberMessage(spaceName: string): string {
  return i18n._('You are already a member of {name}.', { name: spaceName })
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
    const failure = await failureOf(err, { fallback: i18n._('Could not create the account. Try again.'), https: httpsRefusedMessage() })
    if (failure.status === 404) return { kind: 'expired' }
    if (failure.code === usernameTakenCode) return { kind: 'failed', field: 'username', message: i18n._('This username is taken.') }
    return { kind: 'failed', field: 'form', message: failure.message }
  }
}

// ── Joining a space, signed in ──

/** The part of the generated InvitesApi that joins a space with an invite. */
export interface InviteJoiner {
  joinSpaceByInvite(req: { inviteLookupRequest: InviteLookupRequest }): Promise<Space>
}

export type JoinResult =
  /** The account is a member now; `slug` is the space to open. */
  | { kind: 'joined', slug: string }
  /** The account was in the space already; the invite stays valid. */
  | { kind: 'already-member', slug: string }
  | { kind: 'expired' }
  | { kind: 'failed', message: string }

const alreadyMemberCode = 'already_member'

/** The `slug` the server gives with an `already_member` answer (read from a copy of the body). */
async function alreadyMemberSlug(response: Response): Promise<string | null> {
  try {
    const body = await response.clone().json()
    return body.code === alreadyMemberCode && typeof body.slug === 'string' ? body.slug : null
  } catch {
    return null
  }
}

/** Joins the space the invite is into, as the signed-in account. */
export async function joinInvite(token: string, api: InviteJoiner): Promise<JoinResult> {
  try {
    const space = await api.joinSpaceByInvite({ inviteLookupRequest: { token } })
    return { kind: 'joined', slug: space.slug }
  } catch (err: unknown) {
    const response = responseOf(err)
    if (response?.status === 409) {
      const slug = await alreadyMemberSlug(response)
      if (slug !== null) return { kind: 'already-member', slug }
    }
    const failure = await failureOf(err, { fallback: i18n._('Could not join the space. Try again.') })
    if (failure.status === 404) return { kind: 'expired' }
    return { kind: 'failed', message: failure.message }
  }
}

export type SignInAndJoinResult =
  /** The account could not sign in: nothing was joined. */
  | { kind: 'sign-in-failed', message: string, clearPassword: boolean }
  /** The password was right and the account asks a code; the join waits for it. */
  | { kind: 'code' }
  /** Signed in: the join's answer. */
  | JoinResult

/** "I already have an account": signs in as the sign-in page does, then joins. The token stays in the page. */
export async function signInAndJoin(token: string, credentials: SignInRequest, sessions: SessionCreator, api: InviteJoiner): Promise<SignInAndJoinResult> {
  const signedIn = await signIn(credentials, sessions)
  if (signedIn.kind === 'failed') return { kind: 'sign-in-failed', message: signedIn.message, clearPassword: signedIn.clearPassword }
  if (signedIn.kind === 'code') return { kind: 'code' }
  return joinInvite(token, api)
}

export type VerifyAndJoinResult =
  /** The code was wrong: the field is cleared when it holds one from the app. */
  | { kind: 'code-failed', message: string, clearCode: boolean }
  /** The pending session is gone: the credentials form starts again. */
  | { kind: 'restart' }
  /** Signed in: the join's answer. */
  | JoinResult

/** The code step of the invite's sign-in, then the join the sign-in promised. */
export async function verifyAndJoin(token: string, code: string, sessions: SessionCodeChecker, api: InviteJoiner): Promise<VerifyAndJoinResult> {
  const verified = await verifySessionCode(code, sessions)
  if (verified.kind === 'signed-in') return joinInvite(token, api)
  if (verified.kind === 'restart') return { kind: 'restart' }
  return { kind: 'code-failed', message: verified.message, clearCode: verified.clearCode }
}
