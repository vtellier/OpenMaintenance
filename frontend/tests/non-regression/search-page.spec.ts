import { API, apiPost, expect, failedRequest, test } from '../fixtures'
import type { Page } from '../fixtures'

/**
 * Flow, not a bug: the Search page `/s/:slug/search` (doc/gui/search.md,
 * "Where it is", "What it searches" and "Results") — the words in the
 * address so Back returns to the same results, the results by kind with the
 * highlighted passage, and every empty and failed state. The phone's Search
 * tab is pinned by `mobile-tab-bar.spec.ts`, the top bar's search box by
 * `top-bar-search.spec.ts` (issue #326, slice 2). The field is found inside
 * `.search-page`: the top bar's box shares its accessible name.
 * Issue: #326
 */

// A 1×1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

async function uploadDocument(page: Page, equipmentId: number, name: string, mimeType: string, buffer: Buffer) {
  const res = await page.request.post(`${API}/equipments/${equipmentId}/files`, {
    multipart: { file: { name, mimeType, buffer } },
  })
  expect(res.ok(), await res.text()).toBeTruthy()
}

// Set on <html> once the page has read a search answer's JSON (see the late
// Show all answer spec below); the same pattern as top-bar-search.spec.ts.
const SEARCH_HANDLED = 'data-search-handled'

/** The page's own field, inside `.search-page`: the top bar's box shares
 * its accessible name (issue #326, slice 2). */
function field(page: Page) {
  return page.locator('.search-page').getByLabel('Search', { exact: true })
}

/** The section of the results a heading names. */
function section(page: Page, heading: string) {
  return page.locator('.search-page').locator('section')
    .filter({ has: page.getByRole('heading', { name: heading, level: 2 }) })
}

test('the page opens with the cursor in the field and says what it finds', async ({ page }) => {
  await page.goto('/s/my-space/search')

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Search')
  await expect(field(page)).toBeFocused()
  await expect(page.getByText('Finds everything written in My space: names, descriptions, comments on past work and document names.')).toBeVisible()
})

test('the words in the address show a loading state until the answer lands, not the before-typing text', async ({ page }) => {
  await apiPost(page, '/spaces/my-space/equipments', { name: 'Zephyr Loading Winch' })
  // Hold the answer so the state before it lands is observable.
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  let seen!: () => void
  const arrived = new Promise<void>(resolve => { seen = resolve })
  await page.route(/\/api\/spaces\/my-space\/search/, async route => {
    seen()
    await held
    await route.continue()
  })

  await page.goto('/s/my-space/search?q=zephyr')
  await arrived

  // The words stand in the address, so the page has been asked something:
  // it waits for the answer instead of saying what it would find.
  await expect(page.getByText('Finds everything written in My space')).toHaveCount(0)
  await expect(page.getByText('Loading...')).toBeVisible()

  release()
  await expect(section(page, 'Equipment').getByRole('link', { name: /Zephyr Loading Winch/ })).toBeVisible()
})

test('typing "helice" finds "Hélice", highlighted, and Back from the result returns to the results', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Wobble Hélice' })
  await page.goto('/s/my-space/search')

  await field(page).fill('helice')

  // The words stand in the address, so Back returns to the same results.
  await expect(page).toHaveURL('/s/my-space/search?q=helice')
  const equipment = section(page, 'Equipment')
  const row = equipment.getByRole('link', { name: /Wobble Hélice/ })
  await expect(row).toBeVisible()
  // Capitals and accents do not matter, and the matched words are highlighted.
  const marks = equipment.locator('mark')
  await expect(marks).toHaveCount(1)
  await expect(marks).toHaveText('Hélice')

  await row.click()
  await page.waitForURL(`/s/my-space/equipments/${eq.id}`)
  await page.goBack()
  await page.waitForURL('/s/my-space/search?q=helice')
  await expect(section(page, 'Equipment').getByRole('link', { name: /Wobble Hélice/ })).toBeVisible()
})

test('a task and a past-work result open their page, whose Back names Search and returns to the results', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Backflow Engine' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Backflow Oil change', months_interval: 12 })
  const job = await apiPost(page, '/spaces/my-space/interventions', {
    task_id: task.id, date: '2024-03-03', comments: 'Backflow done at the pontoon',
  })

  await page.goto('/s/my-space/search')
  await field(page).fill('backflow')

  // A task result opens the task page.
  await section(page, 'Tasks').getByRole('link', { name: /Backflow Oil change/ }).click()
  await page.waitForURL(`/s/my-space/tasks/${task.id}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Backflow Oil change')
  // Back names where it leads: the Search page the result was opened from.
  let back = page.locator('.topbar__back')
  await expect(back).toHaveAttribute('href', '/s/my-space/search?q=backflow')
  await expect(back).toContainText('Search')
  await back.click()
  await page.waitForURL('/s/my-space/search?q=backflow')
  await expect(section(page, 'Tasks').getByRole('link', { name: /Backflow Oil change/ })).toBeVisible()

  // A past-work result opens the past-work page, with the same Back.
  await section(page, 'Past work').getByRole('link', { name: /Backflow Oil change/ }).click()
  await page.waitForURL(`/s/my-space/history/${job.id}`)
  back = page.locator('.topbar__back')
  await expect(back).toHaveAttribute('href', '/s/my-space/search?q=backflow')
  await expect(back).toContainText('Search')
  await back.click()
  await page.waitForURL('/s/my-space/search?q=backflow')
  await expect(section(page, 'Past work').getByRole('link', { name: /Backflow Oil change/ })).toBeVisible()
})

test('an equipment result opens the equipment page, whose Back returns to the results', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Backflow Winch' })

  await page.goto('/s/my-space/search')
  await field(page).fill('backflow')

  await section(page, 'Equipment').getByRole('link', { name: /Backflow Winch/ }).click()
  await page.waitForURL(`/s/my-space/equipments/${eq.id}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Backflow Winch')
  // Back returns to the results the equipment was opened from, not to the list.
  const back = page.locator('.topbar__back')
  await expect(back).toHaveAttribute('href', '/s/my-space/search?q=backflow')
  await expect(back).toContainText('Search')
  await back.click()
  await page.waitForURL('/s/my-space/search?q=backflow')
  await expect(section(page, 'Equipment').getByRole('link', { name: /Backflow Winch/ })).toBeVisible()
})

test('the results come by kind, in order, each row with its equipment, its passage highlighted and what it shows', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Quokkaset Engine' })
  // Never done and no commissioning date: incomplete, so its timing text is
  // stable whatever the day the spec runs.
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Quokkaset Oil change', months_interval: 12 })
  const serviced = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Quokkaset Winch service', months_interval: 12 })
  await uploadDocument(page, eq.id, 'quokkaset-manual.pdf', 'application/pdf', Buffer.from('%PDF-1.4 manual'))
  await apiPost(page, '/spaces/my-space/interventions', {
    task_id: serviced.id, date: '2024-03-03', comments: 'Quokkaset done at the pontoon',
  })

  await page.goto('/s/my-space/search')
  await field(page).fill('quokkaset')

  // The four sections, in the order of the spec's table.
  await expect(page.locator('.search-page').getByRole('heading', { level: 2 })).toHaveText(['Tasks', 'Equipment', 'Documents', 'Past work'])

  // A task row: its equipment, its timing text, the matched words highlighted.
  const tasks = section(page, 'Tasks')
  const taskRow = tasks.getByRole('link', { name: /Quokkaset Oil change/ })
  await expect(taskRow).toContainText('Quokkaset Engine')
  await expect(taskRow).toContainText('May be overdue')
  await expect(taskRow.locator('mark')).toHaveText('Quokkaset')

  const equipments = section(page, 'Equipment')
  const equipmentRow = equipments.getByRole('link', { name: /Quokkaset Engine/ })
  await expect(equipmentRow).toBeVisible()
  await expect(equipmentRow.locator('mark')).toHaveText('Quokkaset')

  // A document row opens as from its equipment: a PDF in the browser, in a new tab.
  const documents = section(page, 'Documents')
  const pdf = documents.getByRole('link', { name: /quokkaset-manual\.pdf/ })
  await expect(pdf).toContainText('Quokkaset Engine')
  await expect(pdf).toHaveAttribute('target', '_blank')
  await expect(pdf).toHaveAttribute('href', /^\/api\/equipments\/\d+\/files\/[^?]+\?view=1$/)
  await expect(pdf.locator('mark')).toHaveText('quokkaset')

  // A past work row: its date, its equipment, the matched words highlighted.
  const pastWork = section(page, 'Past work')
  const jobRow = pastWork.getByRole('link', { name: /Quokkaset Winch service/ })
  await expect(jobRow).toContainText('Quokkaset Engine')
  await expect(jobRow).toContainText('Mar 3, 2024')
  await expect(jobRow.locator('mark')).toHaveText('Quokkaset')
})

test('a document row opens as from its equipment: an image in the viewer, any other file downloaded', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Quill Test Engine' })
  await uploadDocument(page, eq.id, 'quill-photo.png', 'image/png', PNG)
  await uploadDocument(page, eq.id, 'quill-notes.txt', 'text/plain', Buffer.from('notes'))

  await page.goto('/s/my-space/search')
  await field(page).fill('quill')

  const documents = section(page, 'Documents')
  await documents.getByRole('button', { name: /quill-photo\.png/ }).click()
  const viewer = page.getByRole('dialog', { name: 'quill-photo.png' })
  await expect(viewer).toBeVisible()
  await viewer.getByRole('button', { name: 'Close' }).click()
  await expect(viewer).toHaveCount(0)

  const notes = documents.getByRole('link', { name: /quill-notes\.txt/ })
  await expect(notes).toHaveAttribute('download', 'quill-notes.txt')
})

test('a section with more than twenty rows shows Show all and opens them all', async ({ page }) => {
  for (let i = 1; i <= 21; i++) {
    await apiPost(page, '/spaces/my-space/equipments', { name: `Zibble Show All ${String(i).padStart(2, '0')}` })
  }

  await page.goto('/s/my-space/search')
  await field(page).fill('zibble')

  const equipments = section(page, 'Equipment')
  await expect(equipments.locator('.list-row')).toHaveCount(20)
  const showAll = page.getByRole('button', { name: 'Show all 21' })
  await expect(showAll).toBeVisible()
  await showAll.click()
  await expect(equipments.locator('.list-row')).toHaveCount(21)
  await expect(showAll).toHaveCount(0)
})

test('a failed Show all keeps the results on screen', async ({ page, expectErrors }) => {
  for (let i = 1; i <= 21; i++) {
    await apiPost(page, '/spaces/my-space/equipments', { name: `Zindal Fail ${String(i).padStart(2, '0')}` })
  }

  await page.goto('/s/my-space/search')
  await field(page).fill('zindal')
  const equipments = section(page, 'Equipment')
  await expect(equipments.locator('.list-row')).toHaveCount(20)

  // The section's request fails: the results stay, the failed state of the
  // search itself does not replace them.
  expectErrors(failedRequest('/api/spaces/my-space/search', 'net::ERR_FAILED'))
  await page.route(/\/api\/spaces\/my-space\/search\?.*section=/, route => route.abort())
  const requestFailed = page.waitForEvent('requestfailed', r => r.url().includes('section='))
  await page.getByRole('button', { name: 'Show all 21' }).click()
  await requestFailed
  // One frame and one task: the page has rendered what the failure queued.
  await page.evaluate(() => new Promise<void>(resolve => {
    requestAnimationFrame(() => setTimeout(resolve, 0))
  }))

  await expect(equipments.locator('.list-row')).toHaveCount(20)
  await expect(page.getByText('Could not search. Try again.')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Show all 21' })).toBeVisible()
})

test('Show all clicked while newer words are pending is ignored', async ({ page }) => {
  for (let i = 1; i <= 21; i++) {
    await apiPost(page, '/spaces/my-space/equipments', { name: `Quorvel Old ${String(i).padStart(2, '0')}` })
    await apiPost(page, '/spaces/my-space/equipments', { name: `Brontix New ${String(i).padStart(2, '0')}` })
  }

  // The answer for the newer words is held: while it is pending, the results
  // on screen still answer the older ones.
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  let seen!: () => void
  const arrived = new Promise<void>(resolve => { seen = resolve })
  await page.route(/\/api\/spaces\/my-space\/search/, async route => {
    const url = new URL(route.request().url())
    if (url.searchParams.get('q') === 'brontix' && !url.searchParams.has('section')) {
      seen()
      await held
    }
    await route.continue()
  })
  let sectionRequests = 0
  page.on('request', r => { if (r.url().includes('section=')) sectionRequests += 1 })

  await page.goto('/s/my-space/search')
  await field(page).fill('quorvel')
  const equipments = section(page, 'Equipment')
  await expect(equipments.locator('.list-row')).toHaveCount(20)
  await expect(page.getByRole('button', { name: 'Show all 21' })).toBeVisible()

  // Newer words, their answer held: the older results stay on screen.
  await field(page).fill('brontix')
  await arrived

  // Show all now would fetch the newer words' rows into the older results.
  await page.getByRole('button', { name: 'Show all 21' }).click()

  // The click is ignored: no section request goes out while a newer search
  // is pending.
  const sawSection = await expect.poll(() => sectionRequests, { timeout: 3000 })
    .toBeGreaterThan(0).then(() => true, () => false)
  expect(sawSection).toBe(false)

  // When the newer answer lands, the results are its own first twenty.
  release()
  await expect(equipments.getByRole('link', { name: /Brontix New 01/ })).toBeVisible()
  await expect(equipments.locator('.list-row')).toHaveCount(20)
  await expect(page.getByRole('button', { name: 'Show all 21' })).toBeVisible()
})

test('the field stops the typing at the API limit of 100 characters', async ({ page }) => {
  await page.goto('/s/my-space/search')

  // One keystroke over the limit: the API answers 400 over 100 characters
  // (doc/gui/search.md, "API"), so the field must not let it be typed.
  await field(page).pressSequentially('a'.repeat(101))
  await expect(field(page)).toHaveValue('a'.repeat(100))
})

test('the page field is white with 14 px corners, as the prototype draws it', async ({ page }) => {
  await page.goto('/s/my-space/search')
  await expect(page.locator(':root')).toHaveAttribute('data-theme', 'light')

  const style = await field(page).evaluate(el => {
    const cs = getComputedStyle(el)
    return { background: cs.backgroundColor, radius: cs.borderTopLeftRadius }
  })
  expect(style.background).toBe('rgb(255, 255, 255)')
  expect(style.radius).toBe('14px')
})

test('nothing found says so, with the words', async ({ page }) => {
  await page.goto('/s/my-space/search')
  await field(page).fill('gaskett')

  await expect(page.getByText('Nothing found for \u201Cgaskett\u201D. Text inside PDFs and photos isn\'t searched.')).toBeVisible()
  await expect(page.locator('.search-page').getByRole('heading', { level: 2 })).toHaveCount(0)
})

test('a failed search says so, and Try again runs it again', async ({ page, expectErrors }) => {
  await apiPost(page, '/spaces/my-space/equipments', { name: 'Faille Test Engine' })
  await page.goto('/s/my-space/search')

  expectErrors(failedRequest('/api/spaces/my-space/search', 'net::ERR_FAILED'))
  await page.route(/\/api\/spaces\/my-space\/search/, route => route.abort())
  await field(page).fill('faille')

  await expect(page.getByText('Could not search. Try again.')).toBeVisible()
  const retry = page.getByRole('button', { name: 'Try again' })
  await expect(retry).toBeVisible()

  await page.unroute(/\/api\/spaces\/my-space\/search/)
  await retry.click()
  await expect(section(page, 'Equipment').getByRole('link', { name: /Faille Test Engine/ })).toBeVisible()
})

test('one character does not run a search yet', async ({ page }) => {
  let searches = 0
  page.on('request', request => {
    if (request.url().includes('/api/spaces/my-space/search')) searches += 1
  })
  // The clock makes the wait of the debounce deterministic: a search that
  // ran for one character would have fired within it.
  await page.clock.install()
  await page.goto('/s/my-space/search')

  await field(page).fill('h')
  await page.clock.runFor(1000)

  expect(searches).toBe(0)
  await expect(page).toHaveURL('/s/my-space/search?q=h')
  await expect(page.getByText(/Finds everything written in My space/)).toBeVisible()
  await expect(page.locator('.search-page').getByRole('heading', { level: 2 })).toHaveCount(0)
})

test('an out-of-service equipment and what belongs to it are found, marked', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Yarrow Old Dinghy', decommissioned_at: '2024-03-03' })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Yarrow Hull check', months_interval: 12 })

  await page.goto('/s/my-space/search')
  await field(page).fill('yarrow')

  await expect(section(page, 'Equipment').getByRole('link', { name: /Yarrow Old Dinghy/ }))
    .toContainText('Out of service since Mar 3, 2024')
  await expect(section(page, 'Tasks').getByRole('link', { name: /Yarrow Hull check/ }))
    .toContainText('Out of service since Mar 3, 2024')
})

test('a row whose name matches shows it once, highlighted in the title; a row found by another field keeps its passage line', async ({ page }) => {
  await apiPost(page, '/spaces/my-space/equipments', { name: 'Titlecase Hélice' })
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Descfind Engine' })
  await apiPost(page, '/spaces/my-space/tasks', {
    equipment_id: eq.id, name: 'Descfind Task', description: 'Uses helice oil', months_interval: 12,
  })

  await page.goto('/s/my-space/search')
  await field(page).fill('helice')

  // The name matched: the title carries the highlight, and the name is not
  // repeated on a passage line under it.
  const equipmentRow = section(page, 'Equipment').getByRole('link', { name: /Titlecase Hélice/ })
  await expect(equipmentRow.locator('.list-row__title')).toHaveText('Titlecase Hélice')
  await expect(equipmentRow.locator('.list-row__title').locator('mark')).toHaveText('Hélice')
  await expect(equipmentRow.locator('.list-row__subtitle')).toHaveCount(0)

  // Found by its description: the name stays plain, the passage line shows.
  const taskRow = section(page, 'Tasks').getByRole('link', { name: /Descfind Task/ })
  await expect(taskRow.locator('.list-row__title')).toHaveText('Descfind Task')
  await expect(taskRow.locator('.list-row__title').locator('mark')).toHaveCount(0)
  await expect(taskRow.locator('.list-row__subtitle').locator('mark')).toHaveText('helice')
})

test('a late Show all answer never mixes its rows into a newer search\'s results', async ({ page }) => {
  for (let i = 1; i <= 21; i++) {
    await apiPost(page, '/spaces/my-space/equipments', { name: `Latezib Row ${String(i).padStart(2, '0')}` })
    await apiPost(page, '/spaces/my-space/equipments', { name: `Latebron Row ${String(i).padStart(2, '0')}` })
  }

  // Nothing visible changes when the late answer is ignored, so the test
  // needs a sign that the page has read it: an init script wraps fetch and
  // marks <html> once per search answer whose JSON the page has read, after
  // three hops (a 0 ms timer, an animation frame, a posted message), one per
  // way a UI can schedule its re-render. The same pattern as
  // top-bar-search.spec.ts and manual-update-check.spec.ts.
  await page.addInitScript(attr => {
    const realFetch = window.fetch
    let handled = 0
    window.fetch = async (...args) => {
      const response = await realFetch(...args)
      const url = new URL(response.url, location.href)
      if (url.pathname === '/api/spaces/my-space/search') {
        const realJson = response.json.bind(response)
        response.json = async () => {
          const body = await realJson()
          setTimeout(() => requestAnimationFrame(() => {
            const channel = new MessageChannel()
            channel.port1.onmessage = () => {
              channel.port1.close()
              handled += 1
              document.documentElement.setAttribute(attr, String(handled))
            }
            channel.port2.postMessage(null)
          }))
          return body
        }
      }
      return response
    }
  }, SEARCH_HANDLED)

  // The Show all request is held until released; a superseded search is
  // aborted by the page, so Show all's is the answer that can land late.
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  let seen!: () => void
  const arrived = new Promise<void>(resolve => { seen = resolve })
  await page.route(/\/api\/spaces\/my-space\/search\?.*section=/, async route => {
    seen()
    await held
    await route.continue()
  })

  await page.goto('/s/my-space/search')
  await field(page).fill('latezib')
  const equipments = section(page, 'Equipment')
  await expect(equipments.locator('.list-row')).toHaveCount(20)

  // Show all fires and its answer is held.
  await page.getByRole('button', { name: 'Show all 21' }).click()
  await arrived

  // Newer words: their answer lands and shows their own first twenty.
  await field(page).fill('latebron')
  await expect(equipments.getByRole('link', { name: /Latebron Row 01/ })).toBeVisible()
  await expect(equipments.locator('.list-row')).toHaveCount(20)

  // The held answer lands late, answering the older words: it must not mix
  // its rows into the newer results. Three answers read so far: the first
  // search, the newer search, and this one.
  release()
  await expect(page.locator(':root')).toHaveAttribute(SEARCH_HANDLED, '3')
  await expect(equipments.locator('.list-row')).toHaveCount(20)
  await expect(equipments.getByRole('link', { name: /Latezib Row/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Show all 21' })).toBeVisible()
})
