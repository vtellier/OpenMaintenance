import { extractErrorMessage, responseOf, serverUnreachableMessage, signedOutMessage } from '@/lib/format'

// How the account requests (sign in, set a password, change it) turn a
// failure into the text the page shows (doc/gui/sign-in.md, doc/gui/settings.md).

/** The wait to show: `Retry-After` in seconds, rounded up to whole minutes. */
function waitText(retryAfter: string | null): string {
  const seconds = retryAfter === null || retryAfter.trim() === '' ? NaN : Number(retryAfter)
  if (!Number.isFinite(seconds) || seconds < 0) return 'later'
  const minutes = Math.max(1, Math.ceil(seconds / 60))
  return 'in ' + minutes + (minutes === 1 ? ' minute' : ' minutes')
}

/** The message of a `429`, from its `Retry-After`. */
export function tooManyAttemptsMessage(retryAfter: string | null): string {
  return 'Too many attempts. Try again ' + waitText(retryAfter) + '.'
}

/** The message of a `403` (plain HTTP from a public address); `what` is " to sign in" where the page says so. */
export function httpsRefusedMessage(what = ''): string {
  return 'Use HTTPS' + what + ': your password would cross the network unencrypted.'
}

export interface FailureOptions {
  /** Said when the server gave no reason. */
  fallback: string
  /** Said on a `403`; without it a `403` is told like any other status, by `byStatus` or the server's reason. */
  https?: string
  /** Text for a status, which wins over the common ones below. */
  byStatus?: Record<number, string>
  /** Whether the server's own reason is shown for any other status (default: yes). */
  serverReason?: boolean
}

export interface Failure {
  /** The status the server answered, null when it did not answer. */
  status: number | null
  message: string
  /** The machine-readable `code` of the error body, null when it has none. */
  code: string | null
}

/** The `code` of an error body (read from a copy, so the body stays readable). */
async function codeOf(response: Response): Promise<string | null> {
  try {
    const json = await response.clone().json()
    return typeof json.code === 'string' ? json.code : null
  } catch {
    return null
  }
}

/** What a failed account request says: the one place that maps its statuses to text. */
export async function failureOf(err: unknown, options: FailureOptions): Promise<Failure> {
  const response = responseOf(err)
  if (!response) return { status: null, message: serverUnreachableMessage, code: null }
  const { status } = response
  const chosen = options.byStatus?.[status]
  if (chosen !== undefined) return { status, message: chosen, code: null }
  if (status === 401) return { status, message: signedOutMessage, code: null }
  if (status === 429) return { status, message: tooManyAttemptsMessage(response.headers.get('Retry-After')), code: null }
  if (status === 403 && options.https !== undefined) return { status, message: options.https, code: null }
  const code = await codeOf(response) // before the message: reading that one uses up the body
  const message = options.serverReason === false ? options.fallback : await extractErrorMessage(err, options.fallback)
  return { status, message, code }
}
