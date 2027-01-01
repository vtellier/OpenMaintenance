import { i18n } from '@lingui/core'
import { tryAgainText } from '@/lib/durationText'
import { extractErrorMessage, responseOf, serverUnreachableMessage, signedOutMessage } from '@/lib/format'
import { refusalText } from '@/lib/refusals'

// How the account requests (sign in, set a password, change it) turn a
// failure into the text the page shows (doc/gui/sign-in.md, doc/gui/settings.md).

/** The wait to show: `Retry-After` in seconds, rounded up to whole minutes. */
function waitMinutes(retryAfter: string | null): number | null {
  const seconds = retryAfter === null || retryAfter.trim() === '' ? NaN : Number(retryAfter)
  if (!Number.isFinite(seconds) || seconds < 0) return null
  return Math.max(1, Math.ceil(seconds / 60))
}

/** The message of a `429`, from its `Retry-After`. */
export function tooManyAttemptsMessage(retryAfter: string | null): string {
  return tryAgainText(waitMinutes(retryAfter))
}

/** The message of a `403` (plain HTTP from a public address); `toSignIn` where the page says so. */
export function httpsRefusedMessage(toSignIn = false): string {
  return toSignIn
    ? i18n._('Use HTTPS to sign in: your password would cross the network unencrypted.')
    : i18n._('Use HTTPS: your password would cross the network unencrypted.')
}

export interface FailureOptions {
  /** Said when the server gave no reason. */
  fallback: string
  /** Said on a `403` for plain HTTP; without it a `403` is told like any other status, by `byStatus` or the server's reason. */
  https?: string
  /** Text for a status, which wins over the common ones below. */
  byStatus?: Record<number, string>
  /** Whether the server's own reason is shown for a refusal without a code (default: yes). */
  serverReason?: boolean
}

export interface Failure {
  /** The status the server answered, null when it did not answer. */
  status: number | null
  message: string
  /** The machine-readable `code` of the error body, null when it has none. */
  code: string | null
}

/** The `code` and `params` of an error body (read from a copy, so the body stays readable). */
async function refusalOf(response: Response): Promise<{ code: string | null, params: Record<string, unknown> }> {
  try {
    const json = await response.clone().json()
    return { code: typeof json.code === 'string' ? json.code : null, params: json.params ?? {} }
  } catch {
    return { code: null, params: {} }
  }
}

/** What a failed account request says: the one place that maps its statuses to text. */
export async function failureOf(err: unknown, options: FailureOptions): Promise<Failure> {
  const response = responseOf(err)
  if (!response) return { status: null, message: serverUnreachableMessage(), code: null }
  const { status } = response
  const chosen = options.byStatus?.[status]
  if (chosen !== undefined) return { status, message: chosen, code: null }
  if (status === 401) return { status, message: signedOutMessage(), code: null }
  if (status === 429) return { status, message: tooManyAttemptsMessage(response.headers.get('Retry-After')), code: null }
  const { code, params } = await refusalOf(response) // before the message: reading that one uses up the body
  if (status === 403 && options.https !== undefined && (code === null || code === 'https_required')) {
    return { status, message: options.https, code: null }
  }
  const message = refusalText(code, params)
    ?? (options.serverReason === false && code === null ? options.fallback : await extractErrorMessage(err, options.fallback))
  return { status, message, code }
}
