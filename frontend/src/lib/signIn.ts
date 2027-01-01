import { i18n } from '@lingui/core'
import type { SecondFactorCodeRequest } from '@generated/api/models/SecondFactorCodeRequest'
import type { SignInRequest } from '@generated/api/models/SignInRequest'
import { failureOf, httpsRefusedMessage } from '@/lib/accountFailure'

// The sign-in page and the 401 redirect (doc/gui/sign-in.md). The pages only
// render what these functions decide.

/** The page every redirect falls back to. */
const home = '/'

// The pages that sign in. A `next` that names one would loop, and a 401 on
// them must not send the browser to itself.
const signInPaths = ['/sign-in', '/set-password', '/invite']

const isSignInPath = (path: string) => signInPaths.some(p => path === p || path.startsWith(p + '?') || path.startsWith(p + '#') || path.startsWith(p + '/'))

/**
 * Where to go once signed in: `raw` (the `next` of the sign-in URL) when it is
 * a path on this site, otherwise `/`. A path on this site starts with `/` but
 * not `//`; a backslash, a space or a control character is refused too, since
 * browsers read `/\host` as `//host` and drop tabs and newlines from a URL.
 */
export function safeNext(raw: string | null): string {
  if (raw === null || !raw.startsWith('/') || raw.startsWith('//')) return home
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

/**
 * The username a page hands the sign-in page to fill in (doc/gui/sign-in.md,
 * "Set-password page": the account is known; only the code step is left).
 */
export function prefilledUsername(search: string): string {
  return new URLSearchParams(search).get('username') ?? ''
}

/** The sign-in page that returns to the page at `pathname` and `search`. */
export function signInUrl(pathname: string, search: string): string {
  return '/sign-in?next=' + encodeURIComponent(pathname + search)
}

export interface ApiAnswer {
  status: number
  method: string
  /** The pathname of the page that made it. */
  currentPath: string
}

/**
 * Whether an API answer sends the browser to the sign-in page: a `401` to a
 * read (GET), on any page but the sign-in pages. A `401` to a write keeps the
 * page, so what was typed is not lost: the call fails and the form says it is
 * signed out.
 */
export function shouldGoToSignIn(a: ApiAnswer): boolean {
  if (a.status !== 401) return false
  if (a.method.toUpperCase() !== 'GET') return false
  return !isSignInPath(a.currentPath)
}

/** The part of the generated AccountsApi that signing in goes through. */
export interface SessionCreator {
  createSession(req: { signInRequest: SignInRequest }): Promise<{ secondFactor?: boolean } | null | undefined>
}

export type SignInResult =
  | { kind: 'signed-in' }
  | { kind: 'code' }
  | { kind: 'failed', message: string, clearPassword: boolean }

/** Signs in with the username and password as typed: nothing is trimmed or lower-cased. */
export async function signIn(form: SignInRequest, api: SessionCreator): Promise<SignInResult> {
  try {
    const answer = await api.createSession({ signInRequest: form })
    // A 200 says the password was right and the account asks a code; the
    // cookie the server set holds the pending session (doc/gui/sign-in.md,
    // "Code step").
    if (answer?.secondFactor === true) return { kind: 'code' }
    return { kind: 'signed-in' }
  } catch (err: unknown) {
    const failure = await failureOf(err, {
      fallback: i18n._('Could not sign in. Try again.'),
      https: httpsRefusedMessage(true),
      byStatus: { 401: i18n._('Wrong username or password.') },
      serverReason: false,
    })
    return { kind: 'failed', message: failure.message, clearPassword: failure.status === 401 }
  }
}

/** The `code` the backend gives a wrong code with. */
const wrongCodeCode = 'wrong_code'

// The API says "Wrong code." alone (doc/accounts.md). A code works once, so
// the page adds what someone who has just used one needs to know.
const wrongSignInCodeMessage = () => i18n._('Wrong code. If you just used a code, wait for the next one.')

/** The part of the generated AccountsApi that the sign-in code goes through. */
export interface SessionCodeChecker {
  secondFactorCode(req: { secondFactorCodeRequest: SecondFactorCodeRequest }): Promise<unknown>
}

/** What the password step says after a code step that is gone. */
export const codeStepExpiredMessage = () => i18n._('The code step expired. Sign in again.')

export type VerifyCodeResult =
  | { kind: 'signed-in' }
  | { kind: 'restart' }
  | { kind: 'failed', message: string, clearCode: boolean }

/**
 * Sends the code of the sign-in code step: a code from the app, or a recovery
 * code, as typed. `restart` says the pending session is gone — expired or
 * ended by its 5 wrong codes — and the password step starts again.
 */
export async function verifySessionCode(code: string, api: SessionCodeChecker): Promise<VerifyCodeResult> {
  try {
    await api.secondFactorCode({ secondFactorCodeRequest: { code } })
    return { kind: 'signed-in' }
  } catch (err: unknown) {
    const failure = await failureOf(err, { fallback: i18n._('Could not check the code. Try again.') })
    if (failure.status === 401) return { kind: 'restart' }
    // The API says "Wrong code." alone (doc/accounts.md). A code works once,
    // so the page adds what someone who has just used one needs to know.
    const wrongCode = failure.code === wrongCodeCode
    return {
      kind: 'failed',
      message: wrongCode ? wrongSignInCodeMessage() : failure.message,
      clearCode: wrongCode,
    }
  }
}
