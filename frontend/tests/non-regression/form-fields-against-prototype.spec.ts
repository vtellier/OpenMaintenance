import { expect, test } from '../fixtures'
import type { Locator } from '@playwright/test'

/**
 * Bug: against the approved prototype, the fields of History and Log work
 * were tinted (--card), with 8 px corners and 13 px labels, where the
 * prototype draws them white (--bg) with 14 px corners, 15 px semibold
 * labels and 16 px text (its .f rule; doc/gui/design.md, "Type, shape and
 * pictures"); and on a phone Log work's "One-off repair" and "On" stacked
 * instead of sitting side by side (the prototype's .g2 keeps two columns).
 * Issue: #357, review.
 */

/** A field looks like the prototype's: white, 14 px corners, 16 px text. */
async function expectPrototypeField(field: Locator, what: string) {
  await expect(field).toBeVisible()
  const look = await field.evaluate(el => {
    const cs = getComputedStyle(el)
    return { background: cs.backgroundColor, radius: cs.borderRadius, fontSize: cs.fontSize }
  })
  expect(look.background, `${what} background`).toBe('rgb(255, 255, 255)')
  expect(look.radius, `${what} corners`).toBe('14px')
  expect(look.fontSize, `${what} text`).toBe('16px')
}

test("on a computer the History fields look like the prototype's", async ({ page }) => {
  await page.goto('/s/my-space/history')
  await expectPrototypeField(page.getByLabel('Equipment', { exact: true }), 'the equipment filter')
  await expectPrototypeField(page.getByLabel('From', { exact: true }), 'From')
  await expectPrototypeField(page.getByLabel('To', { exact: true }), 'To')
  // The label above takes the prototype's 15 px semibold.
  await expect(page.locator('label[for="history-from"]')).toHaveCSS('font-size', '15px')
  await expect(page.locator('label[for="history-from"]')).toHaveCSS('font-weight', '600')
})

test("on a computer the Log work fields look like the prototype's", async ({ page }) => {
  await page.goto('/s/my-space/log')
  await expectPrototypeField(page.getByLabel('Filter tasks'), 'the filter')
  await expectPrototypeField(page.getByLabel('One-off repair', { exact: true }), 'One-off repair')
  await expectPrototypeField(page.getByLabel('On', { exact: true }), 'On')
  await expect(page.locator('label[for="log-work-one-off"]')).toHaveCSS('font-size', '15px')
  await expect(page.locator('label[for="log-work-one-off"]')).toHaveCSS('font-weight', '600')
})

test.describe('on a 412 px wide phone', () => {
  test.use({ viewport: { width: 412, height: 915 } })

  test('Log work keeps One-off repair and On side by side', async ({ page }) => {
    await page.goto('/s/my-space/log')
    const oneOff = page.getByLabel('One-off repair', { exact: true })
    const on = page.getByLabel('On', { exact: true })
    await expect(oneOff).toBeVisible()
    await expect(on).toBeVisible()
    const a = await oneOff.boundingBox()
    const b = await on.boundingBox()
    expect(a).not.toBeNull()
    expect(b).not.toBeNull()
    expect(Math.abs(a!.y - b!.y), 'One-off repair and On on one row').toBeLessThanOrEqual(2)
  })
})
