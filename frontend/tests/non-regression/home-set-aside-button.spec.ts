import { apiPost, expect, test } from '../fixtures'

/**
 * Bug: against the approved prototype, Home's Do next cards drew Set aside
 * as a tinted button where the prototype draws it text-only (its .b.t rule;
 * doc/gui/dashboard.md, "Do next", names the button but not its style).
 * Issue: #357, review.
 */
test('Home cards draw Set aside as a text button, not a tinted one', async ({ page }) => {
  // One overdue task, so Do next shows a card. The button's look is the same
  // on every card, so the first card proves it, whoever's task it holds —
  // the grid shows only the three most urgent, and other specs' older tasks
  // can outrank this one.
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Text Button Boat' })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Text Button Oil', kind: 'expiry', current_expiry_date: '2020-01-01' })

  await page.goto('/s/my-space/')
  const button = page.locator('.do-next__grid').locator('.card').first().getByRole('button', { name: 'Set aside' })
  await expect(button).toBeVisible()
  // The prototype's .b.t: no background of its own.
  await expect(button).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
})
