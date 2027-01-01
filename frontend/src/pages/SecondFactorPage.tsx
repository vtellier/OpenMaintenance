import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { AccountsApi } from '@generated/api'
import type { SecondFactorSetupResponse } from '@generated/api'
import { apiConfig } from '@/api/config'
import { PasswordField } from '@/components/PasswordField'
import { downloadTextFile } from '@/download'
import { accountViewOf } from '@/lib/passwordForm'
import type { AccountView } from '@/lib/passwordForm'
import {
  confirmSetup, copyRecoveryCodes, disableSecondFactor, isAppCode, keyInGroupsOf4, makeRecoveryCodes, otherDevicesOutMessage,
  recoveryCodesFile, recoveryCodesFilename, secondFactorOffSearch, startSetup, turnedOnMessage,
} from '@/lib/secondFactor'
import { Trans } from '@lingui/react/macro'

const accountsApi = new AccountsApi(apiConfig)

type TurnOnStep = 'password' | 'scan' | 'codes'
type NewCodesStep = 'idle' | 'password' | 'codes'

/** The account's own second factor: turn it on, see the codes left, make new ones (doc/gui/settings.md, "Second factor page"). */
export function SecondFactorPage() {
  // The session's account: null until it has loaded.
  const [view, setView] = useState<AccountView | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [turnOnStep, setTurnOnStep] = useState<TurnOnStep>('password')
  const [newCodesStep, setNewCodesStep] = useState<NewCodesStep>('idle')
  // Turning it off asks for the password and a code, in the danger style.
  const [turningOff, setTurningOff] = useState(false)
  const [setup, setSetup] = useState<SecondFactorSetupResponse | null>(null)
  const [codes, setCodes] = useState<string[] | null>(null)
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  // Shown only when signed in, like Change password: on an open instance
  // the page goes back to Settings.
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      try {
        const loaded = accountViewOf(await accountsApi.getSession({ signal }))
        if (signal.aborted) return
        if (loaded === null || loaded.kind === 'open') window.location.replace('/settings')
        else setView(loaded)
      } catch {
        if (signal.aborted) return
        setLoadError('Could not load your account. Try again.')
      }
    }
    load()
    return () => controller.abort()
  }, [])

  const instanceName = () => window.location.host || 'OpenMaintenance'
  const signedIn = view?.kind === 'signed-in' ? view : null

  async function onStart(e: FormEvent) {
    e.preventDefault()
    if (busy || !password) return
    setBusy(true)
    setError(null)
    const result = await startSetup(password, accountsApi)
    if (result.kind === 'failed') {
      setError(result.message)
      if (result.clearPassword) setPassword('')
      setBusy(false)
      return
    }
    setSetup(result.setup)
    setCode('')
    setTurnOnStep('scan')
    setBusy(false)
  }

  async function onConfirm(e: FormEvent) {
    e.preventDefault()
    if (busy || !isAppCode(code)) return
    setBusy(true)
    setError(null)
    const result = await confirmSetup(code, accountsApi)
    if (result.kind === 'on') {
      setCodes(result.codes)
      setPassword('')
      setCode('')
      setTurnOnStep('codes')
      setBusy(false)
      return
    }
    setError(result.message)
    if (result.clearCode) setCode('')
    if (result.restart) {
      setPassword('')
      setTurnOnStep('password')
    }
    setBusy(false)
  }

  async function onNewCodes(e: FormEvent) {
    e.preventDefault()
    if (busy || !password) return
    setBusy(true)
    setError(null)
    const result = await makeRecoveryCodes(password, accountsApi)
    if (result.kind === 'codes') {
      setCodes(result.codes)
      setPassword('')
      setNewCodesStep('codes')
      setBusy(false)
      return
    }
    setError(result.message)
    if (result.clearPassword) setPassword('')
    setBusy(false)
  }

  async function onTurnOff(e: FormEvent) {
    e.preventDefault()
    if (busy || !password || code === '') return
    setBusy(true)
    setError(null)
    const result = await disableSecondFactor(password, code, accountsApi)
    if (result.kind === 'off') {
      window.location.href = '/settings' + secondFactorOffSearch
      return
    }
    setError(result.message)
    if (result.clearCode) setCode('')
    if (result.clearPassword) setPassword('')
    setBusy(false)
  }

  async function onCopy() {
    if (!codes || !signedIn) return
    const message = await copyRecoveryCodes(codes, instanceName(), signedIn.username, {
      writeText: navigator.clipboard?.writeText.bind(navigator.clipboard),
      download: (filename, text) => downloadTextFile(filename, text, 'text/plain;charset=utf-8'),
    })
    setError(null)
    setNotice(message)
  }

  function onDownload() {
    if (!codes || !signedIn) return
    downloadTextFile(recoveryCodesFilename, recoveryCodesFile(codes, instanceName(), signedIn.username), 'text/plain;charset=utf-8')
  }

  function onDone() {
    window.location.href = '/settings'
  }

  let content
  if (signedIn) {
    content = signedIn.secondFactor ? (
      <SecondFactorOn
        view={signedIn}
        newCodesStep={newCodesStep}
        turningOff={turningOff}
        password={password}
        code={code}
        codes={codes}
        busy={busy}
        error={error}
        onPasswordChange={setPassword}
        onCodeChange={setCode}
        onNewCodes={onNewCodes}
        onNewCodesStart={() => { setNewCodesStep('password'); setPassword(''); setError(null) }}
        onTurnOffStart={() => { setTurningOff(true); setPassword(''); setCode(''); setError(null) }}
        onTurnOff={onTurnOff}
        onDone={onDone}
        onCopy={onCopy}
        onDownload={onDownload}
      />
    ) : (
      <TurnOnFlow
        step={turnOnStep}
        setup={setup}
        password={password}
        code={code}
        codes={codes}
        busy={busy}
        error={error}
        onPasswordChange={setPassword}
        onCodeChange={setCode}
        onStart={onStart}
        onConfirm={onConfirm}
        onCopy={onCopy}
        onDownload={onDownload}
        onDone={onDone}
      />
    )
  } else if (loadError) {
    content = <div className="flash flash--error" role="alert">{loadError}</div>
  } else {
    content = <p className="page__empty">Loading...</p>
  }

  return (
    <section className="page">
      <a href="/settings" className="back-link">&larr; Back</a>
      <h1><Trans>Second factor</Trans></h1>
      {notice && <div className="flash flash--success" role="status">{notice}</div>}
      {content}
    </section>
  )
}

/** The three steps of turning it on, on the same page (doc/gui/settings.md). */
function TurnOnFlow(props: {
  step: TurnOnStep
  setup: SecondFactorSetupResponse | null
  password: string
  code: string
  codes: string[] | null
  busy: boolean
  error: string | null
  onPasswordChange: (value: string) => void
  onCodeChange: (value: string) => void
  onStart: (e: FormEvent) => void
  onConfirm: (e: FormEvent) => void
  onCopy: () => void
  onDownload: () => void
  onDone: () => void
}) {
  const { step, setup, password, code, codes, busy, error } = props
  if (step === 'password') {
    return (
      <form className="form-page" onSubmit={props.onStart}>
        <p className="page__hint">
          After your password, sign-in will also ask for a 6-digit code from an authenticator app on
          your phone (Aegis, 2FAS, Google Authenticator, 1Password, Bitwarden…). Someone who learns
          your password still cannot sign in.
        </p>
        <PasswordField label="Current password" value={password} onChange={props.onPasswordChange} autoComplete="current-password" autoFocus />
        {error && <div className="flash flash--error" role="alert">{error}</div>}
        <div className="form__actions">
          <button type="submit" className="button button--main" disabled={busy || !password}>{busy ? 'Checking…' : 'Continue'}</button>
        </div>
      </form>
    )
  }
  if (step === 'scan') {
    return (
      <form className="form-page" onSubmit={props.onConfirm}>
        {setup && (
          <>
            <p className="page__hint">1. Scan this QR code with your authenticator app.</p>
            <div className="qr-code">
              <img src={'data:image/png;base64,' + setup.qrPng} alt="QR code of the setup key" width="200" height="200" />
            </div>
            <p className="page__hint">
              On a phone? <a href={setup.uri}>Open in your authenticator app</a>.
            </p>
            <p className="recovery-key">
              Can't scan it? Enter this key:{' '}
              <code className="recovery-key__value">{setup ? keyInGroupsOf4(setup.key) : ''}</code>{' '}
              <button type="button" className="button button--secondary" onClick={() => navigator.clipboard?.writeText(setup.key)}>Copy</button>
            </p>
          </>
        )}
        <p className="page__hint">2. Enter the code the app shows.</p>
        <div className="settings-field">
          <label className="settings-field__label" htmlFor="app-code">Code</label>
          <input
            id="app-code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={e => props.onCodeChange(e.target.value)}
            autoFocus
          />
        </div>
        {error && <div className="flash flash--error" role="alert">{error}</div>}
        <div className="form__actions">
          <button type="submit" className="button button--main" disabled={busy || !isAppCode(code)}>{busy ? 'Checking…' : 'Turn on'}</button>
        </div>
      </form>
    )
  }
  return (
    <div className="form-page">
      <p className="page__hint"><strong>{turnedOnMessage()}</strong> {otherDevicesOutMessage()}</p>
      {error && <div className="flash flash--error" role="alert">{error}</div>}
      <RecoveryCodesGrid codes={codes} onCopy={props.onCopy} onDownload={props.onDownload} />
      <div className="form__actions">
        <button type="button" className="button button--main" onClick={props.onDone}>I have saved them</button>
      </div>
    </div>
  )
}

/** The page while the second factor is on: the codes left, new ones, and Turn off (doc/gui/settings.md). */
function SecondFactorOn(props: {
  view: Extract<AccountView, { kind: 'signed-in' }>
  newCodesStep: NewCodesStep
  turningOff: boolean
  password: string
  code: string
  codes: string[] | null
  busy: boolean
  error: string | null
  onPasswordChange: (value: string) => void
  onCodeChange: (value: string) => void
  onNewCodes: (e: FormEvent) => void
  onNewCodesStart: () => void
  onTurnOffStart: () => void
  onTurnOff: (e: FormEvent) => void
  onDone: () => void
  onCopy: () => void
  onDownload: () => void
}) {
  const { view, newCodesStep, turningOff, password, code, codes, busy, error } = props
  if (newCodesStep === 'codes') {
    return (
      <div className="form-page">
        <p className="page__hint">Your old recovery codes no longer work.</p>
        {error && <div className="flash flash--error" role="alert">{error}</div>}
        <RecoveryCodesGrid codes={codes} onCopy={props.onCopy} onDownload={props.onDownload} />
        <div className="form__actions">
          <button type="button" className="button button--main" onClick={props.onDone}>I have saved them</button>
        </div>
      </div>
    )
  }
  if (newCodesStep === 'password') {
    return (
      <form className="form-page" onSubmit={props.onNewCodes}>
        <p className="page__hint">New codes replace every one you had before. Make sure you still hold the ones you want.</p>
        <PasswordField label="Current password" value={password} onChange={props.onPasswordChange} autoComplete="current-password" autoFocus />
        {error && <div className="flash flash--error" role="alert">{error}</div>}
        <div className="form__actions">
          <button type="submit" className="button button--main" disabled={busy || !password}>{busy ? 'Checking…' : 'Make new codes'}</button>
        </div>
      </form>
    )
  }
  if (turningOff) {
    return (
      <form className="form-page" onSubmit={props.onTurnOff}>
        <p className="page__hint">Turning it off, your password alone signs you in again.</p>
        <PasswordField label="Current password" value={password} onChange={props.onPasswordChange} autoComplete="current-password" autoFocus />
        <div className="settings-field">
          <label className="settings-field__label" htmlFor="turn-off-code">Code from your app, or a recovery code</label>
          <input
            id="turn-off-code"
            type="text"
            autoComplete="one-time-code"
            value={code}
            onChange={e => props.onCodeChange(e.target.value)}
          />
        </div>
        {error && <div className="flash flash--error" role="alert">{error}</div>}
        <div className="form__actions">
          <button type="submit" className="button button--danger" disabled={busy || !password || code === ''}>{busy ? 'Checking…' : 'Turn off'}</button>
        </div>
      </form>
    )
  }
  const left = view.recoveryCodesLeft
  return (
    <div className="form-page">
      <p className="page__hint">
        {left === null || left === 0
          ? 'No recovery codes left.'
          : left + (left === 1 ? ' recovery code left.' : ' recovery codes left.')}
        {(left === null || left <= 3) && ' Make new ones before you run out.'}
      </p>
      {error && <div className="flash flash--error" role="alert">{error}</div>}
      <div className="form__actions">
        <button type="button" className="button button--secondary" onClick={props.onNewCodesStart}>New recovery codes</button>
        <button type="button" className="button button--danger" onClick={props.onTurnOffStart}>Turn off</button>
      </div>
    </div>
  )
}

/** The ten codes, shown once, in two columns with Copy and Download. */
function RecoveryCodesGrid(props: { codes: string[] | null, onCopy: () => void, onDownload: () => void }) {
  const { codes, onCopy, onDownload } = props
  if (!codes) return null
  return (
    <>
      <p className="page__hint">Save these recovery codes. Each one signs you in once if you lose your phone. They are shown only now.</p>
      <ul className="recovery-codes">
        {codes.map(c => <li key={c} className="recovery-codes__code">{c}</li>)}
      </ul>
      <div className="account-actions">
        <button type="button" className="button button--secondary" onClick={onCopy}>Copy</button>
        <button type="button" className="button button--secondary" onClick={onDownload}>Download</button>
      </div>
    </>
  )
}
