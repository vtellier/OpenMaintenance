import { readFileSync } from 'node:fs'
import { i18n } from '@lingui/core'
import { afterEach, describe, expect, it } from 'vitest'
import { messages as en } from '@/locales/en/messages'
import { messages as es } from '@/locales/es/messages'
import { messages as fr } from '@/locales/fr/messages'
import { refusalReason, refusalText } from '@/lib/refusals'

const contract = readFileSync(new URL('../../../backend/api/openapi.yaml', import.meta.url), 'utf8')
const schema = contract.slice(contract.indexOf('\n    ErrorCode:\n')).split(/\n {4}(?=\S)/)[1]
const codes = [...schema.matchAll(/^ {8}- (\w+)$/gm)].map(m => m[1])
const paramsOf = new Map([...schema.matchAll(/^ {8}(\w+): \[(.*)\]$/gm)].map(m => [m[1], m[2].split(', ')]))

const samples: Record<string, { value: number | string, shown: string }> = {
  min: { value: 1234, shown: '1,234' },
  max: { value: 5678, shown: '5,678' },
  current: { value: 9012, shown: '9,012' },
  count: { value: 3456, shown: '3,456' },
  hours: { value: 7890, shown: '7,890' },
  place: { value: 4321, shown: '4,321' },
  date: { value: '2014-05-27', shown: 'May 27, 2014' },
}
const sampleParams = Object.fromEntries(Object.entries(samples).map(([name, s]) => [name, s.value]))

afterEach(() => i18n.loadAndActivate({ locale: 'en-US', messages: en }))

describe('the codes of the contract', () => {
  it('are read from openapi.yaml', () => {
    expect(codes).toContain('wrong_credentials')
    expect(codes.length).toBeGreaterThan(30)
    expect(paramsOf.get('username_invalid')).toEqual(['min', 'max'])
  })

  it.each(codes)('words %s with its values', code => {
    const text = refusalText(code, sampleParams)
    expect(text).toBeTruthy()
    expect(text).not.toMatch(/[{}]/)
    for (const name of paramsOf.get(code) ?? []) expect(text).toContain(samples[name].shown)
  })

  it.each([...paramsOf.keys()])('does not word %s without its values', code => {
    expect(refusalText(code, {})).toBeNull()
  })

  it.each(codes)('words %s in French and in Spanish', code => {
    const english = refusalText(code, sampleParams)
    for (const [locale, messages] of [['fr-FR', fr], ['es-ES', es]] as const) {
      i18n.loadAndActivate({ locale, messages })
      expect(refusalText(code, sampleParams)).not.toBe(english)
    }
  })
})

describe('refusalReason', () => {
  it.each<[unknown, string | null]>([
    [{ error: 'Use at least 12 characters.', code: 'password_too_short', params: { min: 12 } }, 'Use at least 12 characters.'],
    [{ error: 'Autre.', code: 'wrong_code' }, 'Wrong code.'],
    [{ error: 'You have 1 access token.', code: 'too_many_tokens', params: { max: 1 } }, 'You have 1 access token already: revoke one first.'],
    [{ error: 'New rule.', code: 'a_code_of_tomorrow' }, 'New rule.'],
    [{ error: 'Odd.', code: 'toString' }, 'Odd.'],
    [{ error: 'No values.', code: 'password_too_short' }, 'No values.'],
    [{ error: 'No code.' }, 'No code.'],
    [{ code: 'a_code_of_tomorrow' }, null],
    [{}, null],
    [null, null],
  ])('%j', (body, want) => {
    expect(refusalReason(body)).toBe(want)
  })
})
