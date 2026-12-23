/**
 * A tidier home (version 1.9), on an iPad:
 *  - on an ordinary day, Start, today's steps and More are on one screen, with no scrolling (version
 *    1.13: her next lessons and every other page are behind More);
 *  - today is one slim row a step, numbered, and a tap anywhere on a row opens it;
 *  - moving steps is behind "Change the order"; the rows are clear of arrows until then;
 *  - her path shows the next few lessons; the rest, and the finished ones, open with one tap.
 */
import { KID_COPY } from '../src/content/kid'
import { isDone, lessonPath, pathKey } from '../src/model/path'
import { checkScreen, expect, expectRoute, openMore, seedSave, setUpSave, tap, test } from './helpers'

const H = KID_COPY.home
const T = KID_COPY.today

function ordinaryDay() {
  const save = setUpSave()
  save.tour.seen = true
  return save
}

test('an ordinary day fits on one screen, from Start to the last button', async ({ page }) => {
  await seedSave(page, ordinaryDay())
  await page.goto('./#/today')
  await expect(page.locator('.block').first()).toBeVisible()
  const vh = page.viewportSize()!.height
  for (const name of [T.startPractice, T.more]) {
    const b = page.getByRole('button', { name, exact: true })
    await expect(b, name).toBeVisible()
    const box = (await b.boundingBox())!
    expect(box.y + box.height, `${name} is on screen without scrolling`).toBeLessThanOrEqual(vh)
  }
  for (const b of await page.locator('.block').all()) {
    const box = (await b.boundingBox())!
    expect(box.y + box.height, 'every step of today is on screen').toBeLessThanOrEqual(vh)
  }
  await openMore(page)
  for (const name of [KID_COPY.room.open, KID_COPY.nav.showtime, KID_COPY.nav.sections, KID_COPY.nav.lessons, KID_COPY.nav.clips, KID_COPY.nav.sounds]) await expect(page.getByRole('button', { name, exact: true }), name).toBeVisible()
  await checkScreen(page, 'kid', 'a tidier home')
})

test('today is one row a step: numbered, and a tap anywhere on it opens it', async ({ page }) => {
  await seedSave(page, ordinaryDay())
  await page.goto('./#/today')
  const rows = page.locator('.today-lessons .block')
  await expect(rows.first()).toBeVisible()
  const n = await rows.count()
  expect(await page.locator('.today-lessons .block__n').allInnerTexts()).toEqual(Array.from({ length: n }, (_, i) => String(i + 1)))
  const row = rows.nth(1)
  const id = await row.getAttribute('data-block-id')
  const box = (await row.boundingBox())!
  // The far right edge of the row, well away from its words.
  await page.touchscreen.tap(box.x + box.width - 12, box.y + box.height / 2)
  await expectRoute(page, `/block/${id}`)
})

test('the arrows come with Change the order, and go again after', async ({ page }) => {
  await seedSave(page, ordinaryDay())
  await page.goto('./#/today')
  await expect(page.locator('.block').first()).toBeVisible()
  await expect(page.locator('.block .move')).toHaveCount(0)
  await openMore(page)
  await tap(page.getByRole('button', { name: T.changeOrder }))
  await expect(page.locator('.block .move').first()).toBeVisible()
  await checkScreen(page, 'kid', 'changing the order')
  await tap(page.getByRole('button', { name: T.orderDone }))
  await expect(page.locator('.block .move')).toHaveCount(0)
})

test('her path shows the next four lessons; one tap shows them all, and one folds them again', async ({ page }) => {
  const save = ordinaryDay()
  await seedSave(page, save)
  await page.goto('./#/today')
  const path = lessonPath(save)
  const open = path.filter((i) => !isDone(save, i)).map(pathKey)
  expect(open.length).toBeGreaterThan(4)
  const shown = page.locator('.path-item:visible')
  await openMore(page)
  await expect(shown).toHaveCount(4)
  expect(await shown.evaluateAll((els) => els.map((e) => e.getAttribute('data-key')))).toEqual(open.slice(0, 4))
  await expect(page.locator('details.path-done')).toBeHidden()

  await tap(page.getByRole('button', { name: H.pathAll }))
  await expect(shown).toHaveCount(open.length)
  await expect(page.locator('details.path-done')).toBeVisible()
  await checkScreen(page, 'kid', 'the whole path')
  await tap(page.getByRole('button', { name: H.pathLess }))
  await expect(shown).toHaveCount(4)
})
