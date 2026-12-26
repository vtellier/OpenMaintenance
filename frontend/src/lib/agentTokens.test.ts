import { describe, expect, it } from 'vitest'
import type { AccessToken } from '@generated/api/models/AccessToken'
import { ResponseError } from '@generated/api/runtime'
import { loadAgents, revokeToken, tokenRowOf } from '@/lib/agentTokens'
import type { AgentsApis } from '@/lib/agentTokens'

const answer = (status: number, body: unknown = { error: 'reason' }, headers: Record<string, string> = {}) =>
  new ResponseError(new Response(JSON.stringify(body), { status, headers }))

const now = new Date(2026, 11, 27)

const token: AccessToken = {
  id: 3, name: 'Claude', level: 'change', spaces: [{ slug: 'boat', name: 'Our boat' }, { slug: 'house', name: 'House' }],
  createdAt: new Date(2026, 11, 1), expiresAt: new Date(2027, 2, 24, 12), ended: false, lastUsedOn: '2026-12-26',
}

describe('tokenRowOf', () => {
  it('says the access, the spaces, the end and the last use', () => {
    expect(tokenRowOf(token, now)).toEqual({
      id: 3, name: 'Claude', ended: false, access: 'Read and change', spaces: 'Our boat, House',
      end: 'Ends 24 Mar', lastUse: 'Last used 26 Dec',
    })
  })

  it('names each level', () => {
    expect(tokenRowOf({ ...token, level: 'read' }, now).access).toBe('Read')
    expect(tokenRowOf({ ...token, level: 'delete' }, now).access).toBe('Read, change and delete')
  })

  it('marks an ended token', () => {
    const row = tokenRowOf({ ...token, expiresAt: new Date(2025, 3, 1, 12), ended: true }, now)
    expect(row.ended).toBe(true)
    expect(row.end).toBe('Ended 1 Apr 2025')
  })

  it('says when there is no end, no use and no space left', () => {
    const row = tokenRowOf({ ...token, expiresAt: null, lastUsedOn: null, spaces: [] }, now)
    expect(row.end).toBe('No end date')
    expect(row.lastUse).toBe('Never used')
    expect(row.spaces).toBe('No space left')
  })
})

const apis = (over: Partial<Record<'session' | 'tokens' | 'spaces', () => unknown>> = {}) => ({
  accounts: {
    getSession: async () => (over.session?.() ?? { open: false, account: { username: 'alice', admin: false, secondFactor: false, recoveryCodesLeft: null, mcpEnabled: true } }),
    listAccessTokens: async () => (over.tokens?.() ?? [token]),
  },
  spaces: { listSpaces: async () => (over.spaces?.() ?? [{ slug: 'boat', name: 'Our boat', role: 'owner' }]) },
}) as unknown as AgentsApis

describe('loadAgents', () => {
  it('gives the tokens, the spaces and whether MCP is on', async () => {
    const loaded = await loadAgents(apis())
    expect(loaded.kind).toBe('ready')
    if (loaded.kind !== 'ready') return
    expect(loaded.username).toBe('alice')
    expect(loaded.mcpEnabled).toBe(true)
    expect(loaded.tokens.map(t => t.name)).toEqual(['Claude'])
    expect(loaded.spaces).toEqual([{ slug: 'boat', name: 'Our boat' }])
  })

  it('says an open instance has no page, without asking for tokens', async () => {
    const loaded = await loadAgents(apis({ session: () => ({ open: true }), tokens: () => { throw answer(401) } }))
    expect(loaded).toEqual({ kind: 'open' })
  })

  it('says a load failed', async () => {
    expect(await loadAgents(apis({ tokens: () => { throw answer(500) } }))).toEqual({ kind: 'failed' })
  })
})

describe('revokeToken', () => {
  const revoker = (fail?: unknown) => ({ deleteAccessToken: async () => { if (fail) throw fail } })

  it('resolves to null once revoked, or already gone', async () => {
    expect(await revokeToken(1, revoker())).toBeNull()
    expect(await revokeToken(1, revoker(answer(404)))).toBeNull()
  })

  it("resolves to the server's reason otherwise", async () => {
    expect(await revokeToken(1, revoker(answer(500, { error: 'no luck' })))).toBe('no luck')
  })
})
