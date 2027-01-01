import { Intervention } from '@generated/api/models/Intervention'
import { formatFileSize } from '@/lib/locale'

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
  const readings = [inv.hoursAt, inv.meterStart].filter(h => h != null).map(formatHours).join(' → ')
  return withTotal && inv.hoursTotal != null ? `${readings} (total ${formatHours(inv.hoursTotal)})` : readings
}

export { formatFileSize }

export function formatHours(hours: number | null | undefined): string {
  if (hours == null) return ''
  return Math.round(hours).toLocaleString() + ' h'
}

/** What a form says after a write answered 401: the page is kept, with what was typed (doc/gui/sign-in.md). */
export const signedOutMessage = 'You are signed out. Sign in in another tab, then save again.'

/** The reason of a failed write: that the browser is signed out, the server's own, or `fallback` without one. */
export async function extractErrorMessage(err: unknown, fallback: string): Promise<string> {
  if (responseOf(err)?.status === 401) return signedOutMessage
  if (err && typeof err === 'object' && 'response' in err) {
    try {
      const json = await (err as { response: Response }).response.json()
      if (typeof json.error === 'string') return json.error
    } catch { /* ignore */ }
  }
  return fallback
}

/** What a page says when the server did not answer. */
export const serverUnreachableMessage = '⚠ Could not reach the OpenMaintenance server.'

/** The answer carried by an error of the generated client, null when there was none. */
export function responseOf(err: unknown): Response | null {
  if (err && typeof err === 'object' && 'response' in err && err.response instanceof Response) return err.response
  return null
}
