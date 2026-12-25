import { responseOf } from '@/lib/format'

// What a failed write (a save) came to: refused by the server, or not known
// whether it was saved. A save can go through while its answer is lost on the
// way back, or is replaced by a proxy's error page: the form then says so and
// where to check, so a second Save does not do it twice (doc/gui/design.md,
// "Common parts": Form). It warns; it does not make a retry safe.

export type WriteFailure =
  /** Not saved: the server's reason, null when it gave none, and the place of a batch's refused job, from 0. */
  | { kind: 'refused', reason: string | null, index: number | null }
  /** Not known whether it was saved. */
  | { kind: 'unknown' }

/** What a proxy answers for a server it got no answer from. */
const gatewayStatuses = [502, 503, 504]

/**
 * Reads the failure of a write. Unknown when nothing answered, or when a 502,
 * 503 or 504 comes without the API's JSON error; refused otherwise.
 */
export async function writeFailureOf(err: unknown): Promise<WriteFailure> {
  const response = responseOf(err)
  if (response === null) return { kind: 'unknown' }
  try {
    const body = await response.json() as { error?: unknown, index?: unknown } | null
    if (typeof body?.error === 'string') {
      return { kind: 'refused', reason: body.error, index: typeof body.index === 'number' ? body.index : null }
    }
  } catch { /* not the API's answer */ }
  if (gatewayStatuses.includes(response.status)) return { kind: 'unknown' }
  return { kind: 'refused', reason: null, index: null }
}

/** What a form says when it is not known whether it was saved: `whereToCheck` as in "Check the history". */
export function unknownOutcomeMessage(whereToCheck: string): string {
  return `No answer from the server. Check ${whereToCheck} before saving again.`
}

/** What a form says after a failed write: the server's reason, `fallback` without one, or where to check. */
export async function writeFailureMessage(err: unknown, fallback: string, whereToCheck: string): Promise<string> {
  const failure = await writeFailureOf(err)
  if (failure.kind === 'unknown') return unknownOutcomeMessage(whereToCheck)
  return failure.reason ?? fallback
}
