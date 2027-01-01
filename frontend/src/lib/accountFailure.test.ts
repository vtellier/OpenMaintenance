import { describe, expect, it } from 'vitest'
import { i18n } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import { messages as fr } from '@/locales/fr/messages'
import { ResponseError } from '@generated/api/runtime'
import { failureOf, httpsRefusedMessage, tooManyAttemptsMessage } from '@/lib/accountFailure'

const answer = (status: number, body: unknown = { error: 'reason' }, headers: Record<string, string> = {}) =>
  new ResponseError(new Response(JSON.stringify(body), { status, headers }))

const options = { fallback: 'Could not. Try again.', https: httpsRefusedMessage(true) }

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

describe('failureOf without an answer', () => {
  it('says the server was not reached, in the language in use', async () => {
    i18n.loadAndActivate({ locale: 'fr-FR', messages: fr })
    try {
      expect((await failureOf(new TypeError('Failed to fetch'), options)).message)
        .toBe('⚠ Impossible de contacter le serveur OpenMaintenance.')
    } finally {
      i18n.loadAndActivate({ locale: 'en-US', messages: en })
    }
  })
})

describe('httpsRefusedMessage', () => {
  it('names what the password is sent for, when it matters', () => {
    expect(httpsRefusedMessage(true)).toBe('Use HTTPS to sign in: your password would cross the network unencrypted.')
    expect(httpsRefusedMessage()).toBe('Use HTTPS: your password would cross the network unencrypted.')
    expect(httpsRefusedMessage(false)).toBe('Use HTTPS: your password would cross the network unencrypted.')
  })
})

describe('failureOf', () => {
  it('says the server could not be reached when there is no answer', async () => {
    expect(await failureOf(new TypeError('Failed to fetch'), options)).toEqual({
      status: null, message: '⚠ Could not reach the OpenMaintenance server.', code: null,
    })
  })

  it('says how long to wait on a 429', async () => {
    expect(await failureOf(answer(429, {}, { 'Retry-After': '120' }), options)).toEqual({
      status: 429, message: 'Too many attempts. Try again in 2 minutes.', code: null,
    })
  })

  it('gives the HTTPS message on a 403', async () => {
    expect(await failureOf(answer(403), options)).toEqual({
      status: 403, message: 'Use HTTPS to sign in: your password would cross the network unencrypted.', code: null,
    })
  })

  it('gives the code of the error body, whatever its text', async () => {
    expect(await failureOf(answer(400, { error: 'Autre texte.', code: 'wrong_current_password' }), options)).toEqual({
      status: 400, message: 'The current password is wrong.', code: 'wrong_current_password',
    })
  })

  it('prefers the text of the caller for a status', async () => {
    expect(await failureOf(answer(401), { ...options, byStatus: { 401: 'Wrong.' } })).toEqual({ status: 401, message: 'Wrong.', code: null })
  })

  it("gives the server's reason, else the fallback", async () => {
    expect(await failureOf(answer(400, { error: 'Too short.' }), options)).toEqual({ status: 400, message: 'Too short.', code: null })
    expect(await failureOf(answer(500, 'not json'), options)).toEqual({ status: 500, message: 'Could not. Try again.', code: null })
  })

  it('keeps the server reason out when the caller says so', async () => {
    expect(await failureOf(answer(500), { ...options, serverReason: false })).toEqual({ status: 500, message: 'Could not. Try again.', code: null })
  })
})
