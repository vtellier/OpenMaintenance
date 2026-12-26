import type { AccessToken } from '@generated/api/models/AccessToken'
import type { AccessTokenLevel } from '@generated/api/models/AccessTokenLevel'
import type { SessionInfo } from '@generated/api/models/SessionInfo'
import type { Space } from '@generated/api/models/Space'
import { failureOf } from '@/lib/accountFailure'
import { formatCalendarDate } from '@/lib/calendar-date'
import { formatTimestampDate } from '@/lib/timestamp'

// Settings → AI agents (doc/gui/settings.md, "AI agents page"; the rules of
// access tokens are in doc/mcp.md). On screen an access token is a "token".
// The page only renders.

/** What each level is called, from the narrowest. */
export const levelLabels: Record<AccessTokenLevel, string> = {
  read: 'Read',
  change: 'Read and change',
  delete: 'Read, change and delete',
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
  let end = 'No end date'
  if (token.expiresAt !== null) end = (token.ended ? 'Ended ' : 'Ends ') + formatTimestampDate(token.expiresAt, now)
  return {
    id: token.id,
    name: token.name,
    ended: token.ended,
    access: levelLabels[token.level],
    spaces: token.spaces.length === 0 ? 'No space left' : token.spaces.map(s => s.name).join(', '),
    end,
    lastUse: token.lastUsedOn === null ? 'Never used' : 'Last used ' + formatCalendarDate(token.lastUsedOn, now),
  }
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
      spaces: mine.map(s => ({ slug: s.slug, name: s.name })),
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
    const failure = await failureOf(err, { fallback: 'Could not revoke the token. Try again.' })
    return failure.status === 404 ? null : failure.message
  }
}
