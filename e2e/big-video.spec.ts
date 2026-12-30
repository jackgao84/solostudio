/**
 * Version 1.19: Big video. One tap makes the video as wide as the iPad, with the words she is on, the count-in
 * and her main buttons under it, never on it; one tap makes it small again. The video isn't loaded again.
 */
import type { Page } from '@playwright/test'
import { assertYouTubeRules, checkScreen, expectRoute, holdGate, loadTrack, seedSave, setUpSave, tap, ytPlayers } from './helpers'
import { ads, realYouTube } from './real-youtube'
import { expect, test } from './singer'
import { musicSource } from '../src/model/sing-loops'
import type { SaveData } from '../src/storage/schema'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const BIG_PX = 88

function withLoop(): SaveData {
  const d = setUpSave()
  const at = d.sections[0].track.start!
  d.parts = [{ id: 'part-a', name: 'Verse 1, lines 2 to 3', source: musicSource(d), from: at + 2, to: at + 5.2, done: [], createdAt: '2026-01-01T00:00:00.000Z' }]
  return d
}

const frame = async (page: Page) => (await page.locator('.yt-frame').boundingBox())!
/** Everything in it is on the screen, and it is as wide as the iPad. */
async function isBig(page: Page, label: string, names: string[]): Promise<void> {
  const { width, height } = page.viewportSize()!
  const v = await frame(page)
  expect(v.x, `${label}: from edge to edge`).toBeLessThanOrEqual(1)
  expect(v.width, `${label}: from edge to edge`).toBeGreaterThanOrEqual(width - 2)
  // Sideways, nearly all the height too; upright, its own shape at full width.
  expect(v.height, `${label}: tall`).toBeGreaterThanOrEqual(width > height ? height * 0.74 : (width * 9) / 16 - 2)
  for (const name of [...names, 'Small video']) {
    const b = button(page, name).last()
    await expect(b, `${label}: ${name}`).toBeVisible()
    const box = (await b.boundingBox())!
    expect(box.y, `${label}: ${name} is under the video`).toBeGreaterThanOrEqual(v.y + v.height - 1)
    expect(box.y + box.height, `${label}: ${name} is on screen`).toBeLessThanOrEqual(height)
    expect(box.x + box.width, `${label}: ${name} is on screen`).toBeLessThanOrEqual(width)
    if (name !== 'Small video') expect(box.height, `${label}: ${name} can be hit from a step away`).toBeGreaterThanOrEqual(BIG_PX)
  }
  await assertYouTubeRules(page, `${label}, big`)
  await checkScreen(page, 'kid', `${label}, big`)
}

const PAGES: [name: string, route: string, buttons: string[]][] = [
  ['Listen and read', '/practice/sec-1/rap-listen', ['Play', 'Again', 'I did it']],
  ['a dance step', '/practice/sec-1/dance-follow-75', ['Play', 'Again', 'I did it']],
  ['a tutorial', '/practice/sec-1/dance-watch', ['Play', 'Again', 'I did it']],
  ['rap and dance', '/practice/sec-2/together-mark-75', ['Play', 'Again', 'I did it']],
  ['Sing along', '/sing/sec-1/along', ['Play']],
  ['her loop', '/sing/sec-1/loop/part-a', ['Record my voice']],
  ['Record it all', '/sing/sec-1/record', ['Record my voice']],
  ['the practice room', '/room', ['Play']],
  ['a move', '/move/robot', ['Play']],
  ['a lesson', '/lesson/counting', ['Play']],
]

for (const [name, route, names] of PAGES)
  test(`${name}: big, then small again, and the video isn’t loaded again`, async ({ page }) => {
    await seedSave(page, withLoop())
    await page.goto(`./#${route}`)
    await expect(button(page, names[0]).last()).toBeEnabled()
    const small = await frame(page)
    const src = await page.locator('iframe').evaluate((f) => ((f as unknown as { __same: number }).__same = 1))
    expect(src).toBe(1)
    await checkScreen(page, 'kid', name)
    await tap(button(page, 'Big video'))
    await isBig(page, name, names)
    await expect(button(page, 'Big video')).toBeHidden()
    const big = await frame(page)
    expect(big.width * big.height, `${name}: really bigger`).toBeGreaterThan(small.width * small.height * 1.1)
    await tap(button(page, 'Small video'))
    await expect(button(page, 'Small video')).toBeHidden()
    expect(await frame(page), `${name}: as it was`).toEqual(small)
    expect(await page.locator('iframe').evaluate((f) => (f as unknown as { __same?: number }).__same), 'the same player').toBe(1)
    expect(await ytPlayers(page)).toHaveLength(1)
  })

test('it plays on as it gets big, with the count-in and the line she is on under it', async ({ page }) => {
  await seedSave(page, setUpSave())
  await page.goto('./#/practice/sec-1/rap-listen')
  await tap(button(page, 'Big video'))
  await tap(button(page, 'Play'))
  const { height, width } = page.viewportSize()!
  const under = async (sel: string, what: string) => {
    const v = await frame(page)
    const box = (await page.locator(sel).first().boundingBox())!
    expect(box.y, `${what} is under the video`).toBeGreaterThanOrEqual(v.y + v.height - 1)
    expect(box.y + box.height, `${what} is on screen`).toBeLessThanOrEqual(height)
  }
  await expect(page.locator('.count-in')).toHaveText('5', { timeout: 10_000 })
  const counting = await frame(page)
  await under('.count-in', 'the count-in')
  await expect(page.locator('.lyric-line.is-active')).toHaveCount(1, { timeout: 15_000 })
  expect(await frame(page), 'the video doesn’t change size as the count goes').toEqual(counting)
  await under('.lyric-line.is-active', 'her line')
  // Every line in turn, the ones further down too.
  for (const n of [2, 3]) {
    await expect(page.locator('.lyric-line').nth(n - 1)).toHaveClass(/is-active/, { timeout: 10_000 })
    await page.waitForTimeout(500)
    await under('.lyric-line.is-active .lyric-words', `line ${n}`)
  }
  await tap(button(page, 'Small video'))
  expect((await ytPlayers(page))[0].playing, 'it never stopped').toBe(true)
  // Turning the iPad while it is big.
  await tap(button(page, 'Big video'))
  await page.setViewportSize({ width: height, height: width })
  await isBig(page, 'turned round', ['Pause', 'Again', 'I did it'])
})

test('I did it goes on to the next step, small again and free to scroll', async ({ page }) => {
  await seedSave(page, setUpSave())
  await page.goto('./#/practice/sec-1/rap-listen')
  await tap(button(page, 'Big video'))
  await tap(button(page, 'I did it'))
  await expectRoute(page, '/practice/sec-1/rap-say')
  await expect(button(page, 'Big video')).toBeVisible()
  await expect(button(page, 'Small video')).toBeHidden()
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY)).not.toBe('hidden')
})

test('an ad while it is big: the line about it is under the video, and her buttons stay', async ({ page }) => {
  await realYouTube(page, 60)
  await seedSave(page, setUpSave())
  await page.goto('./#/practice/sec-1/rap-listen')
  await tap(button(page, 'Big video'))
  await tap(button(page, 'Play'))
  await expect.poll(async () => (await ads(page)).on, { timeout: 15_000 }).toBe(true)
  await expect(page.locator('.yt-ad')).toBeVisible()
  const v = await frame(page)
  const n = (await page.locator('.yt-ad').boundingBox())!
  expect(n.y).toBeGreaterThanOrEqual(v.y + v.height - 1)
  for (const name of ['Pause', 'Small video']) {
    const b = (await button(page, name).last().boundingBox())!
    expect(b.y).toBeGreaterThanOrEqual(n.y + n.height - 1)
    expect(b.y + b.height).toBeLessThanOrEqual(page.viewportSize()!.height)
  }
  await assertYouTubeRules(page, 'big, an ad')
  await checkScreen(page, 'kid', 'big, an ad')
  await tap(button(page, 'Small video'))
  await expect(page.locator('.yt-ad')).toBeVisible()
  await assertYouTubeRules(page, 'small, an ad')
})

test('no video, no button: her own track, and a video that won’t play', async ({ page }) => {
  await seedSave(page, setUpSave())
  await page.goto('./#/today')
  await holdGate(page)
  await loadTrack(page, 30)
  await page.goto('./#/practice/sec-1/rap-memory-75')
  await expect(page.locator('.track-art')).toBeVisible()
  await expect(button(page, 'Big video')).toBeHidden()
  await page.evaluate(() => ((window as unknown as { __ytFakeErrors: Record<string, number> }).__ytFakeErrors = { '6DBtz2enWSA': 150 }))
  await page.evaluate(() => (location.hash = '#/practice/sec-1/rap-listen'))
  await expect(page.locator('.yt-error')).toBeVisible({ timeout: 10_000 })
  await expect(button(page, 'Big video')).toBeHidden()
})
