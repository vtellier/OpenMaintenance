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
  secondFactor: boolean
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
    secondFactor: account.secondFactor,
    you: account.username.toLowerCase() === me.toLowerCase(),
    createdAt: i18n._('Created {date}', { date: formatTimestampDate(account.createdAt, now) }),
    lastSeen: lastSeenText(account.lastSeenAt, now),
    passwordNotChosen: !account.passwordSet,
  }
}

export function accountNameText(row: AccountRow): string {
  const { username, admin, secondFactor, you } = row
  if (you) {
    if (admin && secondFactor) return i18n._('{username} · admin · second factor (you)', { username })
    if (admin) return i18n._('{username} · admin (you)', { username })
    if (secondFactor) return i18n._('{username} · second factor (you)', { username })
    return i18n._('{username} (you)', { username })
  }
  if (admin && secondFactor) return i18n._('{username} · admin · second factor', { username })
  if (admin) return i18n._('{username} · admin', { username })
  if (secondFactor) return i18n._('{username} · second factor', { username })
  return username
}

export type AccountAction = 'make-admin' | 'remove-admin' | 'reset-password' | 'remove'

/** The actions of an account's menu: none for the admin's own account. */
export function accountActions(row: AccountRow): AccountAction[] {
  if (row.you) return []
  return [row.admin ? 'remove-admin' : 'make-admin', 'reset-password', 'remove']
}

export function makeAdminText(username: string): string {
  return i18n._('Make {username} an admin? An admin manages every account, invites people and sees the backups.', { username })
}

export function resetPasswordText(username: string): string {
  return i18n._('This signs {username} out everywhere, and the current password stops working. You will get a link to send to {username}.', { username })
}

export function removeText(username: string): string {
  return i18n._('Remove {username}? The account is signed out everywhere and can no longer sign in. The data stays.', { username })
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

export function accountActionInfoOf(action: AccountAction): AccountActionInfo {
  switch (action) {
    case 'make-admin': return { label: i18n._('Make admin'), title: i18n._('Make admin'), text: makeAdminText, confirmLabel: i18n._('Make admin'), danger: false, needsConfirmation: true }
    case 'remove-admin': return { label: i18n._('Remove admin'), title: i18n._('Remove admin'), text: () => '', confirmLabel: i18n._('Remove admin'), danger: false, needsConfirmation: false }
    case 'reset-password': return { label: i18n._('Reset password'), title: i18n._('Reset password'), text: resetPasswordText, confirmLabel: i18n._('Reset password'), danger: false, needsConfirmation: true }
    case 'remove': return { label: i18n._('Remove'), title: i18n._('Remove account'), text: removeText, confirmLabel: i18n._('Remove'), danger: true, needsConfirmation: true }
  }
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
    createdBy: invite.createdBy === null
      ? i18n._('by a removed account')
      : i18n._('by {username}', { username: invite.createdBy }),
    createdAt: i18n._('created {date}', { date: formatTimestampDate(invite.createdAt, now) }),
    expires: expiresText(invite.expiresAt, now),
  }
}

// ── The requests ──

export function lastAdminMessage(): string {
  return i18n._('The instance needs at least one admin.')
}

/** What a failed admin request says; the one place that maps their statuses to text. */
async function reasonOf(err: unknown, fallback: string, byStatus: Record<number, string> = {}): Promise<string> {
  const failure = await failureOf(err, {
    fallback,
    byStatus: { 403: i18n._('Only an admin can do this.'), ...byStatus },
  })
  return failure.message
}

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
    return reasonOf(err, i18n._('Could not change the account. Try again.'), {
      404: i18n._('This account no longer exists.'),
      409: lastAdminMessage(),
    })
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
    return { message: await reasonOf(err, i18n._('Could not reset the password. Try again.'), {
      404: i18n._('This account no longer exists.'),
      409: lastAdminMessage(),
    }) }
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
    const fallback = responseOf(err)?.status === 409 ? lastAdminMessage() : i18n._('Could not remove the account. Try again.')
    return reasonOf(err, fallback, { 404: i18n._('This account no longer exists.') })
  }
}

/** What the dialog says about the link of an admin's invite: how long, once, and what it makes. */
export function adminInviteNote(): string {
  return i18n._("Valid for 7 days, once. Anyone with this link can create an account. It joins no space: to share a space, invite from the space's page.")
}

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
    return { message: await reasonOf(err, i18n._('Could not create the invite. Try again.')) }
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
    const failure = await failureOf(err, {
      fallback: i18n._('Could not cancel the invite. Try again.'),
      byStatus: { 403: i18n._('Only an admin can do this.'), 404: i18n._('This invite no longer exists.') },
    })
    return failure.status === 404 ? null : failure.message
  }
}
