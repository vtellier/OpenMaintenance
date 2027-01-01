import { i18n } from '@lingui/core'
import { responseOf, signedOutMessage } from '@/lib/format'
import { refusalReason } from '@/lib/refusals'

// What a failed write (a save) came to: refused by the server, not known
// whether it was saved, or signed out. A save can go through while its answer
// is lost on the way back, or is replaced by a proxy's error page: the form
// then says so and where to check, so a second Save does not do it twice
// (doc/gui/interventions.md, "Saving"). It warns; it does not make a retry
// safe. A 401 keeps the page and what was typed, and says to sign in in
// another tab (doc/gui/sign-in.md, "Signed out from elsewhere").

export type WriteFailure =
  /** Not saved: why the server refused, null when it did not say, and the place of a batch's refused job, from 0. */
  | { kind: 'refused', reason: string | null, index: number | null }
  /** Not known whether it was saved. */
  | { kind: 'unknown' }
  /** Not saved: the session has ended. */
  | { kind: 'signed-out' }

/** What a proxy answers for a server it got no answer from. */
const gatewayStatuses = [502, 503, 504]

/**
 * Reads the failure of a write. Signed out on a 401. Unknown when nothing
 * answered, or when a 502, 503 or 504 comes without the API's JSON error;
 * refused otherwise.
 */
export async function writeFailureOf(err: unknown): Promise<WriteFailure> {
  const response = responseOf(err)
  if (response === null) return { kind: 'unknown' }
  if (response.status === 401) return { kind: 'signed-out' }
  try {
    const body = await response.json() as { error?: unknown, index?: unknown } | null
    if (typeof body?.error === 'string') {
      return { kind: 'refused', reason: refusalReason(body), index: typeof body.index === 'number' ? body.index : null }
    }
  } catch { /* not the API's answer */ }
  if (gatewayStatuses.includes(response.status)) return { kind: 'unknown' }
  return { kind: 'refused', reason: null, index: null }
}

/** What a form says when it is not known whether it was saved: `whereToCheck` as in "Check the history". */
export function unknownOutcomeMessage(whereToCheck: string): string {
  switch (whereToCheck) {
    case 'the hour meter': return i18n._('No answer from the server. Check the hour meter before saving again.')
    case 'the history': return i18n._('No answer from the server. Check the history before saving again.')
    case 'the task': return i18n._('No answer from the server. Check the task before saving again.')
    case 'the equipment list': return i18n._('No answer from the server. Check the equipment list before saving again.')
    case 'the maintenance program': return i18n._('No answer from the server. Check the maintenance program before saving again.')
    default: return i18n._('No answer from the server. Check {where} before saving again.', { where: whereToCheck })
  }
}

/** What a form says after a failed write: the server's reason, `fallback` without one, where to check, or that it is signed out. */
export async function writeFailureMessage(err: unknown, fallback: string, whereToCheck: string): Promise<string> {
  const failure = await writeFailureOf(err)
  if (failure.kind === 'signed-out') return signedOutMessage()
  if (failure.kind === 'unknown') return unknownOutcomeMessage(whereToCheck)
  return failure.reason ?? fallback
}

/** `message`, the one a write already chose; a 401 still says it is signed out. */
export function signedOutOr(err: unknown, message: string): string {
  return responseOf(err)?.status === 401 ? signedOutMessage() : message
}
