import type { SignInRequest } from '@generated/api/models/SignInRequest'

// The sign-in page and the 401 redirect (doc/gui/sign-in.md). The pages only
// render what these functions decide.

/** The page every redirect falls back to. */
const home = '/'

// The pages that sign in. A `next` that names one would loop, and a 401 on
// them must not send the browser to itself.
const signInPaths = ['/sign-in', '/set-password']

const isSignInPath = (path: string) => signInPaths.some(p => path === p || path.startsWith(p + '?') || path.startsWith(p + '/'))

/**
 * Where to go once signed in: `raw` (the `next` of the sign-in URL) when it is
 * a path on this site, otherwise `/`. A path on this site starts with `/` but
 * not `//`; a backslash, a space or a control character is refused too, since
 * browsers read `/\host` as `//host` and drop tabs and newlines from a URL.
 */
export function safeNext(raw: string | null): string {
  if (raw === null || !raw.startsWith('/') || raw.startsWith('//')) return home
  // eslint-disable-next-line no-control-regex -- control characters are exactly what is refused
  if (/[\\\u0000- \u007f]/.test(raw)) return home
  // Belt and braces: whatever the rules above missed, the URL must stay on this origin.
  const base = 'http://this-site.invalid'
  try {
    if (new URL(raw, base).origin !== base) return home
  } catch {
    return home
  }
  return isSignInPath(raw) ? home : raw
}

/** The safe `next` of a page's query string (`window.location.search`). */
export function nextOf(search: string): string {
  return safeNext(new URLSearchParams(search).get('next'))
}

/** The sign-in page that returns to the page at `pathname` and `search`. */
export function signInUrl(pathname: string, search: string): string {
  return '/sign-in?next=' + encodeURIComponent(pathname + search)
}

export interface ApiAnswer {
  status: number
  method: string
  /** The pathname of the API request, e.g. `/api/session`. */
  requestPath: string
  /** The pathname of the page that made it. */
  currentPath: string
}

/**
 * Whether an API answer sends the browser to the sign-in page: any `401`,
 * except the sign-in request's own (wrong credentials), and on any page but
 * the sign-in pages.
 */
export function shouldGoToSignIn(a: ApiAnswer): boolean {
  if (a.status !== 401) return false
  if (a.method.toUpperCase() === 'POST' && a.requestPath === '/api/session') return false
  return !isSignInPath(a.currentPath)
}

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

/** What a refused sign-in says, by the status the server answered. */
export function signInFailureMessage(status: number, retryAfter: string | null): string {
  switch (status) {
    case 401: return 'Wrong username or password.'
    case 429: return tooManyAttemptsMessage(retryAfter)
    case 403: return 'Use HTTPS to sign in: your password would cross the network unencrypted.'
    default: return 'Could not sign in. Try again.'
  }
}

/** The part of the generated AccountsApi that signing in goes through. */
export interface SessionCreator {
  createSession(req: { signInRequest: SignInRequest }): Promise<unknown>
}

export type SignInResult =
  | { kind: 'signed-in' }
  | { kind: 'failed', message: string, clearPassword: boolean }

export const serverUnreachableMessage = '⚠ Could not reach the OpenMaintenance server.'

/** The answer carried by an error of the generated client, null when there was none. */
export function responseOf(err: unknown): Response | null {
  if (err && typeof err === 'object' && 'response' in err && err.response instanceof Response) return err.response
  return null
}

/** Signs in with the username and password as typed: nothing is trimmed or lower-cased. */
export async function signIn(form: SignInRequest, api: SessionCreator): Promise<SignInResult> {
  try {
    await api.createSession({ signInRequest: form })
    return { kind: 'signed-in' }
  } catch (err: unknown) {
    const response = responseOf(err)
    if (!response) return { kind: 'failed', message: serverUnreachableMessage, clearPassword: false }
    return {
      kind: 'failed',
      message: signInFailureMessage(response.status, response.headers.get('Retry-After')),
      clearPassword: response.status === 401,
    }
  }
}
