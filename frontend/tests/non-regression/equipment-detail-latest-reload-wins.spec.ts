import { API, apiPost, expect, test, type Page } from '../fixtures'

/**
 * Bug: on Equipment detail, two reloads can overlap, and the older one's
 * response could land last and bring back what the newer one had removed: a
 * deleted task, or a deleted document, stayed on screen until the next page
 * load. Only the latest reload may set what the page shows.
 * Issue: #196
 * Fixed in: 6ee1e1b
 */

// Set on <html> to the number of `path` responses the page has read, and
// has handled.
const READ = 'data-reloads-read'
const HANDLED = 'data-reloads-handled'

// Nothing visible changes when the late response is ignored, so the test
// needs a sign that the page has handled it. An init script wraps fetch; each
// time the page has read a `path` response's JSON, it sets READ at once, and
// HANDLED to the same count after three hops (a 0 ms timer, an animation
// frame, then a posted message), so HANDLED comes after the re-render that
// JSON queued. See
// manual-update-check.spec.ts, "a slow page-load status…", for why three
// hops, and what they do not cover.
async function markHandled(page: Page, path: string) {
  await page.addInitScript(({ readAttr, attr, path }) => {
    let read = 0
    let handled = 0
    const realFetch = window.fetch
    window.fetch = async (...args) => {
      const response = await realFetch(...args)
      if (new URL(response.url, location.href).pathname === path) {
        const realJson = response.json.bind(response)
        response.json = async () => {
          const body = await realJson()
          read += 1
          document.documentElement.setAttribute(readAttr, String(read))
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
  }, { readAttr: READ, attr: HANDLED, path })
}

// Holds back the response to the next GET of `glob`: the server answers it at
// once, so its body is what the server held then, but the page gets it only
// once release() is called. `answered` resolves when the server has answered.
async function holdNextGet(page: Page, glob: string) {
  let release!: () => void
  const released = new Promise<void>(resolve => { release = resolve })
  let markAnswered!: () => void
  const answered = new Promise<void>(resolve => { markAnswered = resolve })
  let held = false
  await page.route(glob, async route => {
    if (held || route.request().method() !== 'GET') return route.fallback()
    held = true
    const response = await route.fetch()
    markAnswered()
    await released
    await route.fulfill({ response })
  })
  return { answered, release }
}

// Releases the held response, and waits until the page has handled it. The
// held response is not read before it is released, so once every response
// read so far is handled, the next one handled is the held one.
async function releaseAndWait(page: Page, release: () => void) {
  const root = page.locator(':root')
  const read = Number(await root.getAttribute(READ))
  await expect(root).toHaveAttribute(HANDLED, String(read))
  release()
  await expect(root).toHaveAttribute(HANDLED, String(read + 1))
}

test('a task deleted while an older reload is still loading does not come back when that reload lands', async ({ page }) => {
  const eq = await apiPost(page, '/equipments', { name: 'Latest Reload Gearbox' })
  await apiPost(page, '/tasks', { equipment_id: eq.id, name: 'Latest Reload Alpha', months_interval: 12 })
  await apiPost(page, '/tasks', { equipment_id: eq.id, name: 'Latest Reload Beta', months_interval: 12 })
  const tasksPath = `/api/equipments/${eq.id}/tasks`
  await markHandled(page, tasksPath)

  await page.goto(`/equipments/${eq.id}`)
  const alpha = page.locator('.task-row').filter({ hasText: 'Latest Reload Alpha' })
  const beta = page.locator('.task-row').filter({ hasText: 'Latest Reload Beta' })
  await expect(alpha).toBeVisible()
  await expect(beta).toBeVisible()

  // Edit Alpha: the reload after the save gets Alpha2 and Beta, held back.
  const hold = await holdNextGet(page, `**${tasksPath}`)
  await alpha.getByRole('button', { name: 'Edit' }).click()
  const modal = page.locator('.modal')
  await modal.getByPlaceholder('e.g. Oil change').fill('Latest Reload Alpha2')
  await modal.getByRole('button', { name: 'Save' }).click()
  await expect(modal).toBeHidden()
  await hold.answered

  // Delete Beta: its reload lands first and shows Alpha2 only.
  await beta.getByRole('button', { name: 'Del' }).click()
  await modal.getByRole('button', { name: 'Delete' }).click()
  await expect(modal).toBeHidden()
  await expect(page.locator('.task-row').filter({ hasText: 'Latest Reload Alpha2' })).toBeVisible()
  await expect(beta).toHaveCount(0)

  // The edit's reload lands last, with Beta in it: the page must ignore it.
  await releaseAndWait(page, hold.release)
  await expect(page.locator('.task-row').filter({ hasText: 'Latest Reload Alpha2' })).toBeVisible()
  await expect(beta).toHaveCount(0)
})

test('a document deleted while an older reload is still loading does not come back when that reload lands', async ({ page }) => {
  const eq = await apiPost(page, '/equipments', { name: 'Latest Reload Liferaft' })
  for (const name of ['latest-reload-a.pdf', 'latest-reload-b.pdf']) {
    const upload = await page.request.post(`${API}/equipments/${eq.id}/files`, {
      multipart: { file: { name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 ' + name) } },
    })
    expect(upload.ok(), await upload.text()).toBeTruthy()
  }
  const filesPath = `/api/equipments/${eq.id}/files`
  await markHandled(page, filesPath)

  await page.goto(`/equipments/${eq.id}/documents`)
  const docA = page.locator('.doc-row').filter({ hasText: 'latest-reload-a.pdf' })
  const docB = page.locator('.doc-row').filter({ hasText: 'latest-reload-b.pdf' })
  await expect(docA).toBeVisible()
  await expect(docB).toBeVisible()

  // Delete A: the reload after it gets B, held back.
  const hold = await holdNextGet(page, `**${filesPath}`)
  const modal = page.locator('.modal')
  await docA.getByRole('button', { name: 'Delete' }).click()
  await modal.getByRole('button', { name: 'Delete' }).click()
  await expect(modal).toBeHidden()
  await hold.answered

  // Delete B: its reload lands first and shows no document.
  await docB.getByRole('button', { name: 'Delete' }).click()
  await modal.getByRole('button', { name: 'Delete' }).click()
  await expect(modal).toBeHidden()
  await expect(page.getByText('No documents attached.')).toBeVisible()

  // A's reload lands last, with B in it: the page must ignore it.
  await releaseAndWait(page, hold.release)
  await expect(page.getByText('No documents attached.')).toBeVisible()
  await expect(docB).toHaveCount(0)
})
