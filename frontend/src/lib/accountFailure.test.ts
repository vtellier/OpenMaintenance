import { describe, expect, it } from 'vitest'
import { ResponseError } from '@generated/api/runtime'
import { failureOf, httpsRefusedMessage, tooManyAttemptsMessage } from '@/lib/accountFailure'

const answer = (status: number, body: unknown = { error: 'reason' }, headers: Record<string, string> = {}) =>
  new ResponseError(new Response(JSON.stringify(body), { status, headers }))

const options = { fallback: 'Could not. Try again.', https: httpsRefusedMessage(' to sign in') }

describe('tooManyAttemptsMessage', () => {
  it.each<[string | null, string]>([
    ['60', 'Too many attempts. Try again in 1 minute.'],
    ['61', 'Too many attempts. Try again in 2 minutes.'],
    ['120', 'Too many attempts. Try again in 2 minutes.'],
    ['1', 'Too many attempts. Try again in 1 minute.'],
    [null, 'Too many attempts. Try again later.'],
    ['soon', 'Too many attempts. Try again later.'],
  ])('Retry-After %s', (retryAfter, want) => {
    expect(tooManyAttemptsMessage(retryAfter)).toBe(want)
  })
})

describe('httpsRefusedMessage', () => {
  it('names what the password is sent for, when it matters', () => {
    expect(httpsRefusedMessage(' to sign in')).toBe('Use HTTPS to sign in: your password would cross the network unencrypted.')
    expect(httpsRefusedMessage()).toBe('Use HTTPS: your password would cross the network unencrypted.')
  })
})

describe('failureOf', () => {
  it('says the server could not be reached when there is no answer', async () => {
    expect(await failureOf(new TypeError('Failed to fetch'), options)).toEqual({
      status: null, message: '⚠ Could not reach the OpenMaintenance server.',
    })
  })

  it('says how long to wait on a 429', async () => {
    expect(await failureOf(answer(429, {}, { 'Retry-After': '120' }), options)).toEqual({
      status: 429, message: 'Too many attempts. Try again in 2 minutes.',
    })
  })

  it('gives the HTTPS message on a 403', async () => {
    expect(await failureOf(answer(403), options)).toEqual({
      status: 403, message: 'Use HTTPS to sign in: your password would cross the network unencrypted.',
    })
  })

  it('prefers the text of the caller for a status', async () => {
    expect(await failureOf(answer(401), { ...options, byStatus: { 401: 'Wrong.' } })).toEqual({ status: 401, message: 'Wrong.' })
  })

  it("gives the server's reason, else the fallback", async () => {
    expect(await failureOf(answer(400, { error: 'Too short.' }), options)).toEqual({ status: 400, message: 'Too short.' })
    expect(await failureOf(answer(500, 'not json'), options)).toEqual({ status: 500, message: 'Could not. Try again.' })
  })

  it('keeps the server reason out when the caller says so', async () => {
    expect(await failureOf(answer(500), { ...options, serverReason: false })).toEqual({ status: 500, message: 'Could not. Try again.' })
  })
})
