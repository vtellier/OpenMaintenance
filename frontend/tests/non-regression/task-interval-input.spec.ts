import { apiPost, expect, test } from '../fixtures'

/**
 * Bug: the Task form's interval fields saved a value other than the one typed:
 * a decimal was truncated (1.5 saved 1), and a negative was held while the
 * field showed empty, so a valid interval beside it saved alone.
 * An interval is a whole number of 1 or more (doc/gui/tasks.md, "Task form"):
 * anything else stays in the field, with a message, and Save stays disabled.
 * Issue: #195
 * Fixed in: open
 */
test('an interval that is not a whole number of 1 or more is refused, never rounded or dropped', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Interval Input Engine', tracks_hours: true, hours: 10 })
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'New task in the program' })
  await modal.getByPlaceholder('e.g. Oil change').fill('Interval Input Task')
  const hours = modal.getByPlaceholder('e.g. 100')
  const months = modal.getByPlaceholder('e.g. 6')
  const save = modal.getByRole('button', { name: 'Save' })
  const refused = modal.getByText('A whole number, 1 or more.')

  // Typed key by key, as a user does: each keystroke goes through the form.
  await months.pressSequentially('1.5')
  await expect(months).toHaveValue('1.5')
  await expect(refused).toHaveCount(1)
  await expect(save).toBeDisabled()
  // The message is the field's own: a screen reader announces it with it.
  await expect(modal.getByLabel('Every, in months')).toHaveAttribute('aria-invalid', 'true')
  await expect(modal.getByLabel('Every, in months')).toHaveAccessibleDescription('A whole number, 1 or more.')

  await months.clear()
  await hours.pressSequentially('-3')
  await expect(hours).toHaveValue('-3')
  await expect(refused).toHaveCount(1)
  await expect(save).toBeDisabled()
  await expect(modal.getByLabel('Or every, in hours')).toHaveAccessibleDescription('A whole number, 1 or more.')
  await expect(months).not.toHaveAttribute('aria-invalid')

  // A valid interval beside a refused one does not save it alone.
  await hours.clear()
  await hours.pressSequentially('7')
  await months.pressSequentially('-3')
  await expect(months).toHaveValue('-3')
  await expect(refused).toHaveCount(1)
  await expect(save).toBeDisabled()

  await months.clear()
  await months.pressSequentially('0')
  await expect(months).toHaveValue('0')
  await expect(refused).toHaveCount(1)
  await expect(save).toBeDisabled()

  // The field keeps every key typed: a number input handed back "1.0" or
  // "-0" as text was rewritten to "1" or "0" before the next key, so 1.05
  // saved 15 and -05 saved 5.
  await months.clear()
  await hours.clear()
  for (const field of [hours, months]) {
    for (const typed of ['1.05', '-05', '3.0']) {
      await field.pressSequentially(typed)
      await expect(field).toHaveValue(typed)
      await expect(refused).toHaveCount(1)
      await expect(save).toBeDisabled()
      await field.clear()
    }
  }

  // A leading zero is the same whole number.
  await hours.pressSequentially('7')
  await months.pressSequentially('05')
  await expect(refused).toHaveCount(0)
  await expect(save).toBeEnabled()
  const request = page.waitForRequest(r => new URL(r.url()).pathname === '/api/spaces/my-space/tasks' && r.method() === 'POST')
  await save.click()
  expect((await request).postDataJSON()).toMatchObject({ hours_interval: 7, months_interval: 5 })

  // Saving a new task opens its page, which states the interval saved.
  await expect(page).toHaveURL(/\/s\/my-space\/tasks\/\d+$/)
  await expect(page.locator('.facts__row').filter({ hasText: 'Maintenance program' })).toContainText('Every 7 h or 5 months')
})
