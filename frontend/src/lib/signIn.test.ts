import { describe, expect, it } from 'vitest'
import { ResponseError } from '@generated/api/runtime'
import {
  nextOf, safeNext, shouldGoToSignIn, signIn, signInUrl, verifySessionCode,
} from '@/lib/signIn'
import type { SessionCodeChecker, SessionCreator } from '@/lib/signIn'

const answer = (status: number, body: unknown = { error: 'x' }, headers: Record<string, string> = {}) =>
  new ResponseError(new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers }))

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
    ['/invite', '/'],
    ['/invite#tok', '/'],
    ['/invite?x=1', '/'],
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

  it('is false on the sign-in, set-password and invite pages, which would loop', () => {
    expect(shouldGoToSignIn({ ...base, currentPath: '/sign-in' })).toBe(false)
    expect(shouldGoToSignIn({ ...base, currentPath: '/set-password' })).toBe(false)
    expect(shouldGoToSignIn({ ...base, currentPath: '/invite' })).toBe(false)
  })
})

describe('signIn', () => {
  function fakeApi(outcome?: unknown, answer?: { secondFactor?: boolean }) {
    const calls: { username: string, password: string }[] = []
    const api: SessionCreator = {
      async createSession(req) {
        calls.push(req.signInRequest)
        if (outcome) throw outcome
        return answer
      },
    }
    return { api, calls }
  }

  it('sends the username and password as typed, and reports success', async () => {
    const { api, calls } = fakeApi()
    expect(await signIn({ username: 'Alice', password: ' pass word ' }, api)).toEqual({ kind: 'signed-in' })
    expect(calls).toEqual([{ username: 'Alice', password: ' pass word ' }])
  })

  it('asks for the code when the account has a second factor', async () => {
    const { api } = fakeApi(undefined, { secondFactor: true })
    expect(await signIn({ username: 'a', password: 'b' }, api)).toEqual({ kind: 'code' })
  })

  it('clears the password after wrong credentials', async () => {
    const { api } = fakeApi(answer(401))
    expect(await signIn({ username: 'a', password: 'b' }, api)).toEqual({
      kind: 'failed', message: 'Wrong username or password.', clearPassword: true,
    })
  })

  it('says how long to wait after a 429, from Retry-After', async () => {
    const { api } = fakeApi(answer(429, undefined, { 'Retry-After': '120' }))
    expect(await signIn({ username: 'a', password: 'b' }, api)).toEqual({
      kind: 'failed', message: 'Too many attempts. Try again in 2 minutes.', clearPassword: false,
    })
  })

  it('refuses plain HTTP with the HTTPS message', async () => {
    const { api } = fakeApi(answer(403))
    const result = await signIn({ username: 'a', password: 'b' }, api)
    expect(result).toMatchObject({ kind: 'failed', message: 'Use HTTPS to sign in: your password would cross the network unencrypted.' })
  })

  it('does not show a reason it was not given by the sign-in form', async () => {
    const { api } = fakeApi(answer(500))
    expect(await signIn({ username: 'a', password: 'b' }, api)).toEqual({
      kind: 'failed', message: 'Could not sign in. Try again.', clearPassword: false,
    })
  })

  it('says the server could not be reached when there is no answer', async () => {
    const { api } = fakeApi(new TypeError('Failed to fetch'))
    expect(await signIn({ username: 'a', password: 'b' }, api)).toEqual({
      kind: 'failed', message: '⚠ Could not reach the OpenMaintenance server.', clearPassword: false,
    })
  })
})

describe('verifySessionCode', () => {
  function fakeCodeApi(outcome?: unknown) {
    const calls: { code: string }[] = []
    const api: SessionCodeChecker = {
      async secondFactorCode(req) {
        calls.push(req.secondFactorCodeRequest)
        if (outcome) throw outcome
      },
    }
    return { api, calls }
  }

  it('sends the code as typed, and signs in', async () => {
    const { api, calls } = fakeCodeApi()
    expect(await verifySessionCode('k7qm2-x9cfd', api)).toEqual({ kind: 'signed-in' })
    expect(calls).toEqual([{ code: 'k7qm2-x9cfd' }])
  })

  it('shows the same answer for a wrong or used code, says to wait for the next one, and clears the field', async () => {
    const { api } = fakeCodeApi(answer(400, { error: 'Wrong code.', code: 'wrong_code' }))
    expect(await verifySessionCode('123456', api)).toEqual({
      kind: 'failed', message: 'Wrong code. If you just used a code, wait for the next one.', clearCode: true,
    })
  })

  it('goes back to the password when the pending session is gone', async () => {
    const { api } = fakeCodeApi(answer(401))
    expect(await verifySessionCode('123456', api)).toEqual({ kind: 'restart' })
  })

  it('says how long to wait after a 429, from Retry-After', async () => {
    const { api } = fakeCodeApi(answer(429, undefined, { 'Retry-After': '90' }))
    expect(await verifySessionCode('123456', api)).toEqual({
      kind: 'failed', message: 'Too many attempts. Try again in 2 minutes.', clearCode: false,
    })
  })
})
