import { useState } from 'react'
import { i18n } from '@lingui/core'
import { Trans } from '@lingui/react/macro'

interface LinkModalProps {
  title: string
  /** The link to send, shown once: the server keeps only a hash of its token. */
  link: string
  /** What the link is worth: how long, and who can use it. */
  note: string
  onClose: () => void
}

type CopyState = 'idle' | 'copied' | 'failed'

/** Shows a link with a Copy button: for a password link or an invite, which the admin sends on. */
export function LinkModal({ title, link, note, onClose }: LinkModalProps) {
  const [copy, setCopy] = useState<CopyState>('idle')

  async function onCopy() {
    try {
      await navigator.clipboard.writeText(link)
      setCopy('copied')
    } catch {
      // No clipboard on a page that is not a secure context, or it was refused.
      setCopy('failed')
    }
  }

  return (
    <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <h2 className="modal__title">{title}</h2>
        <div className="link-field">
          <input aria-label={i18n._('Link')} value={link} readOnly onFocus={e => e.currentTarget.select()} />
          <button type="button" className="button button--secondary" onClick={onCopy}><Trans>Copy</Trans></button>
        </div>
        <p className="confirm-text">{note}</p>
        <p className="link-field__status" role="status">
          {copy === 'copied' && i18n._('Copied.')}
          {copy === 'failed' && i18n._('Could not copy. Select the link and copy it.')}
        </p>
        <div className="modal__actions">
          <button type="button" className="button button--main" onClick={onClose}><Trans>Close</Trans></button>
        </div>
      </div>
    </div>
  )
}
