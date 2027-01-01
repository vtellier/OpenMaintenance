import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { i18n } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import { messages as fr } from '@/locales/fr/messages'
import { AccountFromJSON } from '@generated/api/models/Account'
import { InviteFromJSON } from '@generated/api/models/Invite'
import { ResponseError } from '@generated/api/runtime'
import {
  accountActionInfoOf, accountActions, accountNameText, adminInviteNote, accountRowOf, cancelInvite, createInvite, expiresText, inviteLink, inviteRowOf, instanceAccess,
  lastSeenText, lastAdminMessage, makeAdminText, removeAccount, removeText, resetPassword, resetPasswordText, setAdmin, setPasswordLink,
} from '@/lib/instance'

const answer = (status: number, body: unknown = { error: 'reason' }) =>
  new ResponseError(new Response(JSON.stringify(body), { status }))

// Midday, so a few hours either way stays on the same local day.
const now = new Date(2026, 5, 22, 12, 0, 0)
const daysAgo = (n: number, hour = 9) => new Date(2026, 5, 22 - n, hour, 0, 0)

describe('instanceAccess', () => {
  it('gives an admin the accounts, the invites, the backups and the update status', () => {
    expect(instanceAccess({ kind: 'signed-in', username: 'alice', admin: true, secondFactor: false, recoveryCodesLeft: null }))
      .toEqual({ instance: true, accounts: true, updates: true })
  })

  it('gives an open instance the backups and the update status only', () => {
    expect(instanceAccess({ kind: 'open' })).toEqual({ instance: true, accounts: false, updates: true })
  })

  it('gives an account that is not an admin none of it', () => {
    expect(instanceAccess({ kind: 'signed-in', username: 'bob', admin: false, secondFactor: false, recoveryCodesLeft: null }))
      .toEqual({ instance: false, accounts: false, updates: false })
  })

  it('shows none of it until the session is known, or when it names nobody', () => {
    expect(instanceAccess(null)).toEqual({ instance: false, accounts: false, updates: false })
  })
})

describe('lastSeenText', () => {
  it('says Never when the account has not been used', () => {
    expect(lastSeenText(null, now)).toBe('Never')
  })

  it('says today, yesterday, then N days ago, by calendar day', () => {
    expect(lastSeenText(daysAgo(0, 1), now)).toBe('Last seen today')
    expect(lastSeenText(daysAgo(1, 23), now)).toBe('Last seen yesterday')
    expect(lastSeenText(daysAgo(2), now)).toBe('Last seen 2 days ago')
    expect(lastSeenText(daysAgo(30), now)).toBe('Last seen 30 days ago')
    expect(lastSeenText(daysAgo(60), now)).toBe('Last seen 60 days ago')
  })

  it('reads in months beyond 60 days', () => {
    expect(lastSeenText(daysAgo(61), now)).toBe('Last seen 2 months ago')
    expect(lastSeenText(daysAgo(400), now)).toBe('Last seen 13 months ago')
  })
})

describe('accountRowOf', () => {
  const json = { username: 'bob', admin: false, created_at: new Date(2026, 5, 1, 12).toISOString(), last_seen_at: null, password_set: true, second_factor: false }

  it('reads a member who has never signed in', () => {
    expect(accountRowOf(AccountFromJSON({ ...json, password_set: false }), 'alice', now)).toEqual({
      username: 'bob', admin: false, secondFactor: false, you: false, createdAt: 'Created Jun 1', lastSeen: 'Never', passwordNotChosen: true,
    })
  })

  it('marks an admin, and the account of the one who is signed in (in any case)', () => {
    const row = accountRowOf(AccountFromJSON({ ...json, username: 'alice', admin: true, last_seen_at: daysAgo(0, 8).toISOString() }), 'Alice', now)
    expect(row).toMatchObject({ username: 'alice', admin: true, you: true, lastSeen: 'Last seen today', passwordNotChosen: false })
    expect(accountNameText(row)).toBe('alice · admin (you)')
  })

  it('says when the account asks a sign-in code, after the admin mark', () => {
    expect(accountNameText(accountRowOf(AccountFromJSON({ ...json, second_factor: true }), 'alice', now))).toBe('bob · second factor')
    expect(accountNameText(accountRowOf(AccountFromJSON({ ...json, admin: true, second_factor: true }), 'alice', now))).toBe('bob · admin · second factor')
    expect(accountNameText(accountRowOf(AccountFromJSON(json), 'bob', now))).toBe('bob (you)')
  })
})

describe('accountActionInfoOf', () => {
  it('asks before every action but Remove admin, and only Remove is in the danger style', () => {
    expect(accountActionInfoOf('remove-admin').needsConfirmation).toBe(false)
    for (const a of ['make-admin', 'reset-password', 'remove'] as const) expect(accountActionInfoOf(a).needsConfirmation).toBe(true)
    expect((['make-admin', 'remove-admin', 'reset-password', 'remove'] as const).filter(a => accountActionInfoOf(a).danger)).toEqual(['remove'])
  })

  it('names each action and says what it does to the account', () => {
    expect(accountActionInfoOf('make-admin')).toMatchObject({ label: 'Make admin', title: 'Make admin', confirmLabel: 'Make admin' })
    expect(accountActionInfoOf('reset-password')).toMatchObject({ label: 'Reset password', title: 'Reset password', confirmLabel: 'Reset password' })
    expect(accountActionInfoOf('remove')).toMatchObject({ label: 'Remove', title: 'Remove account', confirmLabel: 'Remove' })
    expect(accountActionInfoOf('remove-admin').label).toBe('Remove admin')
    expect(accountActionInfoOf('remove').text('alice')).toBe(removeText('alice'))
  })
})

describe('accountActions', () => {
  const row = (admin: boolean, you = false) => ({
    username: 'bob', admin, secondFactor: false, you, createdAt: 'Created 1 Jun', lastSeen: 'Never', passwordNotChosen: false,
  })

  it('offers a member Make admin, Reset password and Remove', () => {
    expect(accountActions(row(false))).toEqual(['make-admin', 'reset-password', 'remove'])
  })

  it('offers an admin Remove admin in its place', () => {
    expect(accountActions(row(true))).toEqual(['remove-admin', 'reset-password', 'remove'])
  })

  it('offers the own account nothing', () => {
    expect(accountActions(row(true, true))).toEqual([])
  })
})

describe('the confirmation texts', () => {
  it('say what each action does to the account', () => {
    expect(makeAdminText('bob')).toBe('Make bob an admin? An admin manages every account, invites people and sees the backups.')
    expect(resetPasswordText('alice')).toBe('This signs alice out everywhere, and the current password stops working. You will get a link to send to alice.')
    expect(removeText('alice')).toBe('Remove alice? The account is signed out everywhere and can no longer sign in. The data stays.')
  })
})

describe('the links', () => {
  it('are built from the address of this page', () => {
    expect(setPasswordLink('https://om.example', 'tok-1')).toBe('https://om.example/set-password#tok-1')
    expect(inviteLink('https://om.example', 'tok-2')).toBe('https://om.example/invite#tok-2')
  })
})

describe('expiresText', () => {
  const at = (ms: number) => new Date(now.getTime() + ms)
  const hour = 3_600_000

  it('counts whole days, a fresh 7 days invite being 7 days', () => {
    expect(expiresText(at(7 * 24 * hour - 1000), now)).toBe('expires in 7 days')
    expect(expiresText(at(6 * 24 * hour + hour), now)).toBe('expires in 7 days')
    expect(expiresText(at(6 * 24 * hour), now)).toBe('expires in 6 days')
    expect(expiresText(at(24 * hour), now)).toBe('expires in 1 day')
  })

  it('counts hours in the last day', () => {
    expect(expiresText(at(5 * hour - 1000), now)).toBe('expires in 5 hours')
    expect(expiresText(at(1000), now)).toBe('expires in 1 hour')
  })

  it('says expired once the moment has passed', () => {
    expect(expiresText(at(-1000), now)).toBe('expired')
  })
})

describe('inviteRowOf', () => {
  const json = { id: 4, created_by: 'alice', created_at: '2026-06-22T08:00:00Z', expires_at: '2026-06-29T08:00:00Z' }

  it('says who made it, when, and when it expires', () => {
    const row = inviteRowOf(InviteFromJSON(json), new Date('2026-06-23T08:00:00Z'))
    expect(row).toMatchObject({ id: 4, createdBy: 'by alice', expires: 'expires in 6 days' })
    expect(row.createdAt).toMatch(/^created [A-Z][a-z]{2} \d{1,2}$/)
  })

  it('says a removed account made it when its creator is gone', () => {
    expect(inviteRowOf(InviteFromJSON({ ...json, created_by: null }), now).createdBy).toBe('by a removed account')
  })
})

describe('setAdmin', () => {
  const api = (outcome?: Error) => ({
    async setAccountAdmin(req: { username: string, setAccountAdminRequest: { admin: boolean } }) {
      expect(req).toEqual({ username: 'bob', setAccountAdminRequest: { admin: true } })
      if (outcome) throw outcome
    },
  })

  it('resolves to null when the flag is set', async () => {
    expect(await setAdmin('bob', true, api())).toBeNull()
  })

  it('says the instance needs an admin on a 409', async () => {
    expect(await setAdmin('bob', true, api(answer(409, { error: 'x' })))).toBe(lastAdminMessage())
    expect(lastAdminMessage()).toBe('The instance needs at least one admin.')
  })

  it('says the account is gone on a 404, and gives the server reason otherwise', async () => {
    expect(await setAdmin('bob', true, api(answer(404)))).toBe('This account no longer exists.')
    expect(await setAdmin('bob', true, api(answer(400, { error: 'cannot act on yourself' })))).toBe('cannot act on yourself')
  })

  it('says the server did not answer', async () => {
    expect(await setAdmin('bob', true, api(new Error('network')))).toBe('⚠ Could not reach the OpenMaintenance server.')
  })
})

describe('resetPassword', () => {
  it('resolves to the link built from the token', async () => {
    const api = { async createAccountPasswordLink(req: { username: string }) {
      expect(req).toEqual({ username: 'alice' })
      return { token: 'tok', expiresAt: new Date() }
    } }
    expect(await resetPassword('alice', 'https://om.example', api)).toEqual({ link: 'https://om.example/set-password#tok' })
  })

  it('resolves to the reason when it fails', async () => {
    const api = { async createAccountPasswordLink(): Promise<never> { throw answer(404) } }
    expect(await resetPassword('alice', 'https://om.example', api)).toEqual({ message: 'This account no longer exists.' })
  })
})

describe('removeAccount', () => {
  it('resolves to null, or to the reason', async () => {
    expect(await removeAccount('alice', { async deleteAccount(req) { expect(req).toEqual({ username: 'alice' }) } })).toBeNull()
    expect(await removeAccount('alice', { async deleteAccount() { throw answer(404) } })).toBe('This account no longer exists.')
  })

  // Remove has two 409 reasons (doc/spaces.md, "Removing an account"): the server says which.
  it('says why on a 409: the last admin, or the last owner of a space', async () => {
    const refuse = (error: string) => ({ async deleteAccount(): Promise<never> { throw answer(409, { error }) } })
    expect(await removeAccount('alice', refuse('The instance needs at least one admin.'))).toBe('The instance needs at least one admin.')
    expect(await removeAccount('alice', refuse('This account is the last owner of a space.'))).toBe('This account is the last owner of a space.')
  })

  it('says the instance needs an admin on a 409 that gives no reason', async () => {
    const refuse = { async deleteAccount(): Promise<never> { throw new ResponseError(new Response('', { status: 409 })) } }
    expect(await removeAccount('alice', refuse)).toBe(lastAdminMessage())
  })
})

describe('createInvite', () => {
  it('resolves to the link built from the token', async () => {
    const api = { async createInvite() { return { id: 1, token: 'tok', expiresAt: new Date() } } }
    expect(await createInvite('https://om.example', api)).toEqual({ link: 'https://om.example/invite#tok' })
  })

  it('resolves to the reason when it fails', async () => {
    const api = { async createInvite(): Promise<never> { throw answer(403) } }
    expect(await createInvite('https://om.example', api)).toEqual({ message: 'Only an admin can do this.' })
  })
})

describe('cancelInvite', () => {
  it('resolves to null, and treats an invite that is already gone as cancelled', async () => {
    expect(await cancelInvite(4, { async deleteInvite(req) { expect(req).toEqual({ id: 4 }) } })).toBeNull()
    expect(await cancelInvite(4, { async deleteInvite() { throw answer(404) } })).toBeNull()
    expect(await cancelInvite(4, { async deleteInvite() { throw answer(500, { error: 'boom' }) } })).toBe('boom')
  })
})

describe('adminInviteNote', () => {
  it('says how long the link lasts, that it works once, what it makes, and that it joins no space', () => {
    expect(adminInviteNote()).toBe("Valid for 7 days, once. Anyone with this link can create an account. It joins no space: to share a space, invite from the space's page.")
  })
})

describe('the instance messages in French', () => {
  beforeAll(() => {
    i18n.loadAndActivate({ locale: 'fr-FR', messages: fr })
  })

  afterAll(() => {
    i18n.loadAndActivate({ locale: 'en-US', messages: en })
  })

  it('names the account line in French', () => {
    const row = (over: Partial<Parameters<typeof accountNameText>[0]>) => accountNameText({
      username: 'bob', admin: false, secondFactor: false, you: false, createdAt: '', lastSeen: '', passwordNotChosen: false, ...over,
    })
    expect(row({})).toBe('bob')
    expect(row({ admin: true })).toBe('bob · administrateur')
    expect(row({ secondFactor: true })).toBe('bob · deuxième facteur')
    expect(row({ admin: true, secondFactor: true })).toBe('bob · administrateur · deuxième facteur')
    expect(row({ you: true })).toBe('bob (vous)')
    expect(row({ admin: true, you: true })).toBe('bob · administrateur (vous)')
  })

  it('says what each action does in French', () => {
    expect(makeAdminText('bob')).toBe('Faire de bob un administrateur\u00a0? Un administrateur gère tous les comptes, invite des personnes et voit les sauvegardes.')
    expect(removeText('alice')).toBe('Supprimer alice\u00a0? Le compte est déconnecté partout et ne peut plus se connecter. Les données sont conservées.')
    expect(lastAdminMessage()).toBe("L'instance a besoin d'au moins un administrateur.")
  })
})
