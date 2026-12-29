/**
 * Songs first (version 1.17), on an iPad. Home is where she runs her own practice:
 *  - her songs are the first thing on it, each a big tile; a tap switches to that song on the spot;
 *  - the song she is on shows its parts, each one tap away, with the lights she has switched on;
 *  - each song has its own practice for the day: finishing one leaves the other still to do;
 *  - no show is needed: a few days after one, home is ordinary practice again;
 *  - a grown-up can add a song from here with a press and hold.
 */
import type { Page } from '@playwright/test'
import { GATE_HOLD_MS } from '../src/app/gate'
import { KID_COPY } from '../src/content/kid'
import { addDays } from '../src/model/dates'
import { addSong, currentSong } from '../src/model/songs'
import { todayPlan } from '../src/model/today'
import type { SaveData } from '../src/storage/schema'
import { checkScreen, expect, expectRoute, press, readSave, seedSave, seededSection, setUpSave, tap, test, today } from './helpers'

const S = KID_COPY.songs
const T = KID_COPY.today

/** She is on the first of two songs; the second has two parts of its own. */
function twoSongs(): SaveData {
  const save = setUpSave()
  save.tour.seen = true
  save.profile.songName = 'First song'
  const second = addSong(save, 'Second song')
  second.track = { ...currentSong(save).track }
  second.refs = save.refs
  second.sections = [0, 1].map((i) => ({ ...seededSection(i), id: `two-${i}`, name: ['Intro', 'Bridge'][i] }))
  return save
}

async function home(page: Page, save: SaveData): Promise<void> {
  await seedSave(page, save)
  await page.goto('./#/today')
  await expect(page.locator('.home-songs')).toBeVisible()
}

const tile = (page: Page, id: string) => page.locator(`.song-tile[data-song="${id}"]`)
const parts = (page: Page) => page.locator('.song-part__name')
const start = (page: Page) => page.locator('.today__start').getByRole('button')

test('her songs come first; a tap switches song on the spot, and back with nothing lost', async ({ page }) => {
  const save = twoSongs()
  await home(page, save)
  await expect(page.getByRole('heading', { name: S.home })).toBeVisible()
  await expect(page.getByText(S.pickPart)).toBeVisible()
  await expect(page.locator('.song-tile')).toHaveCount(2)
  await expect(tile(page, 'song-1')).toHaveAttribute('aria-current', 'true')
  await expect(parts(page)).toHaveText(save.sections.map((s) => s.name))
  // Above the big button, and both are on screen without scrolling.
  const songs = (await page.locator('.home-songs').boundingBox())!
  const go = (await start(page).boundingBox())!
  expect(songs.y + songs.height).toBeLessThanOrEqual(go.y)
  expect(go.y + go.height).toBeLessThanOrEqual(page.viewportSize()!.height)
  await checkScreen(page, 'kid', 'home with two songs')

  const before = await readSave(page)
  await tap(tile(page, 'song-2'))
  await expectRoute(page, '/today')
  await expect(tile(page, 'song-2')).toHaveAttribute('aria-current', 'true')
  await expect(tile(page, 'song-1')).not.toHaveAttribute('aria-current', /.*/)
  await expect(parts(page)).toHaveText(['Intro', 'Bridge'])
  await expect(page.locator('.today-lessons')).toContainText('Intro')
  expect((await readSave(page)).songId).toBe('song-2')

  await tap(tile(page, 'song-1'))
  await expect(parts(page)).toHaveText(save.sections.map((s) => s.name))
  const after = await readSave(page)
  expect(after.songId).toBe('song-1')
  expect(after.sections).toEqual(before.sections)
  expect(after.progress).toEqual(before.progress)
})

test('a part of her song is one tap away, with the lights she has switched on', async ({ page }) => {
  const save = twoSongs()
  save.progress['sec-2'] = { rap: { done: ['rap-listen'], fade: 0, finishedAt: null, review: null }, dance: { done: ['dance-watch'], fade: 0, finishedAt: null, review: null }, together: { done: [], fade: 0, finishedAt: null, review: null }, shaky: false, shakyDue: null }
  await home(page, save)
  await expect(page.locator('.song-part[data-part="sec-1"] .lamp.is-on')).toHaveCount(0)
  await expect(page.locator('.song-part[data-part="sec-2"] .lamp.is-on')).toHaveCount(2)
  await tap(page.locator('.song-part[data-part="sec-2"]'))
  await expectRoute(page, '/section/sec-2')
})

test('each song has its own practice for the day', async ({ page }) => {
  const save = twoSongs()
  const day = todayPlan(save, today())!
  save.days[today()] = { order: [], done: day.blocks.map((b) => b.id) }
  await home(page, save)
  await expect(page.locator('.today__start')).toContainText(T.allDone)

  await tap(tile(page, 'song-2'))
  await expect(start(page)).toHaveAccessibleName(T.startPractice)
  await expect(page.locator('.block').first()).toBeVisible()
  await expect(page.locator('.block.is-done')).toHaveCount(0)
  // She begins the second song and leaves it: carrying on belongs to that song only.
  await tap(start(page))
  await expectRoute(page, /^\/block\//)
  await tap(page.getByRole('button', { name: 'Next', exact: true }))
  await tap(page.getByRole('button', { name: 'Today', exact: true }))
  await expectRoute(page, '/today')
  await expect(start(page)).toHaveAccessibleName(T.carryOn)
  await expect(page.locator('.block.is-done')).toHaveCount(1)

  await tap(tile(page, 'song-1'))
  await expect(page.locator('.today__start')).toContainText(T.allDone)
})

test('leaving one song part way: the other starts from its own beginning', async ({ page }) => {
  await home(page, twoSongs())
  await tap(start(page))
  await expectRoute(page, /^\/block\//)
  await tap(page.getByRole('button', { name: 'Today', exact: true }))
  await expect(start(page)).toHaveAccessibleName(T.carryOn)
  await tap(tile(page, 'song-2'))
  await expect(start(page)).toHaveAccessibleName(T.startPractice)
})

test('no show needed: a few days after one, home is practice again', async ({ page }) => {
  const save = twoSongs()
  save.plan!.startDate = addDays(today(), -30)
  save.show = { name: 'Showcase', date: addDays(today(), -3) }
  await home(page, save)
  await expect(page.locator('.after-show')).toBeVisible()
  await expect(page.locator('.song-tile')).toHaveCount(2)
  await checkScreen(page, 'kid', 'looking back, with her songs')

  save.show = { name: 'Showcase', date: addDays(today(), -4) }
  await home(page, save)
  await expect(start(page)).toHaveAccessibleName(T.startPractice)
  await expect(page.locator('.block').first()).toBeVisible()
  for (const sel of ['.after-show', '.show-over', '.dday', '.countdown', '.phase']) await expect(page.locator(sel), sel).toHaveCount(0)
  await checkScreen(page, 'kid', 'practice after the show')
  await tap(start(page))
  await expectRoute(page, /^\/block\//)
  await expect(page.locator('.routine-step').first()).toBeVisible()
})

test('a grown-up adds a song from home, with a press and hold', async ({ page }) => {
  await home(page, twoSongs())
  const add = page.locator('.song-add')
  await expect(add).toContainText(S.add)
  await tap(add)
  await page.waitForTimeout(600)
  await expectRoute(page, '/today')
  await press(add, GATE_HOLD_MS + 400)
  await expectRoute(page, '/grownups/new-song')
})

test('a song nobody has set up yet still has something to practise', async ({ page }) => {
  const save = twoSongs()
  addSong(save, 'Third song')
  await home(page, save)
  await tap(tile(page, 'song-3'))
  await expect(page.locator('.home-songs')).toContainText(S.notSetUp)
  await checkScreen(page, 'kid', 'a song not set up')
  await tap(page.getByRole('button', { name: S.withVideo }))
  await expectRoute(page, '/room')
})

test('with a lot of songs, home shows four, the one she is on among them; the rest are one tap away', async ({ page }) => {
  const save = twoSongs()
  for (const n of ['Third', 'Fourth', 'Fifth', 'Sixth']) addSong(save, `${n} song`)
  await home(page, save)
  await expect(page.locator('.song-tile')).toHaveCount(4)
  await checkScreen(page, 'kid', 'home with six songs')
  await tap(page.getByRole('button', { name: 'All my songs (6)' }))
  await expectRoute(page, '/songs')
  await tap(page.getByRole('button', { name: 'Work on Sixth song' }))
  await tap(page.getByRole('button', { name: 'Today', exact: true }))
  await expect(page.locator('.song-tile')).toHaveCount(4)
  await expect(tile(page, 'song-6')).toHaveAttribute('aria-current', 'true')
})

test('an ordinary day still fits on one screen when the letters are wide', async ({ page }) => {
  const save = setUpSave()
  save.tour.seen = true
  await home(page, save)
  // Verdana is about as wide as the font on GitHub's Linux machine, where home first ran off the screen (1.17).
  await page.addStyleTag({ content: '* { font-family: Verdana, sans-serif !important; }' })
  const more = page.getByRole('button', { name: T.more, exact: true })
  const box = (await more.boundingBox())!
  expect(box.y + box.height, 'More is on screen without scrolling').toBeLessThanOrEqual(page.viewportSize()!.height)
})
