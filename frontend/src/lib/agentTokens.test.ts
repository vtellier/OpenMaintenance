import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { i18n } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import { messages as fr } from '@/locales/fr/messages'
import type { AccessToken } from '@generated/api/models/AccessToken'
import { ResponseError } from '@generated/api/runtime'
import { canCreateToken, createToken, emptyAgentForm, lifetimeLabels, loadAgents, revokeToken, serverAddressOf, tokenEndLine, tokenRowOf, toggleSpace, unreachableOnline } from '@/lib/agentTokens'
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
      id: 3, name: 'Claude', ended: false, access: 'Read and change', spaces: 'House, Our boat',
      end: 'Ends Mar 24', lastUse: 'Last used Dec 26',
    })
  })

  it('names each level', () => {
    expect(tokenRowOf({ ...token, level: 'read' }, now).access).toBe('Read')
    expect(tokenRowOf({ ...token, level: 'delete' }, now).access).toBe('Read, change and delete')
  })

  it('marks an ended token', () => {
    const row = tokenRowOf({ ...token, expiresAt: new Date(2025, 3, 1, 12), ended: true }, now)
    expect(row.ended).toBe(true)
    expect(row.end).toBe('Ended Apr 1, 2025')
  })

  it('says when there is no end, no use and no space left', () => {
    const row = tokenRowOf({ ...token, expiresAt: null, lastUsedOn: null, spaces: [] }, now)
    expect(row.end).toBe('No end date')
    expect(row.lastUse).toBe('Never used')
    expect(row.spaces).toBe('No space left')
  })

  it('joins the end and the last use into one line', () => {
    expect(tokenEndLine(tokenRowOf(token, now))).toBe('Ends Mar 24 · Last used Dec 26')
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

const filled = { name: 'Claude', level: 'change' as const, spaces: ['boat'], lifetime: '90d' as const, password: 'secret' }

describe('the Connect an agent form', () => {
  it('opens with read and change, 90 days and no space', () => {
    expect(emptyAgentForm).toEqual({ name: '', level: 'change', spaces: [], lifetime: '90d', password: '' })
  })

  it('waits for a name, a space and the password', () => {
    expect(canCreateToken(filled)).toBe(true)
    expect(canCreateToken({ ...filled, name: '  ' })).toBe(false)
    expect(canCreateToken({ ...filled, spaces: [] })).toBe(false)
    expect(canCreateToken({ ...filled, password: '' })).toBe(false)
  })

  it('ticks and unticks a space', () => {
    expect(toggleSpace(['boat'], 'house')).toEqual(['boat', 'house'])
    expect(toggleSpace(['boat', 'house'], 'boat')).toEqual(['house'])
  })
})

describe('createToken', () => {
  it('sends the form and resolves to the token and its row', async () => {
    let sent: unknown
    const result = await createToken(filled, {
      createAccessToken: async req => {
        sent = req
        return { ...token, token: 'omt_abc' }
      },
    })
    expect(sent).toEqual({ createAccessTokenRequest: { name: 'Claude', level: 'change', spaces: ['boat'], lifetime: '90d', currentPassword: 'secret' } })
    expect(result).toEqual({ kind: 'created', token: 'omt_abc', row: tokenRowOf(token) })
  })

  const refusedWith = (err: unknown) => createToken(filled, { createAccessToken: async () => { throw err } })

  it("shows the server's reason", async () => {
    expect(await refusedWith(answer(409, { error: 'You have 20 access tokens already: revoke one first.' })))
      .toEqual({ kind: 'failed', message: 'You have 20 access tokens already: revoke one first.', clearPassword: false })
    expect(await refusedWith(answer(403, { error: 'Use HTTPS.' }))).toEqual({ kind: 'failed', message: 'Use HTTPS.', clearPassword: false })
  })

  it('clears a wrong current password', async () => {
    expect(await refusedWith(answer(400, { error: 'The current password is wrong.', code: 'wrong_current_password' })))
      .toEqual({ kind: 'failed', message: 'The current password is wrong.', clearPassword: true })
  })

  it('says how long to wait', async () => {
    expect(await refusedWith(answer(429, {}, { 'Retry-After': '90' })))
      .toEqual({ kind: 'failed', message: 'Too many attempts. Try again in 2 minutes.', clearPassword: false })
  })
})

describe('the server address', () => {
  it('is the address the page is open at, then /mcp', () => {
    expect(serverAddressOf('https://maintenance.example.com')).toBe('https://maintenance.example.com/mcp')
  })

  const reach = (address: string) => unreachableOnline(new URL(address))

  it("is out of the online apps' reach without HTTPS", () => {
    expect(reach('http://maintenance.example.com')).toBe(true)
  })

  it('is out of their reach at a private address', () => {
    for (const host of [
      'localhost', 'app.localhost', 'boat', 'boat.local', 'nas.lan', 'a.internal', 'a.home.arpa', '127.0.0.1', '10.1.2.3',
      '172.16.0.1', '172.31.255.1', '192.168.1.20', '169.254.1.1', '100.64.0.7', '100.127.1.1', '0.0.0.0',
      '[::1]', '[fd00::1]', '[fc00::1]', '[fe80::1]', '[::ffff:192.168.1.2]',
    ]) expect([host, reach('https://' + host)]).toEqual([host, true])
  })

  it('is within their reach over HTTPS at a public one', () => {
    for (const host of [
      'maintenance.example.com', 'boat.tailnet.ts.net', 'fd-boats.example.org', '8.8.8.8', '172.32.0.1', '100.128.0.1', '[2001:db8::1]',
    ]) expect([host, reach('https://' + host)]).toEqual([host, false])
  })
})

describe('the agent token messages in French', () => {
  beforeAll(() => {
    i18n.loadAndActivate({ locale: 'fr-FR', messages: fr })
  })

  afterAll(() => {
    i18n.loadAndActivate({ locale: 'en-US', messages: en })
  })

  it('names each level in French', () => {
    expect(tokenRowOf({ ...token, level: 'read' }, now).access).toBe('Lecture')
    expect(tokenRowOf({ ...token, level: 'change' }, now).access).toBe('Lecture et modification')
    expect(tokenRowOf({ ...token, level: 'delete' }, now).access).toBe('Lecture, modification et suppression')
  })

  it('says the missing end, use and space in French', () => {
    const row = tokenRowOf({ ...token, expiresAt: null, lastUsedOn: null, spaces: [] }, now)
    expect(row.end).toBe('Pas de date de fin')
    expect(row.lastUse).toBe('Jamais utilisé')
    expect(row.spaces).toBe('Aucun espace restant')
    expect(tokenEndLine(row)).toBe('Pas de date de fin · Jamais utilisé')
  })

  it('names the lifetimes in French', () => {
    expect(lifetimeLabels().map(l => l.label)).toEqual(['30 jours', '90 jours', '1 an', 'Jamais'])
  })
})
