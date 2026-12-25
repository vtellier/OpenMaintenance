import type { Page } from './fixtures'

/**
 * What the Log work specs share (log-work-*.spec.ts): the helpers they each
 * copied — the days, a 1×1 PNG, the rows of a job and of a task to tick, the
 * Save button, and the jobs of a list answer. Issue: #323
 */

// A 1×1 PNG.
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

/** The local today plus offset days, as a date field or the app's today parameter reads it. */
export function day(offset: number): string {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const date = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${month}-${date}`
}

/** The row of a job on step 2, by its name. */
export function job(page: Page, name: string) {
  return page.locator('.log-work__job').filter({ hasText: name })
}

/** The row of a task to tick on step 1, by its name. */
export function taskRow(page: Page, name: string) {
  return page.locator('.log-work__task').filter({ hasText: name })
}

/** The Save button, whatever its count says. */
export function saveButton(page: Page) {
  return page.getByRole('button', { name: /^Save \d+ jobs?$/ })
}

/** The jobs of the run's list answer, by task id or one-off label. */
export function jobsOf(list: any[], ids: number[], label: string) {
  return list.filter(j => ids.includes(j.task_id) || j.exceptional_label === label)
}
