import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { i18n } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import { messages as fr } from '@/locales/fr/messages'
import { ResponseError } from '@generated/api/runtime'
import {
  acceptInvite, alreadyMemberMessage, inviteLead, inviteExpiredMessage, joinInvite, lookupInvite, signedInUsername, signInAndJoin, usernameProblem, verifyAndJoin,
} from '@/lib/inviteForm'
import type { InviteJoiner, InviteLookup, InviteUser, SessionReader } from '@/lib/inviteForm'
import type { SessionCodeChecker, SessionCreator } from '@/lib/signIn'

const answer = (status: number, body: unknown = { error: 'reason' }, headers: Record<string, string> = {}) =>
  new ResponseError(new Response(JSON.stringify(body), { status, headers }))

const twelve = 'abcdefghijkl'
const form = { username: 'bob', password: twelve, repeat: twelve }

describe('usernameProblem', () => {
  it.each(['bob', 'abc', 'a.b_c-d', 'x'.repeat(32), 'Bob', 'ALICE.9'])('accepts %j', username => {
    expect(usernameProblem(username)).toBeNull()
  })

  it.each(['', 'ab', 'x'.repeat(33), 'bob smith', 'bob!', 'bób', 'bob@home'])('refuses %j', username => {
    expect(usernameProblem(username)).toBe('A username has 3 to 32 characters: a–z, 0–9, . _ -')
  })
})

describe('inviteExpiredMessage', () => {
  it('is the text of the spec', () => {
    expect(inviteExpiredMessage()).toBe('This invite has expired or was already used. Ask the person who sent it for a new one.')
  })
})

describe('lookupInvite', () => {
  const api = (outcome?: unknown, found: { spaceName?: string } = {}): InviteLookup => ({
    async lookupInvite(req) {
      expect(req.inviteLookupRequest).toEqual({ token: 'tok' })
      if (outcome) throw outcome
      return found
    },
  })

  it('is ready for a valid invite, into no space for the admin\'s', async () => {
    expect(await lookupInvite('tok', api())).toEqual({ kind: 'ready', spaceName: null })
  })

  it('names the space of an invite into a space', async () => {
    expect(await lookupInvite('tok', api(undefined, { spaceName: 'Our boat' }))).toEqual({ kind: 'ready', spaceName: 'Our boat' })
  })

  it('is expired on a 404', async () => {
    expect(await lookupInvite('tok', api(answer(404)))).toEqual({ kind: 'expired' })
  })

  it('gives the wait on a 429', async () => {
    expect(await lookupInvite('tok', api(answer(429, {}, { 'Retry-After': '120' })))).toEqual({
      kind: 'failed', message: 'Too many attempts. Try again in 2 minutes.',
    })
  })

  it('says the server did not answer', async () => {
    expect(await lookupInvite('tok', api(new TypeError('Failed to fetch')))).toEqual({
      kind: 'failed', message: '⚠ Could not reach the OpenMaintenance server.',
    })
  })
})

describe('lookupInvite signal', () => {
  it('passes the abort signal to the request', async () => {
    const controller = new AbortController()
    let seen: AbortSignal | undefined
    const api: InviteLookup = {
      async lookupInvite(_req, init) {
        seen = init?.signal
        return {}
      },
    }
    await lookupInvite('tok', api, controller.signal)
    expect(seen).toBe(controller.signal)
  })
})

describe('signedInUsername', () => {
  const reader = (outcome: unknown): SessionReader => ({
    async getSession() {
      if (outcome instanceof Error) throw outcome
      return outcome as never
    },
  })

  it('is the username of the signed-in account', async () => {
    expect(await signedInUsername(reader({ open: false, account: { username: 'alice', admin: false } }))).toBe('alice')
  })

  it('is null on an open instance, with no session, or with no answer', async () => {
    expect(await signedInUsername(reader({ open: true }))).toBeNull()
    expect(await signedInUsername(reader(answer(401)))).toBeNull()
    expect(await signedInUsername(reader(new TypeError('Failed to fetch')))).toBeNull()
  })
})

describe('acceptInvite', () => {
  function fakeApi(outcome?: unknown) {
    const calls: unknown[] = []
    const api: InviteUser = {
      async useInvite(req) {
        calls.push(req.useInviteRequest)
        if (outcome) throw outcome
      },
    }
    return { api, calls }
  }

  it('sends the token, the username and the password', async () => {
    const { api, calls } = fakeApi()
    expect(await acceptInvite('tok', form, api)).toEqual({ kind: 'created' })
    expect(calls).toEqual([{ token: 'tok', username: 'bob', password: twelve }])
  })

  it('sends the username as typed: the server stores it in lower case', async () => {
    const { api, calls } = fakeApi()
    await acceptInvite('tok', { ...form, username: 'Bob' }, api)
    expect(calls).toEqual([{ token: 'tok', username: 'Bob', password: twelve }])
  })

  it('checks the username before asking the server, under the username', async () => {
    const { api, calls } = fakeApi()
    expect(await acceptInvite('tok', { ...form, username: 'b!' }, api)).toEqual({
      kind: 'failed', field: 'username', message: 'A username has 3 to 32 characters: a–z, 0–9, . _ -',
    })
    expect(calls).toEqual([])
  })

  it('checks the two passwords before asking the server, under the fields', async () => {
    const { api, calls } = fakeApi()
    expect(await acceptInvite('tok', { ...form, repeat: 'other' }, api)).toEqual({
      kind: 'failed', field: 'form', message: 'The two passwords do not match.',
    })
    expect(await acceptInvite('tok', { ...form, password: 'short', repeat: 'short' }, api)).toEqual({
      kind: 'failed', field: 'form', message: 'The password must be at least 12 characters.',
    })
    expect(calls).toEqual([])
  })

  it('says a taken username under the username', async () => {
    const { api } = fakeApi(answer(400, { error: 'That username is taken.', code: 'username_taken' }))
    expect(await acceptInvite('tok', form, api)).toEqual({ kind: 'failed', field: 'username', message: 'This username is taken.' })
  })

  it("gives the server's reason under the fields for any other 400", async () => {
    const { api } = fakeApi(answer(400, { error: 'That password is too common.' }))
    expect(await acceptInvite('tok', form, api)).toEqual({ kind: 'failed', field: 'form', message: 'That password is too common.' })
  })

  it('is expired on a 404', async () => {
    const { api } = fakeApi(answer(404))
    expect(await acceptInvite('tok', form, api)).toEqual({ kind: 'expired' })
  })

  it('gives the wait on a 429', async () => {
    const { api } = fakeApi(answer(429, {}, { 'Retry-After': '60' }))
    expect(await acceptInvite('tok', form, api)).toEqual({
      kind: 'failed', field: 'form', message: 'Too many attempts. Try again in 1 minute.',
    })
  })

  it('refuses plain HTTP with the HTTPS message', async () => {
    const { api } = fakeApi(answer(403))
    expect(await acceptInvite('tok', form, api)).toEqual({
      kind: 'failed', field: 'form', message: 'Use HTTPS: your password would cross the network unencrypted.',
    })
  })

  it('says the server did not answer', async () => {
    const { api } = fakeApi(new TypeError('Failed to fetch'))
    expect(await acceptInvite('tok', form, api)).toEqual({
      kind: 'failed', field: 'form', message: '⚠ Could not reach the OpenMaintenance server.',
    })
  })
})

describe('inviteLead', () => {
  it('names the instance for the admin\'s invite', () => {
    expect(inviteLead(null)).toEqual({ before: 'You are invited to this OpenMaintenance.', name: null, after: '' })
  })

  it('names the space for an invite into a space', () => {
    expect(inviteLead('Our boat')).toEqual({ before: 'You are invited to join ', name: 'Our boat', after: '.' })
  })
})

describe('alreadyMemberMessage', () => {
  it('is the text of the spec', () => {
    expect(alreadyMemberMessage('Our boat')).toBe('You are already a member of Our boat.')
  })
})

describe('joinInvite', () => {
  const api = (outcome?: unknown): InviteJoiner & { calls: unknown[] } => {
    const calls: unknown[] = []
    return {
      calls,
      async joinSpaceByInvite(req) {
        calls.push(req.inviteLookupRequest)
        if (outcome instanceof Error) throw outcome
        return outcome as never ?? { slug: 'our-boat', name: 'Our boat', role: 'member' }
      },
    }
  }

  it('sends the token and gives the space to open', async () => {
    const fake = api()
    expect(await joinInvite('tok', fake)).toEqual({ kind: 'joined', slug: 'our-boat' })
    expect(fake.calls).toEqual([{ token: 'tok' }])
  })

  it('tells an account that is already in the space, with its address', async () => {
    expect(await joinInvite('tok', api(answer(409, { error: 'already a member', code: 'already_member', slug: 'our-boat' }))))
      .toEqual({ kind: 'already-member', slug: 'our-boat' })
  })

  it('shows the server\'s reason for a 409 that is not already_member', async () => {
    expect(await joinInvite('tok', api(answer(409, { error: 'conflict' })))).toEqual({ kind: 'failed', message: 'conflict' })
  })

  it('is expired on a 404', async () => {
    expect(await joinInvite('tok', api(answer(404)))).toEqual({ kind: 'expired' })
  })

  it('gives the wait on a 429', async () => {
    expect(await joinInvite('tok', api(answer(429, {}, { 'Retry-After': '300' })))).toEqual({
      kind: 'failed', message: 'Too many attempts. Try again in 5 minutes.',
    })
  })

  it('says the server did not answer', async () => {
    expect(await joinInvite('tok', api(new TypeError('Failed to fetch')))).toEqual({
      kind: 'failed', message: '⚠ Could not reach the OpenMaintenance server.',
    })
  })
})

describe('signInAndJoin', () => {
  const creds = { username: 'Bob', password: twelve }
  const sessions = (outcome?: unknown, answer?: { secondFactor?: boolean }): SessionCreator & { calls: unknown[] } => {
    const calls: unknown[] = []
    return {
      calls,
      async createSession(req: { signInRequest: unknown }) {
        calls.push(req.signInRequest)
        if (outcome) throw outcome
        return answer
      },
    }
  }
  const joiner = (outcome?: unknown): InviteJoiner & { calls: unknown[] } => {
    const calls: unknown[] = []
    return {
      calls,
      async joinSpaceByInvite(req) {
        calls.push(req.inviteLookupRequest)
        if (outcome) throw outcome
        return { slug: 'our-boat', name: 'Our boat', role: 'member' }
      },
    }
  }

  it('signs in with the username as typed, then joins', async () => {
    const session = sessions()
    const join = joiner()
    expect(await signInAndJoin('tok', creds, session, join)).toEqual({ kind: 'joined', slug: 'our-boat' })
    expect(session.calls).toEqual([{ username: 'Bob', password: twelve }])
    expect(join.calls).toEqual([{ token: 'tok' }])
  })

  it('waits for the code when the account has a second factor, and joins after it', async () => {
    const join = joiner()
    expect(await signInAndJoin('tok', creds, sessions(undefined, { secondFactor: true }), join)).toEqual({ kind: 'code' })
    expect(join.calls).toEqual([])
    const codeChecks: unknown[] = []
    const codes: SessionCodeChecker = {
      async secondFactorCode(req) {
        codeChecks.push(req.secondFactorCodeRequest)
      },
    }
    expect(await verifyAndJoin('tok', '123456', codes, join)).toEqual({ kind: 'joined', slug: 'our-boat' })
    expect(codeChecks).toEqual([{ code: '123456' }])
    expect(join.calls).toEqual([{ token: 'tok' }])
  })

  it('does not join when signing in fails, and says so as the sign-in page does', async () => {
    const join = joiner()
    expect(await signInAndJoin('tok', creds, sessions(answer(401)), join)).toEqual({
      kind: 'sign-in-failed', message: 'Wrong username or password.', clearPassword: true,
    })
    expect(await signInAndJoin('tok', creds, sessions(answer(429, {}, { 'Retry-After': '60' })), join)).toEqual({
      kind: 'sign-in-failed', message: 'Too many attempts. Try again in 1 minute.', clearPassword: false,
    })
    expect(await signInAndJoin('tok', creds, sessions(answer(403)), join)).toEqual({
      kind: 'sign-in-failed', message: 'Use HTTPS to sign in: your password would cross the network unencrypted.', clearPassword: false,
    })
    expect(join.calls).toEqual([])
  })

  it('gives the join\'s answer when the join fails after signing in', async () => {
    expect(await signInAndJoin('tok', creds, sessions(), joiner(answer(404)))).toEqual({ kind: 'expired' })
    expect(await signInAndJoin('tok', creds, sessions(), joiner(answer(409, { error: 'x', code: 'already_member', slug: 'our-boat' }))))
      .toEqual({ kind: 'already-member', slug: 'our-boat' })
  })
})

describe('the invite messages in French', () => {
  beforeAll(() => {
    i18n.loadAndActivate({ locale: 'fr-FR', messages: fr })
  })

  afterAll(() => {
    i18n.loadAndActivate({ locale: 'en-US', messages: en })
  })

  it('keeps the space name marked bold, wherever the translation puts it', () => {
    expect(inviteLead('Our boat')).toEqual({ before: 'Vous êtes invité à rejoindre ', name: 'Our boat', after: '.' })
    expect(inviteLead(null)).toEqual({ before: 'Vous êtes invité à rejoindre cette instance OpenMaintenance.', name: null, after: '' })
  })

  it('says already member in French, with the space name inside the message', () => {
    expect(alreadyMemberMessage('Our boat')).toBe('Vous êtes déjà membre de Our boat.')
  })

  it('says the expired invite in French', () => {
    expect(inviteExpiredMessage()).toBe("Cette invitation a expiré ou a déjà été utilisée. Demandez une nouvelle invitation à la personne qui vous l'a envoyée.")
  })
})
