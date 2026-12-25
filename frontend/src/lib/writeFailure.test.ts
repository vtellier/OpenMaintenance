import { describe, expect, it } from 'vitest'
import { ResponseError } from '@generated/api/runtime'
import { writeFailureOf, writeFailureMessage } from '@/lib/writeFailure'

const answered = (status: number, body: string) => new ResponseError(new Response(body, { status }))

describe('writeFailureOf', () => {
  it('is unknown when nothing answered', async () => {
    expect(await writeFailureOf(new TypeError('Failed to fetch'))).toEqual({ kind: 'unknown' })
  })

  it.each([
    [502, '<html>Bad Gateway</html>'],
    [503, ''],
    [504, '{"message": "timeout"}'],
  ])('is unknown for a %i without the API error', async (status, body) => {
    expect(await writeFailureOf(answered(status, body))).toEqual({ kind: 'unknown' })
  })

  it('is refused with the reason the API gives, whatever the status', async () => {
    expect(await writeFailureOf(answered(400, '{"error": "name is required"}'))).toEqual({ kind: 'refused', reason: 'name is required', index: null })
    expect(await writeFailureOf(answered(503, '{"error": "busy"}'))).toEqual({ kind: 'refused', reason: 'busy', index: null })
  })

  it('carries the place of the refused job of a batch', async () => {
    expect(await writeFailureOf(answered(400, '{"error": "no", "index": 2}'))).toEqual({ kind: 'refused', reason: 'no', index: 2 })
  })

  it('is refused without a reason for another status', async () => {
    expect(await writeFailureOf(answered(500, 'oops'))).toEqual({ kind: 'refused', reason: null, index: null })
  })
})

describe('writeFailureMessage', () => {
  it('says the reason, the fallback without one, or where to check', async () => {
    expect(await writeFailureMessage(answered(400, '{"error": "name is required"}'), 'Failed to save', 'the history')).toBe('name is required')
    expect(await writeFailureMessage(answered(500, ''), 'Failed to save', 'the history')).toBe('Failed to save')
    expect(await writeFailureMessage(new Error('network'), 'Failed to save', 'the history'))
      .toBe('No answer from the server. Check the history before saving again.')
  })
})
