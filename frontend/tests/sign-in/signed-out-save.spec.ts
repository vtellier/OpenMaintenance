import { API, apiPost, expect, failedRequest, test } from '../fixtures'
import type { ErrorMatcher, Page } from '../fixtures'
import { saveButton } from '../log-work-helpers'
import { createAccountWithSpace, PASSWORD, uniqueUsername } from './instance'

/**
 * Bug: a save made after the session had ended loaded the sign-in page, or
 * left the page on "Saving..." for good, and what was typed was lost. A 401
 * to a write now keeps the page and says to sign in in another tab, then save
 * again (doc/gui/sign-in.md, "Signed out from elsewhere"). A 401 to a read
 * still loads the sign-in page (sign-in.spec.ts).
 * Issue: #349
 */

const SIGNED_OUT = 'You are signed out. Sign in in another tab, then save again.'

/** An account with one equipment and a task, signed in in this browser. */
async function signedInWithATask(page: Page, prefix: string) {
  const username = uniqueUsername(prefix)
  const slug = await createAccountWithSpace(username)
  const signedIn = await page.request.post(`${API}/session`, { data: { username, password: PASSWORD } })
  expect(signedIn.status()).toBe(204)
  const eq = await apiPost(page, `/spaces/${slug}/equipments`, { name: 'Boat' })
  const task = await apiPost(page, `/spaces/${slug}/tasks`, { equipment_id: eq.id, name: 'Service', months_interval: 12 })
  return { username, slug, eq, task }
}

/** Signs in in another tab, as the message asks, then closes it. The sign-in page's own look for a session answers 401. */
async function signInInAnotherTab(page: Page, username: string, expectErrors: (...matchers: ErrorMatcher[]) => void) {
  expectErrors(failedRequest('/api/session', 401))
  const tab = await page.context().newPage()
  await tab.goto('/sign-in')
  await tab.getByLabel('Username').fill(username)
  await tab.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await tab.getByRole('button', { name: 'Sign in' }).click()
  await expect(tab).not.toHaveURL(/\/sign-in/)
  await tab.close()
}

/** The comments of the space's jobs, as the server has them. */
async function savedComments(page: Page, slug: string) {
  const jobs: { comments: string | null }[] = await (await page.request.get(`${API}/spaces/${slug}/interventions`)).json()
  return jobs.map(job => job.comments)
}

// The two answers a person can give when the browser asks whether to leave:
// stay, which left the page on "Saving..." for good, and leave, which lost
// what was typed. Neither is asked any more.
for (const answer of ['stay', 'leave'] as const) {
  test(`Log work keeps what was typed when the session has ended, whether one would ${answer}`, async ({ page, expectErrors }) => {
    const { username, slug, task } = await signedInWithATask(page, `lw-${answer}`)
    const askings: string[] = []
    page.on('dialog', dialog => {
      askings.push(dialog.type())
      void (answer === 'stay' ? dialog.dismiss() : dialog.accept())
    })
    expectErrors(failedRequest(`/api/spaces/${slug}/interventions/batch`, 401))

    await page.goto(`/s/${slug}/log?task=${task.id}`)
    const comment = page.getByLabel('Comment', { exact: true })
    await comment.fill('Typed before the session ended')
    await page.context().clearCookies()
    await saveButton(page).click()

    await expect(page.getByText(SIGNED_OUT)).toBeVisible()
    await expect(comment).toHaveValue('Typed before the session ended')
    await expect(saveButton(page)).toBeEnabled()
    expect(askings).toEqual([])

    await signInInAnotherTab(page, username, expectErrors)
    await saveButton(page).click()

    await expect(page.getByRole('dialog').getByText('1 job logged')).toBeVisible()
    expect(await savedComments(page, slug)).toEqual(['Typed before the session ended'])
  })
}

test('Edit past work keeps what was typed when the session has ended', async ({ page, expectErrors }) => {
  const { username, slug, task } = await signedInWithATask(page, 'edit-past')
  const job = await apiPost(page, `/spaces/${slug}/interventions`, { task_id: task.id, date: '2026-04-24' })
  expectErrors(failedRequest(`/api/interventions/${job.id}`, 401))

  await page.goto(`/s/${slug}/history/${job.id}`)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const form = page.getByRole('dialog', { name: 'Edit this job' })
  const comment = form.getByPlaceholder('Optional notes')
  await comment.fill('Typed before the session ended')
  await page.context().clearCookies()
  await form.getByRole('button', { name: 'Save' }).click()

  await expect(form.getByText(SIGNED_OUT)).toBeVisible()
  await expect(comment).toHaveValue('Typed before the session ended')

  await signInInAnotherTab(page, username, expectErrors)
  await form.getByRole('button', { name: 'Save' }).click()

  await expect(form).toHaveCount(0)
  expect(await savedComments(page, slug)).toEqual(['Typed before the session ended'])
})

// Turning the hour meter on or off reads the equipment's tasks before saving:
// that read is a step of the save, so it must not leave the page either.
test('Edit equipment turning the hour meter on keeps what was typed when the session has ended', async ({ page, expectErrors }) => {
  const { username, slug, eq } = await signedInWithATask(page, 'edit-eq')
  expectErrors(failedRequest(/^\/api\/equipments\/\d+(\/tasks)?$/, 401))

  await page.goto(`/s/${slug}/equipments/${eq.id}/edit`)
  const name = page.getByPlaceholder('e.g. Main Engine')
  await name.fill('Renamed before the session ended')
  await page.locator('.toggle-switch').click()
  await page.context().clearCookies()
  await page.getByRole('button', { name: 'Save', exact: true }).click()

  await expect(page.getByText(SIGNED_OUT)).toBeVisible()
  await expect(name).toHaveValue('Renamed before the session ended')

  await signInInAnotherTab(page, username, expectErrors)
  await page.getByRole('button', { name: 'Save', exact: true }).click()

  await expect(page).toHaveURL(new RegExp(`/equipments/${eq.id}$`))
  await expect(page.getByRole('heading', { name: 'Renamed before the session ended', level: 1 })).toBeVisible()
})
