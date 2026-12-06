import { describe, expect, it } from 'vitest'
import { ResponseError } from '@generated/api/runtime'
import {
  nextOf, safeNext, shouldGoToSignIn, signIn, signInFailureMessage, signInUrl,
} from '@/lib/signIn'
import type { SessionCreator } from '@/lib/signIn'

const answer = (status: number, headers: Record<string, string> = {}) =>
  new ResponseError(new Response(JSON.stringify({ error: 'x' }), { status, headers }))

describe('safeNext', () => {
  it.each<[string | null, string]>([
    ['/equipments/3?tab=info', '/equipments/3?tab=info'],
    ['/', '/'],
    ['/settings/password', '/settings/password'],
    // Not a path on this site: go home.
    [null, '/'],
    ['', '/'],
    ['//evil.example', '/'],
    ['//evil.example/path', '/'],
    ['/\\evil.example', '/'], // browsers read a backslash as a slash
    ['/\t/evil.example', '/'], // browsers drop tabs and newlines inside a URL
    ['/\n/evil.example', '/'],
    ['https://evil.example', '/'],
    ['javascript:alert(1)', '/'],
    ['equipments', '/'],
    // The sign-in pages themselves would loop.
    ['/sign-in', '/'],
    ['/sign-in?next=/history', '/'],
    ['/set-password', '/'],
  ])('%j loads %j', (raw, expected) => {
    expect(safeNext(raw)).toBe(expected)
  })
})

describe('nextOf', () => {
  it('reads next from the query string, safely', () => {
    expect(nextOf('?next=%2Fhistory%3Fx%3D1')).toBe('/history?x=1')
    expect(nextOf('')).toBe('/')
    expect(nextOf('?next=%2F%2Fevil.example')).toBe('/')
  })
})

describe('signInUrl', () => {
  it('carries the path and query of the current page, encoded', () => {
    expect(signInUrl('/equipments/3', '?tab=info')).toBe('/sign-in?next=%2Fequipments%2F3%3Ftab%3Dinfo')
    expect(signInUrl('/', '')).toBe('/sign-in?next=%2F')
  })

  it('round-trips through nextOf', () => {
    const url = signInUrl('/history', '?equipment=2&a=b%20c')
    expect(nextOf(url.slice(url.indexOf('?')))).toBe('/history?equipment=2&a=b%20c')
  })
})

describe('shouldGoToSignIn', () => {
  const base = { status: 401, method: 'GET', requestPath: '/api/equipments', currentPath: '/equipments' }

  it('is true for a 401 on any API call', () => {
    expect(shouldGoToSignIn(base)).toBe(true)
    expect(shouldGoToSignIn({ ...base, method: 'DELETE', requestPath: '/api/session' })).toBe(true)
    expect(shouldGoToSignIn({ ...base, requestPath: '/api/session' })).toBe(true)
  })

  it("is false for the sign-in request's own 401 (wrong credentials)", () => {
    expect(shouldGoToSignIn({ ...base, method: 'POST', requestPath: '/api/session' })).toBe(false)
  })

  it('is false for any other status', () => {
    for (const status of [200, 204, 400, 403, 404, 429, 500]) {
      expect(shouldGoToSignIn({ ...base, status })).toBe(false)
    }
  })

  it('is false on the sign-in and set-password pages, which would loop', () => {
    expect(shouldGoToSignIn({ ...base, currentPath: '/sign-in' })).toBe(false)
    expect(shouldGoToSignIn({ ...base, currentPath: '/set-password' })).toBe(false)
  })
})

describe('signInFailureMessage', () => {
  it.each<[number, string | null, string]>([
    [401, null, 'Wrong username or password.'],
    [429, '60', 'Too many attempts. Try again in 1 minute.'],
    [429, '61', 'Too many attempts. Try again in 2 minutes.'],
    [429, '900', 'Too many attempts. Try again in 15 minutes.'],
    [429, '1', 'Too many attempts. Try again in 1 minute.'],
    [429, null, 'Too many attempts. Try again later.'],
    [429, 'soon', 'Too many attempts. Try again later.'],
    [403, null, 'Use HTTPS to sign in: your password would cross the network unencrypted.'],
    [500, null, 'Could not sign in. Try again.'],
  ])('%i with Retry-After %j: %j', (status, retryAfter, expected) => {
    expect(signInFailureMessage(status, retryAfter)).toBe(expected)
  })
})

describe('signIn', () => {
  function fakeApi(outcome?: unknown) {
    const calls: { username: string, password: string }[] = []
    const api: SessionCreator = {
      async createSession(req) {
        calls.push(req.signInRequest)
        if (outcome) throw outcome
      },
    }
    return { api, calls }
  }

  it('sends the username and password as typed, and reports success', async () => {
    const { api, calls } = fakeApi()
    expect(await signIn({ username: 'Alice', password: ' pass word ' }, api)).toEqual({ kind: 'signed-in' })
    expect(calls).toEqual([{ username: 'Alice', password: ' pass word ' }])
  })

  it('clears the password after wrong credentials', async () => {
    const { api } = fakeApi(answer(401))
    expect(await signIn({ username: 'a', password: 'b' }, api)).toEqual({
      kind: 'failed', message: 'Wrong username or password.', clearPassword: true,
    })
  })

  it('says how long to wait after a 429, from Retry-After', async () => {
    const { api } = fakeApi(answer(429, { 'Retry-After': '120' }))
    expect(await signIn({ username: 'a', password: 'b' }, api)).toEqual({
      kind: 'failed', message: 'Too many attempts. Try again in 2 minutes.', clearPassword: false,
    })
  })

  it('refuses plain HTTP with the HTTPS message', async () => {
    const { api } = fakeApi(answer(403))
    const result = await signIn({ username: 'a', password: 'b' }, api)
    expect(result).toMatchObject({ kind: 'failed', message: 'Use HTTPS to sign in: your password would cross the network unencrypted.' })
  })

  it('says the server could not be reached when there is no answer', async () => {
    const { api } = fakeApi(new TypeError('Failed to fetch'))
    expect(await signIn({ username: 'a', password: 'b' }, api)).toEqual({
      kind: 'failed', message: '⚠ Could not reach the OpenMaintenance server.', clearPassword: false,
    })
  })
})
