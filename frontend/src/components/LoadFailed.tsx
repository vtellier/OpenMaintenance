import { i18n } from '@lingui/core'

interface LoadFailedProps {
  /** What failed, in the words of the page. */
  message: string
  onRetry: () => void
}

/**
 * The failed state of the new look (doc/gui/design.md, "Layout"): a load
 * that fails says so in place, with Try again.
 */
export function LoadFailed({ message, onRetry }: LoadFailedProps) {
  return (
    <div className="load-failed" role="alert">
      <p className="load-failed__message">{message}</p>
      <button type="button" className="button button--secondary" onClick={onRetry}>
        {i18n._('Try again')}
      </button>
    </div>
  )
}
