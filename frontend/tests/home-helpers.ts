import type { Page } from './fixtures'

/**
 * Helpers for the specs that visit Home (DashboardPage). The run shares one
 * database, wiped once per run, so a spec scopes the lists the page loads to
 * its own equipments, and reads its dates against the local today.
 */

/** The local today plus offset days, as the app's today parameter reads it. */
export function day(offset: number): string {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const date = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${month}-${date}`
}

/** A reading shown older than it is, while it is still the stored one. */
export interface StaleReading {
  id: number
  /** The stored hours_updated_at, which the rewrite replaces while it is still the stored one. */
  updatedAt: string
  shownAs: string
}

/**
 * Answers the equipment and task lists with only the given equipments' own
 * data, read through to the real API: the page shows this spec's tasks
 * alone, and a save shows up on the next load. A stale entry shows one
 * equipment's reading older than it is, as long as it is still the stored
 * one: the reading a form saves passes through unchanged.
 */
export async function scopeLists(page: Page, equipmentIds: number[], stale: StaleReading[] = []) {
  await page.route(/\/api\/spaces\/[^/]+\/(equipments|tasks)(\?.*)?$/, async route => {
    if (route.request().method() !== 'GET') return route.fallback()
    const response = await route.fetch()
    const list = await response.json()
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/equipments')) {
      const scoped = list.filter((e: { id: number }) => equipmentIds.includes(e.id))
      for (const e of scoped) {
        const s = stale.find(x => x.id === e.id)
        if (s != null && e.hours_updated_at === s.updatedAt) e.hours_updated_at = s.shownAs
      }
      return route.fulfill({ response, json: scoped })
    }
    return route.fulfill({ response, json: list.filter((t: { equipment_id: number }) => equipmentIds.includes(t.equipment_id)) })
  })
}
