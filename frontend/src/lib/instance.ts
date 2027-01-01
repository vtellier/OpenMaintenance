import { i18n } from '@lingui/core'
import type { Account } from '@generated/api/models/Account'
import type { CreatedInvite } from '@generated/api/models/CreatedInvite'
import type { Invite } from '@generated/api/models/Invite'
import type { PasswordLink } from '@generated/api/models/PasswordLink'
import type { SetAccountAdminRequest } from '@generated/api/models/SetAccountAdminRequest'
import { failureOf } from '@/lib/accountFailure'
import { ageOfDays, inviteExpiryText, lastSeenAgeText } from '@/lib/durationText'
import type { AccountView } from '@/lib/passwordForm'
import { formatTimestampDate } from '@/lib/timestamp'
import { responseOf } from '@/lib/format'

// Settings → Instance: the accounts, the invites, the backups and the update
// status that only an admin sees (doc/gui/settings.md, "Instance";
// doc/accounts.md, "Admins"). The page only renders what is below.

export interface InstanceAccess {
  /** The Instance section (with Backup) is shown. */
  instance: boolean
  /** Its Accounts and Invites are shown. */
  accounts: boolean
  /** About shows the update status line and Check for updates. */
  updates: boolean
}

/**
 * What of the instance the page shows. An admin sees all of it; an open
 * instance only Backup and the update notices (there is no account to
 * manage); an account that is not an admin sees none. Nothing is shown until
 * the session is known.
 */
export function instanceAccess(view: AccountView | null): InstanceAccess {
  if (view?.kind === 'open') return { instance: true, accounts: false, updates: true }
  if (view?.kind === 'signed-in' && view.admin) return { instance: true, accounts: true, updates: true }
  return { instance: false, accounts: false, updates: false }
}

// ── The accounts ──

const MS_PER_DAY = 24 * 60 * 60 * 1000

/** Midnight of the local day of a moment, in milliseconds. */
function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/**
 * When an account was last seen: "Last seen today", "yesterday", "N days ago"
 * up to 60 days, then "N months ago" (doc/gui/design.md, "Dates and numbers"),
 * or "Never".
 */
export function lastSeenText(lastSeenAt: Date | null, now: Date): string {
  if (lastSeenAt === null) return lastSeenAgeText({ unit: 'never' })
  const days = Math.round((startOfDay(now) - startOfDay(lastSeenAt)) / MS_PER_DAY)
  return lastSeenAgeText(days === 1 ? { unit: 'yesterday' } : ageOfDays(days))
}

export interface AccountRow {
  username: string
  admin: boolean
  /** " · admin" for an admin, " · second factor" when the account asks a code, otherwise empty. */
  roleSuffix: string
  /** The account of the admin who is signed in: shown with "(you)" and no actions. */
  you: boolean
  /** "Created 1 Jun". */
  createdAt: string
  lastSeen: string
  /** Its password is still empty: "Password not chosen yet". */
  passwordNotChosen: boolean
}

/** The row of an account, `me` being the signed-in username (usernames are compared in any case). */
export function accountRowOf(account: Account, me: string, now: Date): AccountRow {
  return {
    username: account.username,
    admin: account.admin,
    roleSuffix: (account.admin ? ' · admin' : '') + (account.secondFactor ? ' · second factor' : ''),
    you: account.username.toLowerCase() === me.toLowerCase(),
    createdAt: 'Created ' + formatTimestampDate(account.createdAt, now),
    lastSeen: lastSeenText(account.lastSeenAt, now),
    passwordNotChosen: !account.passwordSet,
  }
}

export type AccountAction = 'make-admin' | 'remove-admin' | 'reset-password' | 'remove'

/** The actions of an account's menu: none for the admin's own account. */
export function accountActions(row: AccountRow): AccountAction[] {
  if (row.you) return []
  return [row.admin ? 'remove-admin' : 'make-admin', 'reset-password', 'remove']
}

export function makeAdminText(username: string): string {
  return 'Make ' + username + ' an admin? An admin manages every account, invites people and sees the backups.'
}

export function resetPasswordText(username: string): string {
  return 'This signs ' + username + ' out everywhere, and the current password stops working. You will get a link to send to ' + username + '.'
}

export function removeText(username: string): string {
  return 'Remove ' + username + '? The account is signed out everywhere and can no longer sign in. The data stays.'
}

/** What the menu and the confirmation say and do for each action. */
export interface AccountActionInfo {
  /** The menu item. */
  label: string
  /** The confirmation's title (and name). */
  title: string
  /** The confirmation's question; empty where there is none. */
  text: (username: string) => string
  /** The confirmation's button. */
  confirmLabel: string
  /** The menu item and the confirm button are in the danger style. */
  danger: boolean
  /** False: the action is applied at once. */
  needsConfirmation: boolean
}

export const accountActionInfo: Record<AccountAction, AccountActionInfo> = {
  'make-admin': { label: 'Make admin', title: 'Make admin', text: makeAdminText, confirmLabel: 'Make admin', danger: false, needsConfirmation: true },
  'remove-admin': { label: 'Remove admin', title: 'Remove admin', text: () => '', confirmLabel: 'Remove admin', danger: false, needsConfirmation: false },
  'reset-password': { label: 'Reset password', title: 'Reset password', text: resetPasswordText, confirmLabel: 'Reset password', danger: false, needsConfirmation: true },
  remove: { label: 'Remove', title: 'Remove account', text: removeText, confirmLabel: 'Remove', danger: true, needsConfirmation: true },
}

/** The link of a set-password token, from the address of this page. */
export function setPasswordLink(origin: string, token: string): string {
  return origin + '/set-password#' + token
}

/** The link of an invite token, from the address of this page. */
export function inviteLink(origin: string, token: string): string {
  return origin + '/invite#' + token
}

// ── The invites ──

const MS_PER_HOUR = 60 * 60 * 1000

/** When an invite expires, relative: "expires in 7 days", "in 5 hours", or "expired". Rounds up, so a fresh invite reads 7 days. */
export function expiresText(expiresAt: Date, now: Date): string {
  const remaining = expiresAt.getTime() - now.getTime()
  if (remaining <= 0) return inviteExpiryText(null)
  const hours = Math.ceil(remaining / MS_PER_HOUR)
  return inviteExpiryText(hours < 24 ? { unit: 'hours', count: hours } : { unit: 'days', count: Math.ceil(hours / 24) })
}

export interface InviteRow {
  id: number
  /** "by alice", or "by a removed account". */
  createdBy: string
  /** "created 22 Jun". */
  createdAt: string
  expires: string
}

export function inviteRowOf(invite: Invite, now: Date): InviteRow {
  return {
    id: invite.id,
    createdBy: 'by ' + (invite.createdBy ?? 'a removed account'),
    createdAt: 'created ' + formatTimestampDate(invite.createdAt, now),
    expires: expiresText(invite.expiresAt, now),
  }
}

// ── The requests ──

export const lastAdminMessage = () => i18n._('The instance needs at least one admin.')
const accountGoneMessage = () => i18n._('This account no longer exists.')
const inviteGoneMessage = () => i18n._('This invite no longer exists.')
const adminOnlyMessage = () => i18n._('Only an admin can do this.')

/** What a failed admin request says; the one place that maps their statuses to text. */
async function reasonOf(err: unknown, fallback: string, byStatus: Record<number, string> = {}): Promise<string> {
  const failure = await failureOf(err, {
    fallback,
    byStatus: { 403: adminOnlyMessage(), ...byStatus },
  })
  return failure.message
}

const accountReasons = () => ({ 404: accountGoneMessage(), 409: lastAdminMessage() })

/** The part of the generated AccountsApi that sets the admin flag. */
export interface AdminSetter {
  setAccountAdmin(req: { username: string, setAccountAdminRequest: SetAccountAdminRequest }): Promise<unknown>
}

/** Sets or drops the admin flag. Resolves to null on success, or to the reason it failed. */
export async function setAdmin(username: string, admin: boolean, api: AdminSetter): Promise<string | null> {
  try {
    await api.setAccountAdmin({ username, setAccountAdminRequest: { admin } })
    return null
  } catch (err: unknown) {
    return reasonOf(err, 'Could not change the account. Try again.', accountReasons())
  }
}

/** The part of the generated AccountsApi that resets a password. */
export interface PasswordResetter {
  createAccountPasswordLink(req: { username: string }): Promise<PasswordLink>
}

export type LinkResult = { link: string } | { message: string }

/** Resets an account's password: resolves to the link to send it, or to the reason it failed. */
export async function resetPassword(username: string, origin: string, api: PasswordResetter): Promise<LinkResult> {
  try {
    const created = await api.createAccountPasswordLink({ username })
    return { link: setPasswordLink(origin, created.token) }
  } catch (err: unknown) {
    return { message: await reasonOf(err, 'Could not reset the password. Try again.', accountReasons()) }
  }
}

/** The part of the generated AccountsApi that removes an account. */
export interface AccountRemover {
  deleteAccount(req: { username: string }): Promise<unknown>
}

/** Removes an account. Resolves to null on success, or to the reason it failed. */
export async function removeAccount(username: string, api: AccountRemover): Promise<string | null> {
  try {
    await api.deleteAccount({ username })
    return null
  } catch (err: unknown) {
    // A 409 has two reasons: the last admin, or the last owner of a space
    // (doc/spaces.md, "Removing an account"). The server says which.
    const fallback = responseOf(err)?.status === 409 ? lastAdminMessage() : 'Could not remove the account. Try again.'
    return reasonOf(err, fallback, { 404: accountGoneMessage() })
  }
}

/** What the dialog says about the link of an admin's invite: how long, once, and what it makes. */
export const adminInviteNote = "Valid for 7 days, once. Anyone with this link can create an account. It joins no space: to share a space, invite from the space's page."

/** The part of the generated InvitesApi that creates an invite. */
export interface InviteCreator {
  createInvite(): Promise<CreatedInvite>
}

/** Creates an invite: resolves to the link to send, or to the reason it failed. */
export async function createInvite(origin: string, api: InviteCreator): Promise<LinkResult> {
  try {
    const created = await api.createInvite()
    return { link: inviteLink(origin, created.token) }
  } catch (err: unknown) {
    return { message: await reasonOf(err, 'Could not create the invite. Try again.') }
  }
}

/** The part of the generated InvitesApi that cancels an invite. */
export interface InviteCanceller {
  deleteInvite(req: { id: number }): Promise<unknown>
}

/** Cancels an invite; one that is already gone (404) counts as cancelled. Resolves to null, or to the reason it failed. */
export async function cancelInvite(id: number, api: InviteCanceller): Promise<string | null> {
  try {
    await api.deleteInvite({ id })
    return null
  } catch (err: unknown) {
    const gone = inviteGoneMessage()
    const reason = await reasonOf(err, 'Could not cancel the invite. Try again.', { 404: gone })
    return reason === gone ? null : reason
  }
}
