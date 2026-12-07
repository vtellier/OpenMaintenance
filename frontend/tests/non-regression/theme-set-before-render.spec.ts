import { expect, test } from '../fixtures'

/**
 * Flow, not a bug: the stored theme is on <html> before React renders and
 * before the body is parsed, so there is no flash, and it is set by the
 * external /theme.js, not an inline script (doc/server.md, "Security headers",
 * "No inline script").
 * Issue: #230
 */
for (const theme of ['light', 'dark'] as const) {
  test(`a stored ${theme} theme is on the page before React renders`, async ({ page }) => {
    await page.addInitScript(stored => {
      localStorage.setItem('openmaintenance:theme', stored)
      // The theme the page has when its body starts: a script that waits
      // (defer, async) would leave it unset here.
      const w = window as unknown as { themeAtBody?: string | null }
      new MutationObserver((_records, observer) => {
        if (!document.getElementById('app')) return
        w.themeAtBody = document.documentElement.getAttribute('data-theme')
        observer.disconnect()
      }).observe(document, { childList: true, subtree: true })
    }, theme)

    // The app's bundle loads empty (the entry module of the dev server, the
    // built assets of the binary), so React never renders: only /theme.js can
    // set the theme.
    await page.route('**/*', route => {
      const { pathname } = new URL(route.request().url())
      if (pathname !== '/src/entry-client.tsx' && !pathname.startsWith('/assets/')) return route.fallback()
      // Empty, and typed as what the built page links: a stylesheet answered as
      // script would be refused.
      return route.fulfill({ contentType: pathname.endsWith('.css') ? 'text/css' : 'text/javascript', body: '' })
    })

    const themeScript = page.waitForResponse(r => new URL(r.url()).pathname === '/theme.js')
    await page.goto('/')

    const response = await themeScript
    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toMatch(/javascript/)
    await expect(page.locator(':root')).toHaveAttribute('data-theme', theme)
    expect(await page.evaluate(() => (window as unknown as { themeAtBody?: string | null }).themeAtBody)).toBe(theme)
  })
}
