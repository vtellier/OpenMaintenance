import { API, expect, test } from '../fixtures'

/**
 * Issue #279: the due status was computed for the UTC date, so west of UTC a
 * task turned overdue on the evening before its due date. The pages send the
 * date of the device.
 *
 * The clock is the real one, for the page as for the server. The timezone is
 * one whose date is not the UTC date now: UTC-12 in the UTC morning (the day
 * before), UTC+14 from noon UTC (the day after).
 */
const west = new Date().getUTCHours() < 12
test.use({ timezoneId: west ? 'Etc/GMT+12' : 'Pacific/Kiritimati' })

const DAY = 24 * 3600 * 1000
const utcDay = (offset: number) => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10)

// A date as the lists format it: the day and the month's abbreviation, with no
// year within the next 120 days (doc/gui/design.md, "Dates and numbers").
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
function shortDate(yyyyMmDd: string): string {
  const [, month, day] = yyyyMmDd.split('-')
  return `${Number(day)} ${MONTHS[Number(month) - 1]}`
}

test('the due status follows the date of the device, not the UTC date', async ({ page }) => {
  // An expiry task: its due date is the date itself, with no month arithmetic.
  const eq = await (await page.request.post(`${API}/spaces/my-space/equipments`, { data: { name: 'Local Today Boat' } })).json()
  const task = 'Local Today Cartridge'
  await page.request.post(`${API}/spaces/my-space/tasks`, {
    data: { equipment_id: eq.id, name: task, kind: 'expiry', current_expiry_date: utcDay(0) },
  })
  // Home reads the time left where the task stands since #325: an overdue
  // task is a Do next card, a due-soon one a line of the Coming up timeline
  // (the equipment blocks are gone since slice 5). Both follow the date of
  // the device, which is what this pins.
  const homeText = west ? `Expires ${shortDate(utcDay(0))}` : /Expired 1 day ago/

  const asked: URL[] = []
  page.on('request', r => {
    const url = new URL(r.url())
    if (/^\/api\/(spaces\/[^/]+|equipments\/\d+)\/tasks$/.test(url.pathname)) asked.push(url)
  })

  await page.goto('/')
  if (!west) {
    // Unfold the overdue tasks past the three cards, when there are any. Wait
    // for Do next first: count() does not wait, and finds no button on a Home
    // that is still loading.
    await expect(page.getByRole('heading', { name: 'Do next', exact: true })).toBeVisible()
    const more = page.getByRole('button', { name: /See \d+ more overdue/ })
    if (await more.count() > 0) await more.click()
  }
  const home = west
    ? page.locator('.coming-up__row').filter({ hasText: task })
    : page.locator('.do-next').filter({ hasText: task })
  await expect(home).toContainText(homeText)
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await expect(page.locator('main')).toContainText(west ? `Expires ${shortDate(utcDay(0))}` : /Expired 1 day ago/)
  await page.goto('/s/my-space/equipments')
  await expect(page.getByText('Local Today Boat')).toBeVisible()
  await page.goto('/s/my-space/history')
  await expect(page.getByRole('link', { name: '+ Log work' })).toBeVisible()
  await page.goto(`/s/my-space/equipments/${eq.id}/report`)
  await expect(page.locator('main')).toContainText(task)

  expect(asked.length).toBeGreaterThanOrEqual(5)
  for (const url of asked) expect(url.searchParams.get('today'), url.pathname).toBe(utcDay(west ? -1 : 1))
})
