import { describe, expect, it } from 'vitest'
import { ResponseError } from '@generated/api/runtime'
import { cancelSpaceInvite, createSpaceInvite, spaceInviteNote } from '@/lib/spaceInvites'

// The space page's Invites (doc/gui/spaces.md, "Invites").

const answer = (status: number, body: unknown = { error: 'reason' }) =>
  new ResponseError(new Response(JSON.stringify(body), { status }))

describe('spaceInviteNote', () => {
  it('says how long, once, and who can use the link', () => {
    expect(spaceInviteNote('Our boat')).toBe('Valid for 7 days, once. Anyone with this link can join Our boat, with their account or a new one.')
  })
})

describe('createSpaceInvite', () => {
  const api = (outcome?: unknown) => {
    const calls: string[] = []
    return {
      calls,
      async createSpaceInvite(req: { slug: string }) {
        calls.push(req.slug)
        if (outcome) throw outcome
        return { id: 7, token: 'tok123', expiresAt: new Date() }
      },
    }
  }

  it('asks for an invite into the space and gives its link, from this address', async () => {
    const fake = api()
    expect(await createSpaceInvite('our-boat', 'https://maint.example', fake)).toEqual({ link: 'https://maint.example/invite#tok123' })
    expect(fake.calls).toEqual(['our-boat'])
  })

  it('says only an owner can on a 403', async () => {
    expect(await createSpaceInvite('our-boat', 'https://x', api(answer(403)))).toEqual({ message: 'Only an owner can do this.' })
  })

  it('says the space is gone on a 404', async () => {
    expect(await createSpaceInvite('our-boat', 'https://x', api(answer(404)))).toEqual({
      message: 'This space does not exist, or you are not a member of it.',
    })
  })

  it('says the server did not answer', async () => {
    expect(await createSpaceInvite('our-boat', 'https://x', api(new TypeError('Failed to fetch')))).toEqual({
      message: '⚠ Could not reach the OpenMaintenance server.',
    })
  })
})

describe('cancelSpaceInvite', () => {
  const api = (outcome?: unknown) => ({
    async deleteInvite() {
      if (outcome) throw outcome
    },
  })

  it('resolves to null once cancelled, and when the invite is already gone', async () => {
    expect(await cancelSpaceInvite(7, api())).toBeNull()
    expect(await cancelSpaceInvite(7, api(answer(404)))).toBeNull()
  })

  it('says only an owner can on a 403', async () => {
    expect(await cancelSpaceInvite(7, api(answer(403)))).toBe('Only an owner can do this.')
  })

  it('gives a reason for any other failure', async () => {
    expect(await cancelSpaceInvite(7, api(answer(500, {})))).toBe('Could not cancel the invite. Try again.')
  })
})
