import { i18n } from '@lingui/core'
import type { AccessToken } from '@generated/api/models/AccessToken'
import type { AccessTokenLevel } from '@generated/api/models/AccessTokenLevel'
import type { CreateAccessTokenRequest } from '@generated/api/models/CreateAccessTokenRequest'
import type { CreatedAccessToken } from '@generated/api/models/CreatedAccessToken'
import type { SessionInfo } from '@generated/api/models/SessionInfo'
import type { Space } from '@generated/api/models/Space'
import { failureOf } from '@/lib/accountFailure'
import { formatCalendarDate } from '@/lib/locale'
import { spacesByName } from '@/lib/spaces'
import { formatTimestampDate } from '@/lib/timestamp'

// Settings → AI agents (doc/gui/settings.md, "AI agents page"; the rules of
// access tokens are in doc/mcp.md). On screen an access token is a "token".
// The page only renders.

/** What each level is called, from the narrowest. */
export function levelLabels(): Record<AccessTokenLevel, string> {
  return {
    read: i18n._('Read'),
    change: i18n._('Read and change'),
    delete: i18n._('Read, change and delete'),
  }
}

/** One token of the list, as it is shown. */
export interface TokenRow {
  id: number
  name: string
  ended: boolean
  access: string
  spaces: string
  end: string
  lastUse: string
}

export function tokenRowOf(token: AccessToken, now: Date = new Date()): TokenRow {
  let end = i18n._('No end date')
  if (token.expiresAt !== null) {
    const date = formatTimestampDate(token.expiresAt, now)
    end = token.ended ? i18n._('Ended {date}', { date }) : i18n._('Ends {date}', { date })
  }
  return {
    id: token.id,
    name: token.name,
    ended: token.ended,
    access: levelLabels()[token.level],
    spaces: token.spaces.length === 0 ? i18n._('No space left') : spacesByName(token.spaces).map(s => s.name).join(', '),
    end,
    lastUse: token.lastUsedOn === null
      ? i18n._('Never used')
      : i18n._('Last used {date}', { date: formatCalendarDate(token.lastUsedOn, now) }),
  }
}

export function tokenEndLine(row: TokenRow): string {
  return i18n._('{end} · {lastUse}', { end: row.end, lastUse: row.lastUse })
}

/** A space a token can be given. */
export interface SpaceChoice {
  slug: string
  name: string
}

/** The parts of the generated clients that the page loads through. */
export interface AgentsApis {
  accounts: {
    getSession(init?: { signal?: AbortSignal }): Promise<SessionInfo>
    listAccessTokens(init?: { signal?: AbortSignal }): Promise<AccessToken[]>
  }
  spaces: { listSpaces(init?: { signal?: AbortSignal }): Promise<Space[]> }
}

export type AgentsLoad =
  /** An open instance has no account for an agent to act for: the page is not for it. */
  | { kind: 'open' }
  | { kind: 'ready', username: string, mcpEnabled: boolean, tokens: TokenRow[], spaces: SpaceChoice[] }
  | { kind: 'failed' }

export async function loadAgents({ accounts, spaces }: AgentsApis, signal?: AbortSignal): Promise<AgentsLoad> {
  try {
    const session = await accounts.getSession({ signal })
    if (session.open || !session.account) return { kind: 'open' }
    const [tokens, mine] = await Promise.all([accounts.listAccessTokens({ signal }), spaces.listSpaces({ signal })])
    return {
      kind: 'ready',
      username: session.account.username,
      mcpEnabled: session.account.mcpEnabled,
      tokens: tokens.map(t => tokenRowOf(t)),
      spaces: spacesByName(mine).map(s => ({ slug: s.slug, name: s.name })),
    }
  } catch {
    return { kind: 'failed' }
  }
}

/** The part of the generated AccountsApi that revoking goes through. */
export interface TokenRevoker {
  deleteAccessToken(req: { id: number }): Promise<unknown>
}

/** Revokes a token; one that is already gone (404) counts as revoked. Resolves to null, or to the reason it failed. */
export async function revokeToken(id: number, api: TokenRevoker): Promise<string | null> {
  try {
    await api.deleteAccessToken({ id })
    return null
  } catch (err: unknown) {
    const failure = await failureOf(err, { fallback: i18n._('Could not revoke the token. Try again.') })
    return failure.status === 404 ? null : failure.message
  }
}

// ── Connect an agent ──

export type Lifetime = '30d' | '90d' | '1y' | 'none'

export function lifetimeLabels(): ReadonlyArray<{ value: Lifetime, label: string }> {
  return [
    { value: '30d', label: i18n._('30 days') },
    { value: '90d', label: i18n._('90 days') },
    { value: '1y', label: i18n._('1 year') },
    { value: 'none', label: i18n._('Never') },
  ]
}

export interface AgentForm {
  name: string
  level: AccessTokenLevel
  /** The slugs of the spaces ticked. */
  spaces: string[]
  lifetime: Lifetime
  password: string
}

/** Read and change, and 90 days; no space until the person ticks one. */
export const emptyAgentForm: AgentForm = { name: '', level: 'change', spaces: [], lifetime: '90d', password: '' }

export function canCreateToken(form: AgentForm): boolean {
  return form.name.trim() !== '' && form.spaces.length > 0 && form.password !== ''
}

export function toggleSpace(spaces: string[], slug: string): string[] {
  return spaces.includes(slug) ? spaces.filter(s => s !== slug) : [...spaces, slug]
}

/** The part of the generated AccountsApi that creating goes through. */
export interface TokenCreator {
  createAccessToken(req: { createAccessTokenRequest: CreateAccessTokenRequest }): Promise<CreatedAccessToken>
}

export type CreateTokenResult =
  | { kind: 'created', token: string, row: TokenRow }
  | { kind: 'failed', message: string, clearPassword: boolean }

export async function createToken(form: AgentForm, api: TokenCreator): Promise<CreateTokenResult> {
  const { name, level, spaces, lifetime, password } = form
  try {
    const { token, ...made } = await api.createAccessToken({ createAccessTokenRequest: { name, level, spaces, lifetime, currentPassword: password } })
    return { kind: 'created', token, row: tokenRowOf(made) }
  } catch (err: unknown) {
    // The server's own reason, a refused plain-HTTP request included.
    const { message, code } = await failureOf(err, { fallback: i18n._('Could not create the token. Try again.') })
    return { kind: 'failed', message, clearPassword: code === 'wrong_current_password' }
  }
}

// ── What an agent is given ──

/** The address an agent connects to, built from the one the page is open at. */
export function serverAddressOf(origin: string): string {
  return origin + '/mcp'
}

/**
 * Whether Claude's and Mistral's online apps cannot reach the instance at the
 * address the page is open at: without HTTPS, or a private address. They
 * connect from their providers' servers (doc/gui/settings.md, "AI agents
 * page").
 */
export function unreachableOnline({ protocol, hostname }: { protocol: string, hostname: string }): boolean {
  return protocol !== 'https:' || isPrivateHost(hostname)
}

function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '')
  if (host.startsWith('[')) return isPrivateIPv6(host.slice(1, -1))
  const v4 = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(host)
  if (v4) return isPrivateIPv4(Number(v4[1]), Number(v4[2]))
  // The local names of doc/server.md, "Host names".
  return !host.includes('.') || /\.(localhost|local|lan|internal|home\.arpa)$/.test(host)
}

/** The private ranges of doc/accounts.md, "Plain HTTP", from an address's first two bytes. */
function isPrivateIPv4(a: number, b: number): boolean {
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}

function isPrivateIPv6(ip: string): boolean {
  // An IPv4 address written as IPv6, which the URL turns into two hex groups.
  const mapped = /^::ffff:([0-9a-f]{1,4}):[0-9a-f]{1,4}$/.exec(ip)
  if (mapped) {
    const high = parseInt(mapped[1], 16)
    return isPrivateIPv4(high >> 8, high & 255)
  }
  return ip === '::' || ip === '::1' || /^f[cd][0-9a-f]{2}:/.test(ip) || /^fe[89ab][0-9a-f]:/.test(ip)
}
