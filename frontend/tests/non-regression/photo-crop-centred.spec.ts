import { API, apiPost, expect, test } from '../fixtures'
import { scopeLists } from '../home-helpers'
import type { Locator, Page } from '../fixtures'

/**
 * Bug: photos are cropped from the top — on Do next cards, on wide equipment
 * cards and at the top of the equipment page on a computer, the frame showed
 * the top of the photo instead of its centre. `.card__picture` and
 * `.equipment-picture` (frontend/src/style.css) are grids with an automatic
 * row, so the image's `height: 100%` had nothing to refer to: the image kept
 * its natural height and overflowed downwards. `grid-template-rows: 100%` on
 * the frame gives the image's box its frame's, and the emoji stays centred.
 * Issue: #356, slice 2.
 *
 * The run shares one database, wiped once per run, so the lists Home loads
 * are scoped to each test's own equipments, and every test deletes its
 * equipments when done: an overdue task left behind would hold one of Do
 * next's three card slots for the files that run after this one.
 */

// A 10×40 portrait PNG.
const PORTRAIT = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAoCAIAAABINPzXAAAE40lEQVR4nAHYBCf7AAAAABkLBTIWCkshD2QsFH03GZZCHq9NI8hYKOFjLQAHDR0gGCI5IydSLixrOTGERDadTzu2WkDPZUXocEoADho6JyU/QDBEWTtJckZOi1FTpFxYvWdd1nJi731nABUnVy4yXEc9YWBIZnlTa5JecKtpdcR0et1/f/aKhAAcNHQ1P3lOSn5nVYOAYIiZa42ydpLLgZfkjJz9l6EAI0GRPEyWVVebbmKgh22loHiquYOv0o6065m5BKS+ACpOrkNZs1xkuHVvvY56wqeFx8CQzNmb0fKm1gux2wAxW8tKZtBjcdV8fNqVh9+ukuTHnengqO75s/MSvvgAOGjoUXPtan7yg4n3nJT8tZ8BzqoG57ULAMAQGcsVAD91BViACnGLD4qWFKOhGbysHtW3I+7CKAfNLSDYMgBGgiJfjSd4mCyRozGqrjbDuTvcxED1z0UO2kon5U8ATY8/ZppEf6VJmLBOsbtTysZY49Fd/NxiFednLvJsAFScXG2nYYayZp+9a7jIcNHTdereegPpfxz0hDX/iQBbqXl0tH6Nv4Omyoi/1Y3Y4JLx65cK9pwjAaE8DKYAYraWe8GblMygrdelxuKq3+2v+Pi0EQO5Kg6+QxnDAGnDs4LOuJvZvbTkws3vx+b6zP8F0RgQ1jEb20om4ABw0NCJ29Wi5tq78d/U/OTtB+kGEu4fHfM4KPhRM/0Ad93tkOjyqfP3wv782wkB9BQGDR8LJioQPzUVWEAaAH7qCpf1D7AAFMkLGeIWHvshIxQsKC03LUZCMl9NNwCF9yeeAiy3DTHQGDbpIzsCLkAbOUU0REpNT09mWlQAjAREpQ9JvhpO1yVT8DBYCTtdIkZiO1FnVFxsbWdxAJMRYawcZsUna94ycPc9dRBIeilTf0JehFtpiXR0jgCaHn6zKYPMNIjlP43+SpIXVZcwYJxJa6FidqZ7gasAoSubujag00Gl7EyqBVevHmK0N225UHi+aYPDgo7IAKg4uMFDvdpOwvNZxwxkzCVv0T561leF23CQ4Imb5QCvRdXIUNrhW9/6ZuQTceksfO5Fh/Nekvh3nf2QqAIAtlLyz1336Gj8AXMBGn4GM4kLTJQQZZ8Vfqoal7UfAL1fD9ZqFO91GQiAHiGLIzqWKFOhLWysMoW3N57CPADEbCzddzH2gjYPjTsomEBBo0VarkpzuU+MxFSlz1kAy3lJ5IRO/Y9TFppYL6VdSLBiYbtnesZsk9FxrNx2ANKGZuuRawSccB2ndTayek+9f2jIhIHTiZrejrPpkwDZk4PynogLqY0ktJI9v5dWypxv1aGI4Kah66u69rAA4KCg+aulEraqK8GvRMy0Xde5duK+j+3DqPjIwQPNAOetvQC4whnDxzLOzEvZ0WTk1n3v25b64K8F5cgQ6gDuutoHxd8g0OQ52+lS5u5r8fOE/PidB/22EgLPHQcA9cf3DtL8J90BQOgGWfMLcv4QiwkVpBQavR8f1iokAPzUFBXfGS7qHkf1I2AAKHkLLZIWMqshN8QsPN03QQAD4TEc7DY19ztOAkBnDUWAGEqZI0+yLlTLOVnkRF4ACu5OI/lTPARYVQ9dbhpihyVnoDBsuTtx0kZ261F7ABH7ayoGcEMRdVwcenUnf44yhKc9icBIjtlTk/JemEbcSF8Fi2NrAAAAAElFTkSuQmCC', 'base64')

/** Uploads the equipment's photo, and checks the server stored it. */
async function uploadPhoto(page: Page, equipmentId: number, name: string) {
  const res = await page.request.fetch(`${API}/equipments/${equipmentId}/photo`, {
    method: 'PUT',
    multipart: { file: { name, mimeType: 'image/png', buffer: PORTRAIT } },
  })
  expect(res.ok(), `PUT photo: ${await res.text()}`).toBeTruthy()
}

/** Deletes the test's equipments, tasks and interventions with them. */
async function deleteEquipments(page: Page, ids: number[]) {
  for (const id of ids) {
    const res = await page.request.delete(`${API}/equipments/${id}`)
    expect(res.ok(), `DELETE /equipments/${id}: ${await res.text()}`).toBeTruthy()
  }
}

/** The image's box equals its frame's: the photo fills the frame, cropped to its centre. */
async function expectPhotoFillsFrame(frame: Locator) {
  const img = frame.getByRole('img')
  await expect
    .poll(() => img.evaluate(el => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0))
    .toBeTruthy()
  const f = await frame.boundingBox()
  const i = await img.boundingBox()
  expect(f).not.toBeNull()
  expect(i).not.toBeNull()
  expect(Math.abs(i!.x - f!.x)).toBeLessThanOrEqual(1)
  expect(Math.abs(i!.y - f!.y)).toBeLessThanOrEqual(1)
  expect(Math.abs(i!.width - f!.width)).toBeLessThanOrEqual(1)
  expect(Math.abs(i!.height - f!.height)).toBeLessThanOrEqual(1)
}

/** The item's box is centred in its frame's. */
async function expectCentred(frame: Locator, item: Locator) {
  await expect(item).toBeVisible()
  const f = await frame.boundingBox()
  const i = await item.boundingBox()
  expect(f).not.toBeNull()
  expect(i).not.toBeNull()
  expect(Math.abs(i!.x + i!.width / 2 - (f!.x + f!.width / 2))).toBeLessThanOrEqual(1)
  expect(Math.abs(i!.y + i!.height / 2 - (f!.y + f!.height / 2))).toBeLessThanOrEqual(1)
}

test('a portrait photo fills its frame on Do next cards, equipment cards and the top of the equipment page', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Crop Frame Engine', icon: '⛵' })
  await uploadPhoto(page, eq.id, 'crop-portrait.png')
  // An old past work makes the task overdue, so Home lists it in Do next.
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Crop Frame Oil', months_interval: 1 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '1970-01-01', comments: 'Crop frame marker' })

  // Home: the Do next card's picture. The run shares one database, so the
  // lists Home loads are scoped to this spec's equipment
  // (tests/home-helpers.ts): no other spec's overdue task can take the three
  // card slots this task must hold.
  await scopeLists(page, [eq.id])
  await page.goto('/s/my-space/')
  const doNextCard = page.locator('.do-next__grid').locator('.card').filter({ hasText: 'Crop Frame Oil' })
  await expectPhotoFillsFrame(doNextCard.locator('.card__picture'))
  // The pages below read the shared lists whole again.
  await page.unroute(/\/api\/spaces\/[^/]+\/(equipments|tasks)(\?.*)?$/)

  // The Equipments list: the wide equipment card.
  await page.goto('/s/my-space/equipments')
  const listCard = page.locator('.card').filter({ has: page.getByRole('heading', { name: 'Crop Frame Engine', exact: true }) })
  await expectPhotoFillsFrame(listCard.locator('.card__picture'))

  // The equipment page: the picture at the top.
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await expectPhotoFillsFrame(page.locator('.equipment-picture'))

  await deleteEquipments(page, [eq.id])
})

test('the emoji stays centred in the frame of a card and of the top of the equipment page', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Crop Emoji Winch', icon: '🚂' })

  // The equipment page: the emoji at the top.
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await expectCentred(page.locator('.equipment-picture'), page.locator('.equipment-picture__emoji'))

  // The Equipments list: the emoji on the card.
  await page.goto('/s/my-space/equipments')
  const card = page.locator('.card').filter({ has: page.getByRole('heading', { name: 'Crop Emoji Winch', exact: true }) })
  await expectCentred(card.locator('.card__picture'), card.locator('.card__emoji'))

  await deleteEquipments(page, [eq.id])
})
