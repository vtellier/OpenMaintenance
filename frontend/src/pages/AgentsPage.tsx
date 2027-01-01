import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { i18n } from '@lingui/core'
import { AccountsApi, SpacesApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { FormDialog } from '@/components/FormDialog'
import { LoadFailed } from '@/components/LoadFailed'
import { PasswordField } from '@/components/PasswordField'
import {
  canCreateToken, createToken, emptyAgentForm, levelLabels, lifetimeLabels, loadAgents, revokeToken, serverAddressOf, tokenEndLine, toggleSpace,
  unreachableOnline,
} from '@/lib/agentTokens'
import type { AgentForm, AgentsLoad, Lifetime, SpaceChoice, TokenRow } from '@/lib/agentTokens'
import { Trans } from '@lingui/react/macro'

const accountsApi = new AccountsApi(apiConfig)
const spacesApi = new SpacesApi(apiConfig)

type Loaded = Extract<AgentsLoad, { kind: 'ready' }>

/** A token just made: it is held here only, so leaving the page loses it. */
interface Created {
  id: number
  token: string
}

/** The account's access tokens for AI agents (doc/gui/settings.md, "AI agents page"). */
export function AgentsPage() {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [revoking, setRevoking] = useState<TokenRow | null>(null)
  const [revokeError, setRevokeError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [created, setCreated] = useState<Created | null>(null)
  // Where the focus goes when the Revoke button that had it leaves with its row.
  const headingRef = useRef<HTMLHeadingElement>(null)

  // A browser can keep a page it left and show it again on Back: the token
  // must not be in it.
  useEffect(() => {
    const forget = () => flushSync(() => setCreated(null))
    window.addEventListener('pagehide', forget)
    return () => window.removeEventListener('pagehide', forget)
  }, [])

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
      setCreated(c => c?.id === id ? null : c)
    } else {
      setRevokeError(failure)
    }
    setBusy(false)
  }

  function onCreated(token: string, row: TokenRow) {
    setConnecting(false)
    setCreated({ id: row.id, token })
    setLoaded(l => l && { ...l, tokens: [...l.tokens, row] })
  }

  let content: ReactNode
  if (loaded) {
    content = (
      <>
        {loaded.mcpEnabled ? (
          <p className="agents__connect">
            <button type="button" className="button button--main" onClick={() => setConnecting(true)}>{i18n._('Connect an agent')}</button>
          </p>
        ) : (
          <div className="flash flash--warning agents__warning"><Trans>The person who runs this OpenMaintenance turned the connection of AI agents off.</Trans></div>
        )}
        {created && <CreatedToken key={created.id} token={created.token} />}
        <TokenList tokens={loaded.tokens} onRevoke={askRevoke} />
      </>
    )
  } else if (loadFailed) {
    content = <LoadFailed message={i18n._('Could not load your tokens.')} onRetry={() => { setLoadFailed(false); reload() }} />
  } else {
    content = <p className="page__empty"><Trans>Loading...</Trans></p>
  }

  return (
    <section className="page">
      <a href="/settings" className="back-link"><Trans>&larr; Back</Trans></a>
      <h1 ref={headingRef} tabIndex={-1}><Trans>AI agents</Trans></h1>
      <p className="page__hint"><Trans>An AI agent such as Claude or Mistral can read and change your data, within what you choose here. It uses a token, never your password.</Trans></p>
      {unreachableOnline(window.location) && (
        <div className="flash flash--warning agents__warning">
          <Trans>Claude's and Mistral's online apps cannot reach this address: they need a public HTTPS address. An agent that runs on your computer may still reach it.</Trans>
        </div>
      )}
      {content}
      {connecting && loaded && (
        <ConnectDialog username={loaded.username} spaces={loaded.spaces} onCreated={onCreated} onClose={() => setConnecting(false)} />
      )}
      {revoking && (
        <ConfirmDialog
          title={i18n._('Revoke {name}?', { name: revoking.name })}
          text={i18n._('The agent that uses this token loses its access at once. This cannot be undone.')}
          confirmLabel={i18n._('Revoke')}
          error={revokeError}
          busy={busy}
          replacementRef={headingRef}
          onKeep={() => setRevoking(null)}
          onDelete={onRevoke}
        />
      )}
    </section>
  )
}

interface ConnectDialogProps {
  username: string
  spaces: SpaceChoice[]
  onCreated: (token: string, row: TokenRow) => void
  onClose: () => void
}

/** Connect an agent (doc/gui/settings.md, "Connect an agent"). */
function ConnectDialog({ username, spaces, onCreated, onClose }: ConnectDialogProps) {
  const [form, setForm] = useState<AgentForm>(emptyAgentForm)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const nameId = useId()
  const lifetimeId = useId()
  const set = (fields: Partial<AgentForm>) => setForm(f => ({ ...f, ...fields }))
  // The dialog's body scrolls, and the reason is at its end.
  const showError = useCallback((el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest' }), [])

  async function onSave() {
    if (saving || !canCreateToken(form)) return
    setSaving(true)
    setError(null)
    const result = await createToken(form, accountsApi)
    if (result.kind === 'created') {
      onCreated(result.token, result.row)
      return
    }
    setError(result.message)
    if (result.clearPassword) set({ password: '' })
    setSaving(false)
  }

  return (
    <FormDialog
      title={i18n._('Connect an agent')}
      initialValues={emptyAgentForm}
      values={form}
      saveLabel={i18n._('Create token')}
      saveDisabled={!canCreateToken(form)}
      saving={saving}
      onSave={onSave}
      onClose={onClose}
    >
      <div className="form-field">
        <label className="form-field__label" htmlFor={nameId}><Trans>Name</Trans></label>
        <input id={nameId} value={form.name} maxLength={100} autoComplete="off" autoFocus onChange={e => set({ name: e.target.value })} />
        <p className="form-field__hint"><Trans>To tell your agents apart, such as Claude or Mistral.</Trans></p>
      </div>
      <fieldset className="form-field form-field--choices agents__choices">
        <legend className="form-field__label"><Trans>Access</Trans></legend>
        {Object.entries(levelLabels()).map(([level, label]) => (
          <label key={level} className="form-field__checkbox-label">
            <input type="radio" name="level" checked={form.level === level} onChange={() => set({ level: level as AgentForm['level'] })} /> {label}
          </label>
        ))}
      </fieldset>
      <fieldset className="form-field form-field--choices agents__choices">
        <legend className="form-field__label"><Trans>Spaces</Trans></legend>
        {spaces.map(s => (
          <label key={s.slug} className="form-field__checkbox-label">
            <input type="checkbox" checked={form.spaces.includes(s.slug)} onChange={() => setForm(f => ({ ...f, spaces: toggleSpace(f.spaces, s.slug) }))} /> {s.name}
          </label>
        ))}
        {spaces.length === 0 && <p className="form-field__hint"><Trans>An agent needs a space: you are not in any yet.</Trans></p>}
      </fieldset>
      <div className="form-field">
        <label className="form-field__label" htmlFor={lifetimeId}><Trans>Ends after</Trans></label>
        <select id={lifetimeId} value={form.lifetime} onChange={e => set({ lifetime: e.target.value as Lifetime })}>
          {lifetimeLabels().map(l => <option key={l.value} value={l.value}>{l.label}</option>)}
        </select>
      </div>
      {/* For the password manager: the field below is this account's, and the name above is not its username. */}
      <input type="text" className="visually-hidden" value={username} autoComplete="username" readOnly tabIndex={-1} aria-hidden="true" />
      <PasswordField label={i18n._('Current password')} value={form.password} onChange={password => set({ password })} autoComplete="current-password" />
      {error && <div ref={showError} className="flash flash--error" role="alert">{error}</div>}
    </FormDialog>
  )
}

/** A value to paste in the agent's settings, with its Copy button. `status` says what the last Copy of this one did. */
function CopyField({ label, copyLabel, value, status, onCopy }: { label: string, copyLabel: string, value: string, status: string, onCopy: () => void }) {
  const id = useId()
  return (
    <div className="form-field">
      <label className="form-field__label" htmlFor={id}>{label}</label>
      <div className="link-field">
        <input id={id} value={value} readOnly onFocus={e => e.currentTarget.select()} />
        <button type="button" className="button button--secondary" aria-label={copyLabel} onClick={onCopy}><Trans>Copy</Trans></button>
      </div>
      <p className="link-field__status" role="status">{status}</p>
    </div>
  )
}

/** What shows once, after a token is made: the address, the token and the steps. */
function CreatedToken({ token }: { token: string }) {
  // The clipboard holds one of the two: only the last Copy says anything.
  const [copy, setCopy] = useState<{ label: string, status: string }>({ label: '', status: '' })
  const onceId = useId()

  // The token shows only once: the focus goes to it, so that it is read out.
  // After the dialog's close, which gives the focus back to its button.
  const sectionRef = useRef<HTMLElement>(null)
  useEffect(() => sectionRef.current?.focus(), [])

  async function onCopy(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value)
      setCopy({ label, status: i18n._('Copied.') })
    } catch {
      // No clipboard on a page that is not a secure context, or it was refused.
      setCopy({ label, status: i18n._('Could not copy. Select it and copy it.') })
    }
  }

  const field = (label: string, copyLabel: string, value: string) => (
    <CopyField label={label} copyLabel={copyLabel} value={value} status={copy.label === label ? copy.status : ''} onCopy={() => onCopy(label, value)} />
  )

  return (
    <section className="agents__created" ref={sectionRef} tabIndex={-1} aria-label={i18n._('Your new token')} aria-describedby={onceId}>
      <p id={onceId} className="agents__once"><Trans>The token is shown only once. Copy it now: leaving this page, or connecting another agent, loses it.</Trans></p>
      {field(i18n._('Server address'), i18n._('Copy server address'), serverAddressOf(window.location.origin))}
      {field(i18n._('Token'), i18n._('Copy token'), token)}
      <AgentSteps />
    </section>
  )
}

/** The steps checked against each provider's documentation; doc/gui/settings.md cites the pages. */
function AgentSteps() {
  return (
    <>
      <h2 className="agents__provider">Claude</h2>
      <ol className="agents__steps">
        <li><Trans>In Claude, open <a href="https://claude.ai/customize/connectors" target="_blank" rel="noreferrer">Connectors</a>, select <strong>Add</strong>, then <strong>Add custom connector</strong>.</Trans></li>
        <li><Trans>Paste the server address, then select <strong>Continue</strong>.</Trans></li>
        <li><Trans>For the sign-in, choose <strong>API key</strong>, paste the token and send it as <strong>Authorization: Bearer</strong>. With no <strong>API key</strong> choice, choose <strong>No sign-in</strong> and add, under <strong>Request headers</strong>, <code>authorization</code> with the value <code>Bearer</code>, a space, then the token.</Trans></li>
        <li><Trans>Select <strong>Add</strong>, then <strong>Connect</strong> if it shows.</Trans></li>
      </ol>
      <p className="form-field__hint"><Trans>Claude needs the address to be public, on port 443.</Trans></p>
      <p className="form-field__hint"><Trans>On a Team or Enterprise plan, an Owner adds the connector in <a href="https://claude.ai/admin-settings/connectors" target="_blank" rel="noreferrer">Organization settings &gt; Connectors</a>, for the whole organization, and everyone there then acts with your token.</Trans></p>
      <h2 className="agents__provider">Mistral</h2>
      <ol className="agents__steps">
        <li><Trans>In Mistral, open <strong>Connectors</strong>, select <strong>+ Add Connector</strong>, then the <strong>Custom MCP Connector</strong> tab.</Trans></li>
        <li><Trans>Enter a name without spaces, such as <code>OpenMaintenance</code>, and paste the server address as the <strong>Server URL</strong>.</Trans></li>
        <li><Trans>Select <strong>Connect</strong>. When Mistral asks how to sign in, choose <strong>HTTP Bearer Token</strong> and paste the token.</Trans></li>
      </ol>
      <p className="form-field__hint"><Trans>Only an administrator can add a connector. On the Free, Pro and Max plans, that is the account's owner.</Trans></p>
    </>
  )
}

function TokenList({ tokens, onRevoke }: { tokens: TokenRow[], onRevoke: (token: TokenRow) => void }) {
  if (tokens.length === 0) return <p className="page__empty"><Trans>No token yet.</Trans></p>
  return (
    <ul className="token-list" aria-label={i18n._('Tokens')}>
      {tokens.map(t => (
        <li key={t.id} className="token-row">
          <div className="token-row__text">
            <span className="token-row__name">
              {t.name}
              {t.ended && <> <span className="token-row__ended"><Trans>Ended</Trans></span></>}
            </span>
            <span>{t.access}</span>
            <span>{t.spaces}</span>
            <span>{tokenEndLine(t)}</span>
          </div>
          <button type="button" className="button button--secondary" onClick={() => onRevoke(t)}>{i18n._('Revoke')}</button>
        </li>
      ))}
    </ul>
  )
}
