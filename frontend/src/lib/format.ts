import { i18n } from '@lingui/core'
import { Intervention } from '@generated/api/models/Intervention'
import { formatFileSize, formatHours } from '@/lib/locale'
import { refusalReason } from '@/lib/refusals'

/**
 * The reading of an intervention: "512 h", or the two readings of an
 * hour-meter replacement, "1,434 h → 0 h" (the old counter's last reading,
 * then the new counter's first). `withTotal` adds the total hours, for an
 * equipment with a replacement: "2 h (total 1,436 h)"
 * (doc/gui/history.md, doc/data-model.md, "Hour-meter replacement").
 * '' when there is no reading.
 */
export function interventionReadingsText(
  inv: Pick<Intervention, 'hoursAt' | 'meterStart' | 'hoursTotal'>,
  withTotal = false,
): string {
  if (inv.hoursAt == null) return ''
  const readings = [inv.hoursAt, inv.meterStart].filter(h => h != null).map(h => formatHours(h)).join(' → ')
  return withTotal && inv.hoursTotal != null
    ? i18n._('{readings} (total {hours})', { readings, hours: formatHours(inv.hoursTotal) })
    : readings
}

export { formatFileSize, formatHours }

/** What a form says after a write answered 401: the page is kept, with what was typed (doc/gui/sign-in.md). */
export const signedOutMessage = () => i18n._('You are signed out. Sign in in another tab, then save again.')

/** The reason of a failed write: that the browser is signed out, the refusal the server gave, or `fallback` without one. */
export async function extractErrorMessage(err: unknown, fallback: string): Promise<string> {
  if (responseOf(err)?.status === 401) return signedOutMessage()
  if (err && typeof err === 'object' && 'response' in err) {
    try {
      const reason = refusalReason(await (err as { response: Response }).response.json())
      if (reason !== null) return reason
    } catch { /* ignore */ }
  }
  return fallback
}

/** The refusal a failed request carries with a code: the app's words, or the server's sentence for a code the app does not know. Null without a code. */
export async function codedRefusal(err: unknown): Promise<string | null> {
  try {
    const body = await responseOf(err)?.clone().json() as { code?: unknown } | undefined
    return typeof body?.code === 'string' ? refusalReason(body) : null
  } catch {
    return null
  }
}

/** What a page says when the server did not answer. */
export const serverUnreachableMessage = () => i18n._('⚠ Could not reach the OpenMaintenance server.')

/** The answer carried by an error of the generated client, null when there was none. */
export function responseOf(err: unknown): Response | null {
  if (err && typeof err === 'object' && 'response' in err && err.response instanceof Response) return err.response
  return null
}
