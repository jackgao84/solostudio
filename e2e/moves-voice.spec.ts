/**
 * The coach reads a move aloud (version 1.10), on an iPad:
 *  - word for word as it is on screen, a line at a time, the line being read lit; she can pause it,
 *    replay a line or skip to the next;
 *  - it stops when she plays the video, and when she leaves the page;
 *  - with "Read lessons aloud" off the moves are text only too.
 */
import type { Page } from '@playwright/test'
import { KID_COPY } from '../src/content/kid'
import { MOVES } from '../src/content/moves'
import { moveScript } from '../src/content/narration'
import { checkScreen, expect, expectRoute, openMore, seedSave, setUpSave, tap, ytPlayers } from './helpers'
import { nothingSpokenOverMedia, spoken, test } from './voice'

const N = KID_COPY.narrator
const said = async (page: Page) => (await spoken(page)).filter((u) => u.clip).map((u) => u.text)
const robot = moveScript(MOVES.find((m) => m.id === 'robot')!)

async function open(page: Page, id: string, on = true) {
  const save = setUpSave()
  save.tour.seen = true
  save.narration.on = on
  await seedSave(page, save)
  await page.goto('./#/today')
  await openMore(page)
  await tap(page.getByRole('button', { name: KID_COPY.nav.moves, exact: true }))
  await tap(page.locator(`.move-card[data-move="${id}"]`))
  await expectRoute(page, `/move/${id}`)
}

test('a move is read aloud in the coach’s voice, word for word; she can pause, replay or skip', async ({ page }) => {
  test.setTimeout(90_000)
  await open(page, 'robot')
  await expect.poll(async () => (await page.locator('.narrated').allTextContents()).map((t) => t.trim())).toEqual(robot)
  await expect.poll(() => said(page), { timeout: 20_000 }).toEqual(robot.slice(0, 2))
  await expect(page.locator('.narrated.is-reading')).toHaveText(robot[1])
  await checkScreen(page, 'kid', 'a move read aloud')

  const narrator = page.locator('.narrator')
  await tap(narrator.getByRole('button', { name: N.skip, exact: true }))
  await expect(page.locator('.move-steps li.is-reading')).toHaveText(robot[2])
  await tap(narrator.getByRole('button', { name: N.pause, exact: true }))
  const n = (await said(page)).length
  await page.waitForTimeout(2500)
  expect((await said(page)).length).toBe(n)
  await tap(narrator.getByRole('button', { name: N.replay, exact: true }))
  await expect.poll(async () => (await said(page)).slice(n)).toEqual([robot[2]])
  expect((await spoken(page)).filter((u) => !u.clip), 'nothing left to the iPad’s voice').toEqual([])
})

test('the coach stops for the video, and when she leaves the page', async ({ page }) => {
  test.setTimeout(90_000)
  await open(page, 'robot')
  await expect.poll(async () => (await said(page)).length, { timeout: 20_000 }).toBeGreaterThan(0)
  await tap(page.locator('.video-controls').getByRole('button', { name: 'Play', exact: true }))
  await expect.poll(async () => (await ytPlayers(page)).some((p) => p.playing)).toBe(true)
  await expect(page.locator('.narrator').getByRole('button', { name: N.play, exact: true })).toBeVisible()
  const n = (await said(page)).length
  await page.waitForTimeout(2500)
  expect((await said(page)).length, 'quiet while the video plays').toBe(n)
  expect(await nothingSpokenOverMedia(page)).toEqual([])

  // Another move, left in the middle of its first lines.
  await tap(page.getByRole('button', { name: KID_COPY.moves.title, exact: true }))
  await tap(page.locator('.move-card[data-move="moonwalk"]'))
  await expect.poll(async () => (await said(page)).slice(n), { timeout: 20_000 }).toContain('Moonwalk')
  await tap(page.getByRole('button', { name: KID_COPY.moves.didIt }))
  await expectRoute(page, '/moves')
  const left = (await said(page)).length
  await page.waitForTimeout(3000)
  expect((await said(page)).length, 'quiet after she has left').toBe(left)
})

test('with reading aloud turned off, a move is text only', async ({ page }) => {
  await open(page, 'arm-wave', false)
  await expect(page.locator('.move-steps li').first()).toBeVisible()
  await expect(page.locator('.narrator')).toHaveCount(0)
  await page.waitForTimeout(2500)
  expect(await said(page)).toEqual([])
})

/** From now on YouTube shows an advert first: Play is answered with "unstarted", as if nothing were playing. */
const advertFirst = (page: Page) =>
  page.evaluate(() => {
    type Opts = { events: { onStateChange(e: { data: number }): void } }
    type P = { playVideo(): void }
    const w = window as unknown as { YT: { Player: new (el: unknown, o: Opts) => P }; __adverts: number }
    const Real = w.YT.Player
    w.__adverts = 0
    w.YT.Player = function (el: unknown, o: Opts) {
      const p = new Real(el, o)
      p.playVideo = () => {
        w.__adverts++
        setTimeout(() => o.events.onStateChange({ data: -1 }), 0)
      }
      return p
    } as unknown as typeof Real
  })

test('the coach stops the moment she plays the video, even when YouTube shows an advert first', async ({ page }) => {
  test.setTimeout(90_000)
  await open(page, 'head')
  await expect.poll(async () => (await ytPlayers(page)).length).toBe(1)
  await advertFirst(page)
  let adverts = 0
  for (const at of ['/move/robot', '/lesson/counting']) {
    const before = (await said(page)).length
    await page.evaluate((to) => (location.hash = `#${to}`), at)
    await expectRoute(page, at)
    await expect.poll(async () => (await said(page)).length, { timeout: 20_000 }).toBeGreaterThan(before)
    await tap(page.locator('.video-controls').getByRole('button', { name: 'Play', exact: true }))
    await expect.poll(() => page.evaluate(() => (window as unknown as { __adverts: number }).__adverts)).toBe(++adverts)
    await expect(page.locator('.narrator').getByRole('button', { name: N.play, exact: true }), at).toBeVisible()
    const n = (await said(page)).length
    await page.waitForTimeout(4000)
    expect((await said(page)).length, `${at}: quiet during the advert`).toBe(n)
  }
})
