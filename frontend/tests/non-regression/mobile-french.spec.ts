import { API, apiPost, expect, test, type Page } from '../fixtures'

/**
 * Flow, not a bug: in French and Spanish, whose texts run longer than the
 * English ones, nothing is cut off, overflows or breaks inside a word on a
 * phone, on the main screens (doc/localisation.md).
 * Issues: #395, #396
 *
 * Runs only in the `mobile` project (playwright.config.ts).
 */

/** What does not fit on the page as shown. */
function misfits(page: Page) {
  return page.evaluate(() => {
    const found: string[] = []
    const width = document.documentElement.clientWidth
    if (document.documentElement.scrollWidth > width) {
      found.push(`the page scrolls sideways: ${document.documentElement.scrollWidth} > ${width}`)
    }
    const shown = (el: Element) => el.checkVisibility({ visibilityProperty: true }) && el.getBoundingClientRect().width > 2
    const canvas = document.createElement('canvas').getContext('2d')!
    const scrolls = (el: Element | null): boolean => el !== null
      && (['auto', 'scroll'].includes(getComputedStyle(el).overflowX) || scrolls(el.parentElement))
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('body *'))) {
      if (!shown(el) || el.closest('.visually-hidden')) continue
      const style = getComputedStyle(el)
      const texts = Array.from(el.childNodes).filter(n => n.nodeType === Node.TEXT_NODE && n.textContent!.trim() !== '')
      const name = `${el.tagName.toLowerCase()}.${el.getAttribute('class') ?? ''} "${(el.textContent ?? '').trim().slice(0, 60)}"`
      if (el instanceof HTMLInputElement && el.placeholder) {
        canvas.font = style.font
        const needed = canvas.measureText(el.placeholder).width
        const room = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
        if (needed > room + 1) found.push(`placeholder cut off: "${el.placeholder}" ${Math.round(needed)} > ${Math.round(room)}`)
      }
      if (texts.length === 0 || el.tagName === 'OPTION') continue
      if (style.display !== 'inline' && !el.matches('.equipment-group__name') && el.scrollWidth > el.clientWidth + 1) found.push(`overflows: ${name}`)
      for (const node of texts) {
        for (const word of node.textContent!.matchAll(/[^\s\-/'’]+/g)) {
          const range = document.createRange()
          range.setStart(node, word.index)
          range.setEnd(node, word.index + word[0].length)
          const rects = Array.from(range.getClientRects()).filter(r => r.width > 0)
          if (new Set(rects.map(r => Math.round(r.top))).size > 1) found.push(`word broken: "${word[0]}" in ${name}`)
          if (!scrolls(el) && rects.some(r => r.left < -1 || r.right > width + 1)) found.push(`off screen: "${word[0]}" in ${name}`)
        }
      }
    }
    const labels = Array.from(document.querySelectorAll('.tabbar__label')).filter(shown).map(el => {
      const range = document.createRange()
      range.selectNodeContents(el)
      return range.getBoundingClientRect()
    })
    for (let i = 1; i < labels.length; i++) {
      if (labels[i].left - labels[i - 1].right < 1) found.push(`tab labels ${i} and ${i + 1} touch`)
    }
    return found
  })
}

const languages = [
  { name: 'French', code: 'fr', boat: 'Voilier', aside: 'Mettre de côté', next: /^Continuer/, save: /^Enregistrer \d/ },
  { name: 'Spanish', code: 'es', boat: 'Velero', aside: 'Apartar', next: /^Continuar/, save: /^Guardar \d/ },
]

for (const { name, code, boat, aside: setAside, next, save } of languages) for (const width of [360, 412]) {
  test.describe(`in ${name} on a ${width} px phone`, () => {
    test.use({ viewport: { width, height: 800 } })

    test('nothing is cut off or overflows on the main screens', async ({ page }) => {
      await page.addInitScript(([language, region]) => {
        localStorage.setItem('openmaintenance:locale:language', language)
        localStorage.setItem('openmaintenance:locale:region', region)
      }, [code, code.toUpperCase()])
      const equipment = await apiPost(page, '/spaces/my-space/equipments', { name: `${boat} ${width}`, commissioned_at: '2020-01-01', tracks_hours: true, hours: 1612 })
      const task = (data: Record<string, unknown>) => apiPost(page, '/spaces/my-space/tasks', { equipment_id: equipment.id, ...data })
      const late = await task({ name: 'Engine oil and filter change', months_interval: 12, hours_interval: 250 })
      await task({ name: 'Impeller', hours_interval: 500 })
      const aside = await task({ name: 'Rigging inspection', months_interval: 12 })
      const res = await page.request.put(`${API}/tasks/${aside.id}/set-aside`, { data: { reason: 'professional' } })
      expect(res.ok(), await res.text()).toBeTruthy()
      const inSixWeeks = new Date(Date.now() + 42 * 86_400_000).toISOString().slice(0, 10)
      const waiting = await task({ name: 'Antifouling', months_interval: 12 })
      const returns = await page.request.put(`${API}/tasks/${waiting.id}/set-aside`, { data: { reason: 'moment', until: inSixWeeks } })
      expect(returns.ok(), await returns.text()).toBeTruthy()

      const check = async (screen: string) => {
        await expect.soft(page.locator('main h1, main h2, [role="dialog"] h2').first(), screen).toBeVisible()
        await page.evaluate(() => document.fonts.ready)
        await expect.soft.poll(() => misfits(page), { message: screen, timeout: 2_000 }).toEqual([])
      }

      const space = '/s/my-space'
      for (const path of [
        `${space}/`,
        `${space}/equipments`,
        `${space}/equipments/${equipment.id}`,
        `${space}/equipments/${equipment.id}/report`,
        `${space}/tasks/${late.id}`,
        `${space}/tasks/${aside.id}`,
        `${space}/set-aside`,
        `${space}/history`,
        `${space}/search?q=oil`,
        `${space}/log`,
        '/settings',
      ]) {
        await page.goto(path)
        await page.waitForLoadState('networkidle')
        await check(path)
      }

      await page.goto(`${space}/tasks/${late.id}`)
      await page.getByRole('button', { name: setAside, exact: true }).click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await check('set aside dialog')

      await page.goto(`${space}/log`)
      await page.locator('.log-work__task').filter({ hasText: 'Engine oil and filter change' }).filter({ hasText: `${boat} ${width}` }).getByRole('checkbox').check()
      await page.getByRole('button', { name: next }).click()
      await check('log work, step 2')
      await page.getByRole('button', { name: save }).click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await check('log work, result')
    })
  })
}
