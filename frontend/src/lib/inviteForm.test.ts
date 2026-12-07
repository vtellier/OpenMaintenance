import { describe, expect, it } from 'vitest'
import { ResponseError } from '@generated/api/runtime'
import { acceptInvite, inviteExpiredMessage, lookupInvite, signedInUsername, usernameProblem } from '@/lib/inviteForm'
import type { InviteLookup, InviteUser, SessionReader } from '@/lib/inviteForm'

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
    expect(inviteExpiredMessage).toBe('This invite has expired or was already used. Ask the person who sent it for a new one.')
  })
})

describe('lookupInvite', () => {
  const api = (outcome?: unknown): InviteLookup => ({
    async lookupInvite(req) {
      expect(req.inviteLookupRequest).toEqual({ token: 'tok' })
      if (outcome) throw outcome
      return {}
    },
  })

  it('is ready for a valid invite', async () => {
    expect(await lookupInvite('tok', api())).toEqual({ kind: 'ready' })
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
