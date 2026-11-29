import { expect, type Page } from './fixtures'

/**
 * Helpers for the specs that hold one reload's response back while a newer
 * reload lands ("latest reload wins": #196, #214).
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
export async function markHandled(page: Page, path: string) {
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
export async function holdNextGet(page: Page, glob: string) {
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
export async function releaseAndWait(page: Page, release: () => void) {
  const root = page.locator(':root')
  const read = Number(await root.getAttribute(READ))
  await expect(root).toHaveAttribute(HANDLED, String(read))
  release()
  await expect(root).toHaveAttribute(HANDLED, String(read + 1))
}
