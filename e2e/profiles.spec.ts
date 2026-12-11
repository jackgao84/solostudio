/**
 * Profiles (version 1.6), on an iPad:
 * - updating from 1.5: the save on the iPad becomes the first child's, unchanged, a copy is kept
 *   under its own key first, and with one child the app opens straight on Today as before;
 * - a grown-up adds a child (name, colour, routine), and from then on the app opens on
 *   "Who's practising?" with a big tile per child; each tile opens that child's own save;
 * - Switch on Today goes back to the tiles, and the two saves never mix.
 */
import { KID_COPY } from '../src/content/kid'
import { addDays } from '../src/model/dates'
import { KEYS, saveKeysFor } from '../src/storage/keys'
import { starterSave, type ProfilesIndex } from '../src/storage/profiles'
import { fill } from '../src/ui/dom'
import { v6Save } from '../tests/fixtures/v6-save'
import { checkScreen, expect, expectRoute, holdGate, readSave, seedSave, setUpSave, tap, test, today, typeInto } from './helpers'

const W = KID_COPY.who

test('updating from 1.5: the save becomes the first child’s and nothing changes for her', async ({ page }) => {
  const v6 = { ...v6Save({ showDate: addDays(today(), 20), startDate: addDays(today(), -5), trackMediaId: null }), profile: { name: 'Performer', songName: '' } }
  const text = JSON.stringify(v6)
  await page.goto('./manifest.webmanifest')
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEYS.save, text] as const)

  await page.goto('./#/today')
  await expectRoute(page, '/today')
  await expect(page.locator('.dday')).toHaveText('D-20')
  await expect(page.locator('.who-switch')).toHaveCount(0)

  expect(await page.evaluate((k) => localStorage.getItem(k), KEYS.beforeProfiles)).toBe(text)
  const index = JSON.parse((await page.evaluate((k) => localStorage.getItem(k), KEYS.profiles))!) as ProfilesIndex
  expect(index.profiles.map((p) => [p.id, p.name])).toEqual([['p1', 'Performer']])
  const save = (await readSave(page)) as unknown as Record<string, unknown>
  expect(save.schemaVersion).toBe(7)
  for (const k of Object.keys(v6).filter((k) => k !== 'schemaVersion')) expect(save[k], k).toEqual((v6 as Record<string, unknown>)[k])
  const keys = await page.evaluate(() => Object.keys(localStorage))
  for (const k of keys) expect(k.startsWith('solostudio:'), k).toBe(true)
})

test('a grown-up adds a child, and the app opens on a tile for each', async ({ page }) => {
  await seedSave(page, setUpSave())
  await page.goto('./#/today')
  await holdGate(page)
  await tap(page.getByRole('button', { name: 'Children' }))
  await expectRoute(page, '/grownups/children')
  await checkScreen(page, 'grownup', 'children')
  const add = page.locator('.add-child')
  await typeInto(add.getByLabel('Name'), 'Second')
  await tap(add.getByRole('radio', { name: 'Green' }))
  await tap(add.getByRole('radio', { name: 'Dance only' }))
  await tap(add.getByRole('button', { name: 'Add child' }))
  await expect(add.locator('.form-status')).toContainText('Added Second')
  await expect(page.locator('.profile-row')).toHaveCount(2)

  await page.goto('./#/today')
  await page.reload()
  await expectRoute(page, '/who')
  await expect(page.getByRole('heading', { name: W.title })).toBeVisible()
  await expect(page.locator('.who-tile')).toHaveCount(2)
  await checkScreen(page, 'kid', 'who is practising')

  await tap(page.getByRole('button', { name: fill(W.tile, { name: 'Second' }) }))
  await expect(page).not.toHaveURL(/#\/who/)
  const theirs = await readSave(page)
  expect(theirs.profile.name).toBe('Second')
  expect(theirs.routine).toBe('dance')
  expect(theirs.stage.stick).toBe('lime')
  expect(theirs.sections).toEqual([])
})

test('each tile opens that child’s own save, and Switch goes back to the tiles', async ({ page }) => {
  const first = setUpSave()
  const second = starterSave('Second', 'lime', 'dance')
  second.setup.complete = true
  second.show = { name: 'Dance show', date: addDays(today(), 9) }
  second.plan = { startDate: today(), holidayStart: null, holidayEnd: null, schoolMinutes: 30, holidayMinutes: 60, lightWeekday: first.plan!.lightWeekday }
  const index: ProfilesIndex = {
    version: 1,
    profiles: [
      { id: 'p1', name: 'Performer', colour: 'pink', createdAt: new Date().toISOString() },
      { id: 'p2', name: 'Second', colour: 'lime', createdAt: new Date().toISOString() },
    ],
    current: 'p1',
  }
  await seedSave(page, first)
  await page.evaluate(
    ([pk, pv, sk, sv]) => {
      localStorage.setItem(pk, pv)
      localStorage.setItem(sk, sv)
    },
    [KEYS.profiles, JSON.stringify(index), saveKeysFor('p2').save, JSON.stringify(second)] as const,
  )

  await page.goto('./#/today')
  await expectRoute(page, '/who')
  // Nothing else opens until someone picks a tile.
  await page.goto('./#/sections')
  await expectRoute(page, '/who')

  await tap(page.getByRole('button', { name: fill(W.tile, { name: 'Second' }) }))
  await expectRoute(page, '/today')
  await expect(page.locator('.dday')).toHaveText('D-9')
  await expect(page.locator('.blocks')).not.toContainText('Rap')
  expect((await readSave(page)).show?.name).toBe('Dance show')

  await tap(page.locator('.who-switch'))
  await expectRoute(page, '/who')
  await tap(page.getByRole('button', { name: fill(W.tile, { name: 'Performer' }) }))
  await expectRoute(page, '/today')
  await expect(page.locator('.dday')).toHaveText('D-30')
  const mine = await readSave(page)
  expect(mine.show?.name).toBe('Showcase')
  expect(mine.sections).toHaveLength(3)
  const stored = JSON.parse((await page.evaluate((k) => localStorage.getItem(k), saveKeysFor('p2').save))!)
  expect(stored.show.name).toBe('Dance show')
  expect(stored.sections).toEqual([])
})
