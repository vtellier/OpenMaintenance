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

test('the due status follows the date of the device, not the UTC date', async ({ page }) => {
  // An expiry task: its due date is the date itself, with no month arithmetic.
  const eq = await (await page.request.post(`${API}/spaces/my-space/equipments`, { data: { name: 'Local Today Boat' } })).json()
  const task = 'Local Today Cartridge'
  await page.request.post(`${API}/spaces/my-space/tasks`, {
    data: { equipment_id: eq.id, name: task, kind: 'expiry', current_expiry_date: utcDay(0) },
  })
  const expected = west ? /Expires in 1 day(?!s)/ : /Expired 1 day ago/

  const asked: URL[] = []
  page.on('request', r => {
    const url = new URL(r.url())
    if (/^\/api\/(spaces\/[^/]+|equipments\/\d+)\/tasks$/.test(url.pathname)) asked.push(url)
  })

  await page.goto('/')
  await expect(page.locator('.task-row', { hasText: task })).toContainText(expected)
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await expect(page.locator('main')).toContainText(expected)
  await page.goto('/s/my-space/equipments')
  await expect(page.getByText('Local Today Boat')).toBeVisible()
  await page.goto('/s/my-space/history')
  await expect(page.getByRole('button', { name: '+ Log intervention' })).toBeVisible()
  await page.goto(`/s/my-space/equipments/${eq.id}/report`)
  await expect(page.locator('main')).toContainText(task)

  expect(asked.length).toBeGreaterThanOrEqual(5)
  for (const url of asked) expect(url.searchParams.get('today'), url.pathname).toBe(utcDay(west ? -1 : 1))
})
