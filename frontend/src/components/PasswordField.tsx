import { useId, useState } from 'react'
import { i18n } from '@lingui/core'
import { Trans } from '@lingui/react/macro'

interface PasswordFieldProps {
  label: string
  value: string
  onChange: (value: string) => void
  autoComplete: 'current-password' | 'new-password'
  /** A button that shows or hides what is typed. */
  reveal?: boolean
  hint?: string
  autoFocus?: boolean
}

/** A labelled password field, optionally with a button that shows or hides it. */
export function PasswordField({ label, value, onChange, autoComplete, reveal = false, hint, autoFocus }: PasswordFieldProps) {
  const id = useId()
  const [shown, setShown] = useState(false)
  return (
    <div className="form-field">
      <label className="form-field__label" htmlFor={id}>{label}</label>
      <div className="password-field">
        <input
          id={id}
          type={shown ? 'text' : 'password'}
          value={value}
          onChange={e => onChange(e.target.value)}
          autoComplete={autoComplete}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          autoFocus={autoFocus}
        />
        {reveal && (
          <button
            type="button"
            className="button button--text password-field__toggle"
            aria-label={shown ? i18n._('Hide password') : i18n._('Show password')}
            aria-pressed={shown}
            onClick={() => setShown(!shown)}
          >
            {shown ? <Trans>Hide</Trans> : <Trans>Show</Trans>}
          </button>
        )}
      </div>
      {hint && <p className="form-field__hint">{hint}</p>}
    </div>
  )
}
