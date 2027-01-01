import { API, apiPost, expect, failedRequest, test } from '../fixtures'
import type { Page } from '../fixtures'

/**
 * Flow, not a bug: the search box of the top bar (doc/gui/search.md, "Where
 * it is" and "Results"; doc/gui/navigation.md, "Navigation pattern
 * (responsive)") — the results in a panel under the box while typing, Enter
 * opening them on the Search page, the `/` key moving the focus to the box,
 * and a late answer never replacing the results of a newer search.
 * Issue: #326, slice 2.
 *
 * Runs only in the `chromium` project: the top bar shows from 1024 px up,
 * and narrower viewports get the bottom tabs, whose Search tab
 * `mobile-tab-bar.spec.ts` pins.
 */

/** The top bar's search box. */
function box(page: Page) {
  return page.locator('.navbar-desktop').getByLabel('Search', { exact: true })
}

/** The panel of results under the box. */
function panel(page: Page) {
  return page.locator('.navbar__search-panel')
}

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

test('typing shows the results in a panel under the box, without leaving the page', async ({ page }) => {
  await apiPost(page, '/spaces/my-space/equipments', { name: 'Topbar Panel Wobble Hélice' })
  await page.goto('/s/my-space/')

  await box(page).fill('helice')

  // The words stay in the box: the address does not move while typing.
  await expect(page).toHaveURL('/s/my-space/')
  const p = panel(page)
  await expect(p).toBeVisible()
  // Capitals and accents do not matter, and the matched words are highlighted.
  const row = p.getByRole('link', { name: /Topbar Panel Wobble Hélice/ })
  await expect(row).toBeVisible()
  await expect(row.locator('mark')).toHaveText('Hélice')

  // The panel hangs under the box, not over it.
  const under = await page.evaluate(() => {
    const b = document.querySelector('.navbar__search-field')!.getBoundingClientRect()
    const p = document.querySelector('.navbar__search-panel')!.getBoundingClientRect()
    return p.top >= b.bottom - 1
  })
  expect(under).toBe(true)

  // The panel closes when the box loses the focus.
  await page.getByRole('heading', { level: 1 }).click()
  await expect(panel(page)).toHaveCount(0)
})

test('one character does not run a search yet', async ({ page }) => {
  let searches = 0
  page.on('request', request => {
    if (request.url().includes('/api/spaces/my-space/search')) searches += 1
  })
  // The clock makes the wait of the debounce deterministic: a search that
  // ran for one character would have fired within it.
  await page.clock.install()
  await page.goto('/s/my-space/')

  await box(page).fill('h')
  await page.clock.runFor(1000)

  expect(searches).toBe(0)
  await expect(panel(page)).toHaveCount(0)
})

test('Enter opens the results on the page, and Back from a result returns to them', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Topbar Enter Hélice' })
  await page.goto('/s/my-space/')

  await box(page).fill('helice')
  await box(page).press('Enter')

  // The words stand in the page's address, so Back returns to the results.
  await page.waitForURL('/s/my-space/search?q=helice')
  const row = page.locator('.search-page').getByRole('link', { name: /Topbar Enter Hélice/ })
  await expect(row).toBeVisible()

  await row.click()
  await page.waitForURL(`/s/my-space/equipments/${eq.id}`)
  await page.goBack()
  await page.waitForURL('/s/my-space/search?q=helice')
  await expect(page.locator('.search-page').getByRole('link', { name: /Topbar Enter Hélice/ })).toBeVisible()
})

test('Enter with fewer than two characters does not leave the page', async ({ page }) => {
  await page.goto('/s/my-space/')

  await box(page).fill('h')
  await box(page).press('Enter')

  // A sign the page is still the same one, alive: typing on answers in the
  // panel, and a navigation Enter may have started would have committed
  // during it.
  await box(page).fill('he')
  await expect(panel(page)).toBeVisible()
  await expect(page).toHaveURL('/s/my-space/')
})

test('the `/` key moves the focus to the box, except while typing in a field', async ({ page }) => {
  await page.goto('/s/my-space/')
  await expect(box(page)).not.toBeFocused()

  await page.keyboard.press('/')
  await expect(box(page)).toBeFocused()

  // In a field, `/` types into it instead of moving the focus.
  await page.goto('/s/my-space/search')
  const pageField = page.locator('.search-page').getByLabel('Search', { exact: true })
  await expect(pageField).toBeFocused()
  await page.keyboard.press('/')
  await expect(pageField).toHaveValue('/')
  await expect(pageField).toBeFocused()
  await expect(box(page)).not.toBeFocused()
})

test('the `/` key leaves the focus alone while a dialog is open', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Slash Viewer Engine' })
  await uploadDocument(page, eq.id, 'slash-viewer.png', 'image/png', PNG)
  await page.goto('/s/my-space/')

  // A dialog opens from the panel: the document viewer.
  await box(page).fill('slash')
  await panel(page).getByRole('button', { name: /slash-viewer\.png/ }).click()
  const viewer = page.getByRole('dialog', { name: 'slash-viewer.png' })
  await expect(viewer).toBeVisible()

  // A dialog keeps its keys: `/` must not move the focus out of it.
  await page.keyboard.press('/')
  await expect(box(page)).not.toBeFocused()

  // Once the dialog is closed, the shortcut works again.
  await viewer.getByRole('button', { name: 'Close' }).click()
  await expect(viewer).toHaveCount(0)
  await page.keyboard.press('/')
  await expect(box(page)).toBeFocused()
})

test('a section with more than twenty rows shows Show all N in the panel, which opens the Search page', async ({ page, expectErrors }) => {
  for (let i = 1; i <= 21; i++) {
    await apiPost(page, '/spaces/my-space/equipments', { name: `Pibble Panel ${String(i).padStart(2, '0')}` })
  }
  await page.goto('/s/my-space/')
  await box(page).fill('pibble')

  // The panel shows the first twenty and the total, as a link to the page.
  const p = panel(page)
  await expect(p.locator('.list-row')).toHaveCount(20)
  const showAll = p.getByRole('link', { name: 'Show all 21' })
  await expect(showAll).toBeVisible()
  await expect(showAll).toHaveAttribute('href', '/s/my-space/search?q=pibble')
  await showAll.click()
  await page.waitForURL('/s/my-space/search?q=pibble')

  // On the Search page the section still shows its first twenty, and a failed
  // Show all there keeps them: the flow that starts from the panel.
  const rows = page.locator('.search-page').locator('.list-row')
  await expect(rows).toHaveCount(20)
  expectErrors(failedRequest('/api/spaces/my-space/search', 'net::ERR_FAILED'))
  await page.route(/\/api\/spaces\/my-space\/search\?.*section=/, route => route.abort())
  const requestFailed = page.waitForEvent('requestfailed', r => r.url().includes('section='))
  await page.getByRole('button', { name: 'Show all 21' }).click()
  await requestFailed
  // One frame and one task: the page has rendered what the failure queued.
  await page.evaluate(() => new Promise<void>(resolve => {
    requestAnimationFrame(() => setTimeout(resolve, 0))
  }))
  await expect(rows).toHaveCount(20)
  await expect(page.getByText('Could not search. Try again.')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Show all 21' })).toBeVisible()
})

test('a failed search in the panel says so, and Try again runs it again', async ({ page, expectErrors }) => {
  await apiPost(page, '/spaces/my-space/equipments', { name: 'Retrypanel Engine' })
  await page.goto('/s/my-space/')

  expectErrors(failedRequest('/api/spaces/my-space/search', 'net::ERR_FAILED'))
  await page.route(/\/api\/spaces\/my-space\/search/, route => route.abort())
  await box(page).fill('retrypanel')

  const p = panel(page)
  await expect(p).toContainText('Could not search. Try again.')
  const retry = p.getByRole('button', { name: 'Try again' })
  await expect(retry).toBeVisible()

  await page.unroute(/\/api\/spaces\/my-space\/search/)
  await retry.click()
  await expect(p.getByRole('link', { name: /Retrypanel Engine/ })).toBeVisible()
})

test('the box stops the typing at the API limit of 100 characters', async ({ page }) => {
  await page.goto('/s/my-space/')

  // One keystroke over the limit: the API answers 400 over 100 characters
  // (doc/gui/search.md, "API"), so the field must not let it be typed.
  await box(page).pressSequentially('a'.repeat(101))
  await expect(box(page)).toHaveValue('a'.repeat(100))
})

test('the box fills the bar between the links and the Log work button', async ({ page }) => {
  await page.goto('/s/my-space/')
  await expect(box(page)).toBeVisible()
  await expect(page.locator('.navbar__links a[href="/s/my-space/log"]')).toBeVisible()

  const layout = await page.evaluate(() => {
    const field = document.querySelector('.navbar__search-field')!.getBoundingClientRect()
    const links = [...document.querySelectorAll('.navbar__link')].map(a => a.getBoundingClientRect())
    const last = links[links.length - 1]
    // The Log work button by its address, not by a class (NavBar.tsx).
    const log = document.querySelector('.navbar__links a[href="/s/my-space/log"]')!.getBoundingClientRect()
    return { before: field.left - last.right, after: log.left - field.right, width: field.width }
  })
  // As the approved prototype draws the bar: the box takes the free space
  // instead of a fixed width, with the bar's 14 px gap on both sides.
  expect(layout.before).toBeGreaterThanOrEqual(12)
  expect(layout.before).toBeLessThanOrEqual(16)
  expect(layout.after).toBeGreaterThanOrEqual(12)
  expect(layout.after).toBeLessThanOrEqual(16)
  expect(layout.width).toBeGreaterThan(400)

  // The placeholder is not cut.
  const fits = await page.evaluate(async () => {
    await document.fonts.ready
    const i = document.querySelector('.navbar__search-field') as HTMLInputElement
    const cs = getComputedStyle(i)
    const ctx = document.createElement('canvas').getContext('2d')!
    ctx.font = cs.font
    const available = i.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
    return ctx.measureText(i.placeholder ?? '').width <= available
  })
  expect(fits).toBe(true)
})

test('a click inside the panel does not close it under the click', async ({ page }) => {
  await page.goto('/s/my-space/')
  await box(page).fill('zzqxv')
  const p = panel(page)
  const nothing = p.getByText('Nothing found for \u201Czzqxv\u201D')
  await expect(nothing).toBeVisible()

  // A mousedown on the panel's own text blurs the box with relatedTarget
  // null (Safari does this on every mousedown, which is how a click on a
  // result lost its panel there): the panel must not unmount under the click.
  await nothing.click()
  await expect(p).toBeVisible()
  await expect(box(page)).toBeFocused()
})

// Set on <html> once the page has read a search answer's JSON, and when a
// search request is aborted (see below).
const SEARCH_HANDLED = 'data-search-handled'
const SEARCH_ABORTED = 'data-search-aborted'

test('a superseded search is aborted, so its late answer never replaces the newer results', async ({ page }) => {
  await apiPost(page, '/spaces/my-space/equipments', { name: 'Topbar Late Hélice' })

  // Nothing visible shows that a superseded search was cancelled or that a
  // late answer was ignored, so the test needs signs the page gives itself.
  // An init script wraps fetch: it marks <html> when a search request
  // rejects with an AbortError, and once per search answer whose JSON the
  // page has read, after three hops, one per way a UI can schedule its
  // re-render (a 0 ms timer after the microtasks, an animation frame, a
  // posted message): the mark comes after the render the answer queued. The
  // same pattern as manual-update-check.spec.ts.
  await page.addInitScript(({ handledAttr, abortedAttr }) => {
    const realFetch = window.fetch
    let handled = 0
    window.fetch = async (...args) => {
      try {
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
                document.documentElement.setAttribute(handledAttr, String(handled))
              }
              channel.port2.postMessage(null)
            }))
            return body
          }
        }
        return response
      } catch (err) {
        const url = typeof args[0] === 'string' ? args[0] : args[0] instanceof Request ? args[0].url : ''
        if (url.includes('/api/spaces/my-space/search') && err instanceof Error && err.name === 'AbortError') {
          document.documentElement.setAttribute(abortedAttr, '1')
        }
        throw err
      }
    }
  }, { handledAttr: SEARCH_HANDLED, abortedAttr: SEARCH_ABORTED })

  // The first search's request is held until released; every later one goes
  // to the real server.
  let releaseFirst!: () => void
  const firstHeld = new Promise<void>(resolve => { releaseFirst = resolve })
  let firstSeen!: () => void
  const firstArrived = new Promise<void>(resolve => { firstSeen = resolve })
  let firstDone!: () => void
  const firstReleased = new Promise<void>(resolve => { firstDone = resolve })
  let count = 0
  await page.route(/\/api\/spaces\/my-space\/search/, async route => {
    count += 1
    if (count === 1) {
      firstSeen()
      await firstHeld
      // The request was aborted while held: continuing it answers no one.
      await route.continue().catch(() => {})
      firstDone()
      return
    }
    await route.continue()
  })

  await page.goto('/s/my-space/')

  // The first search fires and its request is held.
  await box(page).fill('helice')
  await firstArrived

  // Newer words while the first request is still held: the superseded search
  // is aborted, and the newer words' results show.
  await box(page).fill('zzqxv')
  await expect(page.locator(':root')).toHaveAttribute(SEARCH_ABORTED, '1')
  await expect(panel(page)).toContainText('Nothing found for \u201Czzqxv\u201D')
  await expect(page.locator(':root')).toHaveAttribute(SEARCH_HANDLED, '1')

  // The held request is released late: its answer cannot land, the fetch was
  // aborted, so the newer results stay and no second answer is ever read.
  releaseFirst()
  await firstReleased
  // One frame and one task: the page has rendered what the release queued.
  await page.evaluate(() => new Promise<void>(resolve => {
    requestAnimationFrame(() => setTimeout(resolve, 0))
  }))
  await expect(page.locator(':root')).toHaveAttribute(SEARCH_HANDLED, '1')
  await expect(panel(page)).toContainText('Nothing found for \u201Czzqxv\u201D')
  await expect(panel(page)).not.toContainText('Topbar Late Hélice')
})
