/**
 * Version 1.19: YouTube shows an ad first. The app waits for the song instead of taking the ad for it: nothing
 * lights up or counts, a line says an ad is on, and she is counted in again when her song is ready.
 * The player here behaves as real YouTube did on the live site: see real-youtube.ts.
 */
import type { Page } from '@playwright/test'
import { assertYouTubeRules, checkScreen, expectRoute, readMedia, readSave, seedSave, setUpSave, tap, ytPlayers } from './helpers'
import { ads, realYouTube, skipAd } from './real-youtube'
import { expect, mic, sing, test } from './singer'

const AD = 'An ad is on. Your video is next.'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const note = (page: Page) => page.locator('.yt-ad')
const count = (page: Page) => page.locator('.count-in')
const lit = (page: Page) => page.locator('.lyric-line.is-active')
const songAt = async (page: Page) => (await ytPlayers(page))[0]

/** Each word of a count-in as it is shown, and what was sounding at that moment: a word is up for half a second only. */
interface Counted {
  word: string
  started: boolean
  playing: boolean
}
const watchCounts = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as { __counted: Counted[]; __ads?: { started: boolean }; __ytFake?: { players: { playing: boolean }[] } }
    w.__counted = []
    new MutationObserver((all) => {
      for (const m of all)
        if (m.target instanceof HTMLElement && m.target.matches('.count-in') && m.target.textContent)
          w.__counted.push({ word: m.target.textContent, started: !!w.__ads?.started, playing: !!w.__ytFake?.players.some((p) => p.playing) })
    }).observe(document, { childList: true, subtree: true })
  })
/** The next whole count-in, with nothing sounding under it. */
async function countedIn(page: Page, started: boolean): Promise<void> {
  const all = () => page.evaluate(() => (window as unknown as { __counted: Counted[] }).__counted)
  await expect.poll(async () => (await all()).length, { timeout: 30_000 }).toBeGreaterThanOrEqual(4)
  expect(await all()).toEqual(['5', '6', '7', '8'].map((word) => ({ word, started, playing: false })))
  await page.evaluate(() => (window as unknown as { __counted: Counted[] }).__counted.splice(0))
}

for (const [name, route] of [
  ['Sing along', '/sing/sec-1/along'],
  ['a practice step', '/practice/sec-1/rap-listen'],
] as const)
  test(`${name} waits for an ad longer than the part, then counts her in`, async ({ page }) => {
    test.setTimeout(90_000)
    await watchCounts(page)
  await realYouTube(page, 14)
    await seedSave(page, setUpSave())
    await page.goto(`./#${route}`)
    await expect(button(page, 'Play')).toBeEnabled()
    await expect(note(page)).toHaveCount(0)
    const main = page.locator('.main-actions .btn').first()
    const before = (await main.boundingBox())!
    await tap(button(page, 'Play'))
    // The jump to her part must not start the video under the count.
    await countedIn(page, false)

    await expect.poll(async () => (await ads(page)).on, { timeout: 5000 }).toBe(true)
    await expect(note(page)).toHaveText(AD)
    await expect(button(page, 'Pause')).toBeVisible()
    await assertYouTubeRules(page, `${name}: an ad`)
    await checkScreen(page, 'kid', `${name}: an ad`)
    expect((await main.boundingBox())!, 'her buttons stay where they are').toEqual(before)
    // Longer than her part: it is let run, and nothing lights up or counts.
    while ((await ads(page)).on) {
      const now = await ads(page)
      expect(now.paused, `the ad runs on (${now.at.toFixed(1)} s)`).toBe(false)
      if (!now.on) break
      await expect(lit(page)).toHaveCount(0)
      await page.waitForTimeout(400)
    }

    await countedIn(page, true)
    await expect(note(page)).toHaveCount(0)
    await expect(lit(page)).toHaveCount(1, { timeout: 15_000 })
    expect((await songAt(page)).playing).toBe(true)
    expect((await main.boundingBox())!, 'and after it').toEqual(before)
    expect((await ads(page)).shown).toBe(1)
  })

test('Pause works on the ad, and Play carries on with it without counting', async ({ page }) => {
  await watchCounts(page)
  await realYouTube(page, 60)
  await seedSave(page, setUpSave())
  await page.goto('./#/practice/sec-1/rap-listen')
  await tap(button(page, 'Play'))
  await countedIn(page, false)
  await expect(note(page)).toHaveText(AD, { timeout: 5000 })
  await tap(button(page, 'Pause'))
  await expect.poll(async () => (await ads(page)).paused).toBe(true)
  const at = (await ads(page)).at
  await page.waitForTimeout(1200)
  expect((await ads(page)).at).toBeCloseTo(at, 0)
  await expect(note(page)).toHaveText(AD)
  await tap(button(page, 'Play'))
  await expect.poll(async () => (await ads(page)).paused).toBe(false)
  await expect(count(page)).toBeHidden()
  // Skipped: straight to the count-in for her song.
  await skipAd(page)
  await countedIn(page, true)
  await expect(note(page)).toHaveCount(0)
  await expect(lit(page)).toHaveCount(1, { timeout: 15_000 })
})

test('Again during an ad goes on with the ad', async ({ page }) => {
  await watchCounts(page)
  await realYouTube(page, 60)
  await seedSave(page, setUpSave())
  await page.goto('./#/practice/sec-1/rap-listen')
  await tap(button(page, 'Play'))
  await countedIn(page, false)
  await expect(note(page)).toHaveText(AD, { timeout: 5000 })
  await tap(button(page, 'Again'))
  await page.waitForTimeout(800)
  expect(await ads(page)).toMatchObject({ on: true, paused: false, shown: 1 })
  await expect(count(page)).toBeHidden()
  await skipAd(page)
  await countedIn(page, true)
})

test('recording her voice waits for the ad: one microphone, a new count-in, and her whole part', async ({ page }) => {
  test.setTimeout(120_000)
  await watchCounts(page)
  await realYouTube(page, 12)
  await seedSave(page, setUpSave())
  await page.goto('./#/sing/sec-1/record')
  await tap(button(page, 'Record my voice'))
  await countedIn(page, false)
  await expect(note(page)).toHaveText(AD, { timeout: 5000 })
  await expect(page.locator('.rec-dot'), 'not recording an ad').toHaveCount(0)
  await assertYouTubeRules(page, 'recording: an ad')
  await countedIn(page, true)
  await expect(page.locator('.rec-dot')).toBeVisible({ timeout: 10_000 })
  await sing(page, [[1, 1, 62], [3, 1, 64]])
  await expectRoute(page, /^\/sing\/back\//, )
  expect((await mic(page)).asked).toBe(1)
  const [take] = (await readMedia(page)).filter((m) => m.kind === 'take')
  const part = (await readSave(page)).sections[0].track
  const { sung } = take as unknown as { sung: { musicAt: number; seconds: number } }
  // Kept from the count-in before her song, not from before the ad.
  expect(sung.musicAt).toBeLessThan(6)
  expect(sung.seconds).toBeGreaterThan(part.end! - part.start! - 0.5)
})

test('Hear it on a new loop waits too, and no line lights up for an ad', async ({ page }) => {
  await watchCounts(page)
  await realYouTube(page, 8)
  await seedSave(page, setUpSave())
  await page.goto('./#/sing/sec-1/loops')
  await tap(page.locator('.loop-line').nth(1))
  await tap(page.locator('.loop-line').nth(2))
  await tap(button(page, 'Hear it'))
  await expect(note(page)).toHaveText(AD, { timeout: 10_000 })
  await assertYouTubeRules(page, 'Hear it: an ad')
  while ((await ads(page)).on) {
    await expect(page.locator('.loop-line.is-active')).toHaveCount(0)
    await page.waitForTimeout(300)
  }
  await expect(page.locator('.loop-line').nth(1)).toHaveClass(/is-active/, { timeout: 10_000 })
  await expect(note(page)).toHaveCount(0)
})

test('the practice room and a lesson: Pause is there for the ad, and a loop can’t start inside it', async ({ page }) => {
  await watchCounts(page)
  await realYouTube(page, 60)
  await seedSave(page, setUpSave())
  for (const route of ['/room', '/move/robot']) {
    await page.goto(`./#${route}`)
    await tap(button(page, 'Play').last())
    await expect(note(page), route).toHaveText(AD, { timeout: 10_000 })
    await expect(button(page, 'Pause').last(), route).toBeVisible()
    await tap(button(page, 'Pause').last())
    await expect.poll(async () => (await ads(page)).paused, route).toBe(true)
    await expect(button(page, 'Play').last(), route).toBeVisible()
    await tap(button(page, 'Play').last())
    await expect.poll(async () => (await ads(page)).paused, route).toBe(false)
    await page.waitForTimeout(2500)
    await tap(button(page, 'Loop start'))
    // Not the ad's time: the video hasn't begun.
    await expect(page.locator('.loop-row'), route).toContainText('0:00')
  }
})

test('with no ad, nothing plays under the first count-in and nothing says ad', async ({ page }) => {
  await watchCounts(page)
  await realYouTube(page, 0)
  await seedSave(page, setUpSave())
  await page.goto('./#/sing/sec-1/along')
  await tap(button(page, 'Play'))
  await countedIn(page, false)
  await expect.poll(async () => (await songAt(page)).playing, { timeout: 5000 }).toBe(true)
  await expect(lit(page)).toHaveCount(1, { timeout: 15_000 })
  await expect(note(page)).toHaveCount(0)
  await expect(count(page), 'counted in once').toBeHidden()
})
