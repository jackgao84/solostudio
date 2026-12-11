/**
 * Updating from version 1.4: she has her parts, her videos and a guide a grown-up loaded. When 1.5
 * opens, everything is still there, the 1.4 document is kept as the backup copy and there are no
 * archived practice days yet. After the show, what she did on 1.4 counts in the celebration.
 */
import { KID_COPY } from '../src/content/kid'
import { addDays } from '../src/model/dates'
import { KEYS } from '../src/storage/keys'
import { fill } from '../src/ui/dom'
import { v5Save } from '../tests/fixtures/v5-save'
import { checkScreen, expect, expectRoute, readSave, test, today } from './helpers'

const A = KID_COPY.afterShow

test('a save from version 1.4 carries over when the app updates', async ({ page }) => {
  const v5 = v5Save({ showDate: addDays(today(), 20), startDate: addDays(today(), -5), trackMediaId: null })
  const text = JSON.stringify(v5)
  await page.goto('./manifest.webmanifest')
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEYS.save, text] as const)

  await page.goto('./#/today')
  await expectRoute(page, '/today')
  await expect(page.getByRole('button', { name: KID_COPY.today.startPractice })).toBeVisible()
  await expect(page.locator('.dday')).toHaveText('D-20')
  await checkScreen(page, 'kid', 'home after the 1.5 update')

  const save = (await readSave(page)) as unknown as Record<string, unknown>
  expect(save.schemaVersion).toBe(7)
  for (const k of Object.keys(v5).filter((k) => k !== 'schemaVersion')) expect(save[k], k).toEqual(v5[k])
  expect(save.practisedDays).toEqual([])
  expect(await page.evaluate((k) => localStorage.getItem(k), KEYS.backup)).toBe(text)

  await page.reload()
  expect(await page.evaluate((k) => localStorage.getItem(k), KEYS.backup)).toBe(text)
  expect(((await readSave(page)) as unknown as Record<string, unknown>).schemaVersion).toBe(7)
})

test('after the show, what she did on 1.4 counts in the celebration', async ({ page }) => {
  // The run-up started 10 days ago; on 1.4 she finished a warm-up on its first day, ticked three
  // rungs of her first section and ticked one of her parts at two speeds.
  const v5 = v5Save({ showDate: addDays(today(), -1), startDate: addDays(today(), -10), trackMediaId: null })
  await page.goto('./manifest.webmanifest')
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEYS.save, JSON.stringify(v5)] as const)
  await page.goto('./#/today')
  const card = page.locator('.after-show')
  await expect(card.getByRole('heading', { name: A.title })).toBeVisible()
  await expect(card.locator('.after-show__lines li')).toHaveText([A.dayOne, fill(A.lights, { n: 5 })])
  await expect(page.locator('.reflect')).toBeVisible()
  expect(((await readSave(page)) as unknown as Record<string, unknown>).schemaVersion).toBe(7)
})
