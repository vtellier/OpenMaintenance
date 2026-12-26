import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { AccountsApi, SpacesApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { LoadFailed } from '@/components/LoadFailed'
import { loadAgents, revokeToken } from '@/lib/agentTokens'
import type { AgentsLoad, TokenRow } from '@/lib/agentTokens'

const accountsApi = new AccountsApi(apiConfig)
const spacesApi = new SpacesApi(apiConfig)

type Loaded = Extract<AgentsLoad, { kind: 'ready' }>

/** The account's access tokens for AI agents (doc/gui/settings.md, "AI agents page"). */
export function AgentsPage() {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [revoking, setRevoking] = useState<TokenRow | null>(null)
  const [revokeError, setRevokeError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const reload = useCallback(async (signal?: AbortSignal) => {
    const result = await loadAgents({ accounts: accountsApi, spaces: spacesApi }, signal)
    if (signal?.aborted) return
    if (result.kind === 'open') {
      window.location.replace('/settings')
      return
    }
    setLoadFailed(result.kind === 'failed')
    if (result.kind === 'ready') setLoaded(result)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    reload(controller.signal)
    return () => controller.abort()
  }, [reload])

  function askRevoke(token: TokenRow) {
    setRevokeError(null)
    setRevoking(token)
  }

  async function onRevoke() {
    if (busy || !revoking) return
    const { id } = revoking
    setBusy(true)
    setRevokeError(null)
    const failure = await revokeToken(id, accountsApi)
    if (failure === null) {
      setLoaded(l => l && { ...l, tokens: l.tokens.filter(t => t.id !== id) })
      setRevoking(null)
    } else {
      setRevokeError(failure)
    }
    setBusy(false)
  }

  let content: ReactNode
  if (loaded) {
    content = <TokenList tokens={loaded.tokens} onRevoke={askRevoke} />
  } else if (loadFailed) {
    content = <LoadFailed message="Could not load your tokens." onRetry={() => { setLoadFailed(false); reload() }} />
  } else {
    content = <p className="page__empty">Loading...</p>
  }

  return (
    <section className="page">
      <a href="/settings" className="back-link">&larr; Back</a>
      <h1>AI agents</h1>
      <p className="page__hint">An AI agent such as Claude or Mistral can read and change your data, within what you choose here. It uses a token, never your password.</p>
      {content}
      {revoking && (
        <ConfirmDialog
          title={`Revoke ${revoking.name}?`}
          text="The agent that uses this token loses its access at once. This cannot be undone."
          confirmLabel="Revoke"
          error={revokeError}
          busy={busy}
          onKeep={() => setRevoking(null)}
          onDelete={onRevoke}
        />
      )}
    </section>
  )
}

function TokenList({ tokens, onRevoke }: { tokens: TokenRow[], onRevoke: (token: TokenRow) => void }) {
  if (tokens.length === 0) return <p className="page__empty">No token yet.</p>
  return (
    <ul className="token-list" aria-label="Tokens">
      {tokens.map(t => (
        <li key={t.id} className="token-row">
          <div className="token-row__text">
            <span className="token-row__name">
              {t.name}
              {t.ended && <> <span className="token-row__ended">Ended</span></>}
            </span>
            <span>{t.access}</span>
            <span>{t.spaces}</span>
            <span>{t.end} · {t.lastUse}</span>
          </div>
          <button type="button" className="button button--secondary" onClick={() => onRevoke(t)}>Revoke</button>
        </li>
      ))}
    </ul>
  )
}
