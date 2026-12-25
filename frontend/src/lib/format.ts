import { Intervention } from '@generated/api/models/Intervention'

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

/**
 * A row's details: hours, location, who, comments and photos. The hours of an
 * hour-meter replacement are its two readings, "1 434 h → 0 h". `withTotal`
 * adds the total hours, for an equipment with a replacement
 * (doc/gui/history.md).
 */
export function buildInterventionMeta(
  inv: Pick<Intervention, 'hoursAt' | 'meterStart' | 'hoursTotal' | 'location' | 'performedBy' | 'comments' | 'photoCount'>,
  withTotal = false,
): string {
  const parts: string[] = []
  const readings = interventionReadingsText(inv, withTotal)
  if (readings !== '') parts.push(readings)
  if (inv.location) parts.push(inv.location)
  if (inv.performedBy) parts.push(inv.performedBy)
  if (inv.comments) parts.push(inv.comments)
  if (inv.photoCount) parts.push(`📷 ${inv.photoCount} photo${inv.photoCount === 1 ? '' : 's'}`)
  return parts.join(' · ')
}

export function formatFileSize(bytes: number | undefined): string {
  if (bytes == null) return ''
  if (bytes < 1024) return bytes + ' B'
  const kb = bytes / 1024
  if (kb < 1024) {
    // The size is rounded before display: a size that rounds to 1024 KB is
    // a megabyte, and one that rounds to 10 KB shows no decimal (10 and up).
    const rounded = Number(kb.toFixed(kb < 10 ? 1 : 0))
    if (rounded >= 1024) return (rounded / 1024).toFixed(1) + ' MB'
    return rounded.toFixed(rounded < 10 ? 1 : 0) + ' KB'
  }
  const mb = kb / 1024
  const rounded = Number(mb.toFixed(mb < 10 ? 1 : 0))
  return rounded.toFixed(rounded < 10 ? 1 : 0) + ' MB'
}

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
