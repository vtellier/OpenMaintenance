import { i18n } from '@lingui/core'
import type { ChangePasswordRequest } from '@generated/api/models/ChangePasswordRequest'
import type { SessionInfo } from '@generated/api/models/SessionInfo'
import type { SetPasswordLookupRequest } from '@generated/api/models/SetPasswordLookupRequest'
import type { SetPasswordLookupResponse } from '@generated/api/models/SetPasswordLookupResponse'
import type { SetPasswordRequest } from '@generated/api/models/SetPasswordRequest'
import { failureOf, httpsRefusedMessage } from '@/lib/accountFailure'
import type { PrefsStorage } from '@/lib/browserStorage'
import { clearLastSpace } from '@/lib/lastSpace'
import { formatNumber } from '@/lib/locale'

// The set-password page, Change password and Settings → Account
// (doc/gui/sign-in.md, doc/gui/settings.md; the rules are in doc/accounts.md).

const minPasswordLength = 12

/** The hint under the new-password fields. */
export function passwordHint(): string {
  return i18n._('At least {count} characters.', { count: formatNumber(minPasswordLength) })
}

export function linkExpiredMessage(): string {
  return i18n._('This link has expired or was already used. Ask the person who runs this OpenMaintenance for a new one.')
}

/** The `code` the backend gives when Change password's current password is not the account's. */
const wrongCurrentPasswordCode = 'wrong_current_password'

/** The token of a set-password link: what follows the `#` (`window.location.hash`). */
export function tokenOfHash(hash: string): string | null {
  const token = hash.startsWith('#') ? hash.slice(1) : hash
  return token === '' ? null : token
}

/**
 * The browser's own check before a password is sent: the two fields match and
 * hold 12 characters or more (characters, not bytes; nothing is trimmed). The
 * server checks every other rule. Null when the form may be sent.
 */
export function passwordFormProblem(password: string, repeat: string): string | null {
  if (password !== repeat) return i18n._('The two passwords do not match.')
  if ([...password].length < minPasswordLength) {
    return i18n._('The password must be at least {count} characters.', { count: formatNumber(minPasswordLength) })
  }
  return null
}

// ── Set-password page ──

/** The part of the generated AccountsApi that the set-password page looks a link up through. */
export interface LinkLookup {
  lookupSetPasswordLink(req: { setPasswordLookupRequest: SetPasswordLookupRequest }): Promise<SetPasswordLookupResponse>
}

export type LinkLookupResult =
  | { kind: 'ready', username: string }
  | { kind: 'expired' }
  | { kind: 'failed', message: string }

/** Looks the link up: the account it is for, or that it is expired, used or cancelled (a 404). */
export async function lookupLink(token: string, api: LinkLookup): Promise<LinkLookupResult> {
  try {
    const found = await api.lookupSetPasswordLink({ setPasswordLookupRequest: { token } })
    return { kind: 'ready', username: found.username }
  } catch (err: unknown) {
    const failure = await failureOf(err, { fallback: i18n._('Could not check this link. Try again.'), https: httpsRefusedMessage() })
    if (failure.status === 404) return { kind: 'expired' }
    return { kind: 'failed', message: failure.message }
  }
}

export interface SetPasswordForm {
  password: string
  repeat: string
}

/**
 * Checks the two fields in the browser, then saves the chosen password.
 * Resolves to null on success, or to the reason it failed.
 */
export async function saveNewPassword(token: string, form: SetPasswordForm, api: PasswordSetter): Promise<SaveNewPasswordResult> {
  const problem = passwordFormProblem(form.password, form.repeat)
  if (problem) return { kind: 'failed', message: problem }
  try {
    const answer = await api.setPassword({ setPasswordRequest: { token, password: form.password } })
    // A 200 says the account has a second factor: the password is saved but
    // the browser is not signed in (doc/gui/sign-in.md, "Set-password
    // page").
    if (answer?.secondFactor === true) return { kind: 'code' }
    return { kind: 'saved' }
  } catch (err: unknown) {
    const failure = await failureOf(err, {
      fallback: i18n._('Could not save the password. Try again.'),
      https: httpsRefusedMessage(),
      byStatus: { 404: linkExpiredMessage() },
    })
    return { kind: 'failed', message: failure.message }
  }
}

/** The part of the generated AccountsApi that the set-password page saves through. */
export interface PasswordSetter {
  setPassword(req: { setPasswordRequest: SetPasswordRequest }): Promise<{ secondFactor?: boolean } | null | undefined>
}

export type SaveNewPasswordResult =
  | { kind: 'saved' }
  /** The password is saved, but the account has a second factor: the browser
   * is not signed in, and the sign-in page's code step follows. */
  | { kind: 'code' }
  | { kind: 'failed', message: string }

// ── Change password ──

export interface ChangePasswordForm {
  currentPassword: string
  newPassword: string
  repeat: string
}

export type ChangePasswordResult =
  | { kind: 'changed' }
  | { kind: 'failed', message: string, clearCurrent: boolean }

/** The part of the generated AccountsApi that Change password saves through. */
export interface PasswordChanger {
  changePassword(req: { changePasswordRequest: ChangePasswordRequest }): Promise<unknown>
}

/** Checks the new password in the browser, then sends the change. */
export async function changePassword(form: ChangePasswordForm, api: PasswordChanger): Promise<ChangePasswordResult> {
  const problem = passwordFormProblem(form.newPassword, form.repeat)
  if (problem) return { kind: 'failed', message: problem, clearCurrent: false }
  try {
    await api.changePassword({ changePasswordRequest: { currentPassword: form.currentPassword, newPassword: form.newPassword } })
    return { kind: 'changed' }
  } catch (err: unknown) {
    const { message, code } = await failureOf(err, { fallback: i18n._('Could not change the password. Try again.'), https: httpsRefusedMessage() })
    return { kind: 'failed', message, clearCurrent: code === wrongCurrentPasswordCode }
  }
}

/** The query string Change password sends the browser back to Settings with. */
export const passwordChangedSearch = '?password=changed'

/** Whether Settings opens right after a password change, to say so. */
export function passwordChangedNotice(search: string): boolean {
  return new URLSearchParams(search).get('password') === 'changed'
}

export function passwordChangedMessage(): string {
  return i18n._('Password changed. Your other devices are signed out.')
}

// ── Settings → Account ──

export type AccountView =
  | { kind: 'open' }
  | { kind: 'signed-in', username: string, admin: boolean, secondFactor: boolean, recoveryCodesLeft: number | null }

/** The username and the role suffix of the line "Signed in as …". */
export function accountLine(view: Extract<AccountView, { kind: 'signed-in' }>): { username: string, role: string } {
  return { username: view.username, role: view.admin ? ' · admin' : '' }
}

/** The part of the generated AccountsApi that signing out goes through. */
export interface SessionEnder {
  deleteSession(): Promise<unknown>
}

/**
 * Ends this session, and forgets the last space used on this device. Resolves
 * to null on success, or to what to show.
 */
export async function signOut(api: SessionEnder, storage?: PrefsStorage): Promise<string | null> {
  try {
    await api.deleteSession()
    clearLastSpace(storage)
    return null
  } catch {
    return i18n._('Could not sign out. Try again.')
  }
}

/** The part of the generated AccountsApi that Change password reads the session through. */
export interface AccountLoader {
  getSession(init?: { signal?: AbortSignal }): Promise<SessionInfo>
}

export type PasswordChangeAccount =
  | { kind: 'ready', username: string }
  | { kind: 'none' }
  | { kind: 'failed', message: string }

/** Who Change password is for: the signed-in account, or none (an open instance). */
export async function loadPasswordChangeAccount(api: AccountLoader, signal?: AbortSignal): Promise<PasswordChangeAccount> {
  try {
    const view = accountViewOf(await api.getSession({ signal }))
    return view?.kind === 'signed-in' ? { kind: 'ready', username: view.username } : { kind: 'none' }
  } catch (err: unknown) {
    const failure = await failureOf(err, { fallback: i18n._('Could not load your account. Try again.'), https: httpsRefusedMessage() })
    return { kind: 'failed', message: failure.message }
  }
}

/** What the Account section shows for `GET /api/session`; null when it names no account. */
export function accountViewOf(session: SessionInfo): AccountView | null {
  if (session.open) return { kind: 'open' }
  if (!session.account) return null
  return {
    kind: 'signed-in',
    username: session.account.username,
    admin: session.account.admin,
    secondFactor: session.account.secondFactor,
    recoveryCodesLeft: session.account.recoveryCodesLeft ?? null,
  }
}
