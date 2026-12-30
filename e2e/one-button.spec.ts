/**
 * Version 1.20: one button to sing and record, on her iPad.
 *  - Home has Sing and record. The page has her video, the words of the whole song and one red button: no parts to
 *    pick, no steps, no length. She stops when she likes; it stops by itself when the song ends.
 *  - A line she taps is where it starts.
 *  - It plays back by itself on the same page, with the words lighting up. Only a go she saves is in My clips.
 *  - While it records there is nothing to press but Today and Stop; a light shows the iPad hears her.
 *  - The pages it takes the place of lead here, and what she had saved is all still there.
 * No real microphone is ever used: see singer.ts.
 */
import type { Page } from '@playwright/test'
import type { SaveData } from '../src/storage/schema'
import { assertYouTubeRules, checkScreen, expectRoute, holdGate, loadTrack, openMore, readMedia, readSave, seedSave, setUpSave, tap, ytPlayers } from './helpers'
import { expect, loseMic, mic, refuseMic, sing, test } from './singer'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const says = (page: Page) => page.locator('.sing-now')
const line = (page: Page, n: number) => page.locator('.lyric-line').nth(n - 1)
const takes = async (page: Page) => (await readMedia(page)).filter((m) => m.kind === 'take')
const seconds = async (page: Page) => {
  const [, m, s] = /(\d+):(\d\d)/.exec((await page.locator('.sing-time').textContent()) ?? '') ?? []
  return Number(m) * 60 + Number(s)
}

/** All of these are on screen without scrolling, whichever way the iPad is held. */
async function inReach(page: Page, ...names: string[]): Promise<void> {
  for (const name of names) {
    const b = (await button(page, name).boundingBox())!
    expect(b.y, `${name} is on screen`).toBeGreaterThanOrEqual(0)
    expect(b.y + b.height, `${name} is on screen without scrolling`).toBeLessThanOrEqual(page.viewportSize()!.height)
  }
}
/** Every button there is, by name, but for the lines of her song. */
const buttons = (page: Page) =>
  page.locator('main.screen button:visible:not(.lyric-line)').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label') ?? b.textContent))

async function open(page: Page, d: SaveData = setUpSave(), at = '/sing/song'): Promise<void> {
  await seedSave(page, d)
  await page.goto(`./#${at}`)
  await expect(button(page, 'Record my voice')).toBeEnabled({ timeout: 15_000 })
}
/** From the tap until the song runs and she is recorded. */
async function begin(page: Page, name = 'Record my voice'): Promise<void> {
  await tap(button(page, name))
  await recording(page)
}
async function recording(page: Page): Promise<void> {
  await expect(page.locator('.count-in')).toHaveText('5', { timeout: 10_000 })
  await expect(page.locator('.rec-dot')).toBeVisible({ timeout: 10_000 })
  await expect.poll(() => seconds(page)).toBeGreaterThanOrEqual(1)
}
/** The places a video was sent to. */
const seeksOf = (video: unknown) => (video as { seeks: number[] }).seeks
const stop = (page: Page) => tap(button(page, 'Stop when you like'))
const listening = (page: Page) => expect(says(page)).toHaveText('Here you are. Listen…', { timeout: 30_000 })

test('home has one red button for singing, beside today’s practice', async ({ page }) => {
  // Not her very first visit: without the "New here?" card.
  const first = setUpSave()
  first.tour.seen = true
  await seedSave(page, first)
  await page.goto('./#/today')
  await checkScreen(page, 'kid', 'home with Sing and record')
  await inReach(page, 'Start today’s practice', 'Sing and record', 'More')
  await expect(page.locator('.today__go').getByRole('button')).toHaveCount(2)
  // Moving a step of today draws the big button again: the red one stays.
  await openMore(page)
  await tap(button(page, 'Change the order'))
  await tap(page.getByRole('button', { name: 'Move down' }).first())
  await expect(page.locator('.today__go').getByRole('button')).toHaveCount(2)
  await tap(button(page, 'Sing and record'))
  await expectRoute(page, '/sing/song')
  await tap(button(page, 'Today'))
  await expectRoute(page, '/today')

  // Dancing has no voice to record.
  const d = setUpSave()
  d.routine = 'dance'
  await seedSave(page, d)
  await page.goto('./#/today')
  await expect(page.getByRole('button', { name: 'Start today’s practice' })).toBeVisible()
  await expect(button(page, 'Sing and record')).toHaveCount(0)
  await page.goto('./#/sing/song')
  await expectRoute(page, '/today')
})

test('the page is her video, the words of the whole song and one red button', async ({ page }) => {
  const d = setUpSave()
  await open(page, d)
  await assertYouTubeRules(page, 'Sing and record')
  await expect(page.locator('.lyric-line')).toHaveCount(d.sections.flatMap((s) => s.lines).length)
  expect(await buttons(page)).toEqual(['Today', 'Hear the singer', 'Record my voice'])
  await inReach(page, 'Today', 'Hear the singer', 'Record my voice')
  // The first lines are on screen too, and so is the whole video.
  const [video, first] = [(await page.locator('.track-area iframe').boundingBox())!, (await line(page, 2).boundingBox())!]
  const { width, height } = page.viewportSize()!
  expect(first.y + first.height).toBeLessThanOrEqual(height)
  expect(video.y + video.height).toBeLessThanOrEqual(first.y)
  expect(video.width).toBeGreaterThan(width * 0.7)
  expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(0)
  await checkScreen(page, 'kid', 'Sing and record')
  expect(await mic(page)).toMatchObject({ asked: 0, open: 0 })
})

test('she sings past the end of a part, stops when she likes, and hears it straight away', async ({ page }) => {
  test.setTimeout(120_000)
  const d = setUpSave()
  await open(page, d)
  await begin(page)
  expect(await mic(page)).toEqual({ asked: 1, open: 1, constraints: [{ audio: { echoCancellation: false, channelCount: 1 } }] })
  expect(await buttons(page)).toEqual(['Today', 'Stop when you like'])
  await inReach(page, 'Today', 'Stop when you like')
  await checkScreen(page, 'kid', 'Sing and record, recording')
  // From the very start of the song.
  const [video] = await ytPlayers(page)
  expect(video.videoId).toBe(d.track.standInYoutubeId)
  expect(seeksOf(video).every((s) => s === 0)).toBe(true)
  // The light is about the iPad hearing her.
  const lit = () => page.locator('.loud-light i.is-on').count()
  expect(await lit()).toBeLessThanOrEqual(2)
  await sing(page, [[0, 2.5, 62], [3, 2, 64], [6, 2, 62]])
  await expect.poll(lit, { intervals: [100] }).toBeGreaterThanOrEqual(5)
  // Verse 1 ends at 9 seconds: nothing stops, and the Chorus lights up.
  const chorus = d.sections[0].lines.length + 1
  await expect(line(page, chorus)).toHaveClass(/is-active/, { timeout: 20_000 })
  await expect(button(page, 'Stop when you like')).toBeVisible()
  await stop(page)
  await listening(page)
  expect(await mic(page)).toMatchObject({ asked: 1, open: 0 })

  // It plays by itself, from the top, with the words; and the video keeps still.
  await expect(line(page, 1)).toHaveClass(/is-active/, { timeout: 10_000 })
  expect((await ytPlayers(page)).map((p) => p.playing)).toEqual([false])
  expect(await ytPlayers(page)).toHaveLength(1)
  expect(await buttons(page)).toEqual(['Today', 'Hear the singer', 'Pause', 'Go again', 'Save'])
  await inReach(page, 'Pause', 'Go again', 'Save')
  await checkScreen(page, 'kid', 'Sing and record, playing back')
  await tap(button(page, 'Pause'))
  await expect(button(page, 'Hear it back')).toBeVisible()
  await tap(button(page, 'Hear it back'))
  await expect(button(page, 'Pause')).toBeVisible()
  // Nothing about how it went, and no number but the time while recording.
  expect(await page.locator('main.screen').innerText()).not.toMatch(/\d+ ?%|\bscore|\bpoints|well done|great/i)
  expect(await takes(page)).toEqual([])
})

test('only a go she saves is in My clips, so an ordinary one never pushes out a good one', async ({ page }) => {
  test.setTimeout(180_000)
  const d = setUpSave()
  // The first part begins with the song, so whatever she sings here is that part.
  d.sections[0].track.start = 0
  await open(page, d)
  for (let i = 0; i < 3; i++) {
    await begin(page, i ? 'Go again' : 'Record my voice')
    await stop(page)
    await listening(page)
    await tap(button(page, 'Save'))
    await expect(says(page)).toHaveText('It’s in My clips. It stays on this iPad.')
    await expect(button(page, 'Saved')).toBeDisabled()
    // Saving doesn't stop it.
    await expect(button(page, 'Pause').or(button(page, 'Hear it back'))).toBeVisible()
  }
  const kept = await takes(page)
  expect(kept).toHaveLength(3)
  await begin(page, 'Go again')
  await stop(page)
  await listening(page)
  await expect(button(page, 'Save')).toBeEnabled()
  expect((await takes(page)).map((t) => t.id).sort()).toEqual(kept.map((t) => t.id).sort())
  // The fourth she saves takes the oldest one's place, and she is told.
  await tap(button(page, 'Save'))
  await expect(page.locator('.notice')).toContainText('You keep the newest 3')
  await checkScreen(page, 'kid', 'Sing and record, saved')
  await expect.poll(async () => (await takes(page)).length).toBe(3)

  // In My clips, under the part she sang.
  await page.goto('./#/clips')
  await expect(page.locator('.clip-group').filter({ hasText: 'Verse 1' }).locator('.clip-row[data-kind="take"]')).toHaveCount(3)
  await tap(button(page, 'Hear it back').first())
  await expectRoute(page, /^\/sing\/back\/take-/)
  await expect(button(page, 'Hear it back')).toBeEnabled({ timeout: 30_000 })
  await tap(button(page, 'Record again'))
  await expectRoute(page, '/sing/sec-1/record')
})

test('a line she taps is where it starts, and where Go again starts', async ({ page }) => {
  test.setTimeout(120_000)
  const d = setUpSave()
  await open(page, d)
  const second = d.sections[1].lines[1]
  const n = d.sections[0].lines.length + 2
  await line(page, n).scrollIntoViewIfNeeded()
  await tap(line(page, n))
  await recording(page)
  const from = second.time! - 1.5
  const [video] = await ytPlayers(page)
  expect(seeksOf(video).at(-1)).toBeCloseTo(from, 1)
  await sing(page, [[0, 2, 62]])
  await expect(line(page, n)).toHaveClass(/is-active/)
  // While she sings, the words are not buttons: a brush of her finger starts nothing.
  await expect(page.locator('button.lyric-line:enabled')).toHaveCount(0)
  await page.waitForTimeout(2000)
  await stop(page)
  await listening(page)
  await expect(line(page, n)).toHaveClass(/is-active/, { timeout: 10_000 })
  await tap(button(page, 'Save'))
  await expect.poll(async () => (await takes(page)).map((t) => t.group)).toEqual(['section:sec-2'])
  await begin(page, 'Go again')
  expect(seeksOf((await ytPlayers(page))[0]).at(-1)).toBeCloseTo(from, 1)

  // Stopped in the count-in: the go she had is still there to hear.
  await stop(page)
  await listening(page)
  await tap(line(page, 1))
  await expect(page.locator('.count-in')).toHaveText('5', { timeout: 10_000 })
  await stop(page)
  await expect(button(page, 'Hear it back')).toBeVisible()
  await expect(button(page, 'Save')).toBeEnabled()
  expect(await mic(page)).toMatchObject({ open: 0 })
})

test('with her track as a file it stops by itself when the song ends, and she hears both together', async ({ page }) => {
  test.setTimeout(150_000)
  await page.addInitScript(() => {
    const w = window as unknown as { __lasts: number[] }
    w.__lasts = []
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, ...at: [number?, number?, number?]) {
      w.__lasts.push(this.buffer?.duration ?? 0)
      return start.apply(this, at)
    }
  })
  await seedSave(page, setUpSave())
  await page.goto('./#/today')
  await holdGate(page)
  await loadTrack(page, 12)
  await page.goto('./#/sing/song')
  await expect(button(page, 'Record my voice')).toBeEnabled({ timeout: 15_000 })
  await expect(page.locator('iframe')).toHaveCount(0)
  await inReach(page, 'Today', 'Record my voice')
  await checkScreen(page, 'kid', 'Sing and record, with a file')
  await begin(page)
  await sing(page, [[1, 1, 62], [4, 1, 64]])
  await page.evaluate(() => void ((window as unknown as { __lasts: number[] }).__lasts.length = 0))
  await listening(page)
  // The whole song, and a moment for her last note.
  const [lasts] = await page.evaluate(() => (window as unknown as { __lasts: number[] }).__lasts)
  expect(lasts).toBeGreaterThan(12)
  expect(lasts).toBeLessThan(14)
  await tap(button(page, 'Save'))
  await expect.poll(async () => (await takes(page)).length).toBe(1)
  const [take] = (await takes(page)) as unknown as { sung: { from: number; seconds: number; on: string } }[]
  expect(take.sung).toMatchObject({ from: 0, on: expect.stringMatching(/^file:/) })
  expect(take.sung.seconds).toBeCloseTo(12, 0)
  // Heard to the end: it says what she can do now.
  await expect(button(page, 'Hear it back')).toBeVisible({ timeout: 30_000 })
})

test('too far away: she is asked to come closer, once, and nothing moves', async ({ page }) => {
  test.setTimeout(120_000)
  await open(page, setUpSave())
  await begin(page)
  const place = await button(page, 'Stop when you like').boundingBox()
  await expect(says(page)).toHaveText('Come a bit closer to the iPad.', { timeout: 25_000 })
  await checkScreen(page, 'kid', 'Sing and record, come closer')
  expect(await button(page, 'Stop when you like').boundingBox()).toEqual(place)
  await expect(page.locator('.sing-time')).toBeVisible({ timeout: 10_000 })
  await expect(says(page)).not.toHaveText('Come a bit closer to the iPad.')
})

test('headphones with their own microphone: she is told the iPad’s own sounds better', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(MediaStreamTrack.prototype, 'label', { get: () => (window as unknown as { __label?: string }).__label ?? 'iPad Microphone' }))
  await open(page)
  await begin(page)
  await stop(page)
  await listening(page)
  await expect(page.locator('.mic-note')).toBeHidden()
  await page.evaluate(() => void ((window as unknown as { __label: string }).__label = 'AirPods Pro'))
  await begin(page, 'Go again')
  await stop(page)
  await listening(page)
  await expect(page.locator('.mic-note')).toContainText('AirPods Pro')
  await checkScreen(page, 'kid', 'Sing and record, with a Bluetooth microphone')

  // And a grown-up can see which one it is.
  await page.goto('./#/today')
  await holdGate(page)
  await tap(button(page, 'Test the microphone'))
  await expect(page.locator('.mic-test')).toContainText('AirPods Pro', { timeout: 15_000 })
  await expect(page.locator('.mic-test')).toContainText('Control Center')
  await checkScreen(page, 'grownup', 'Test the microphone, Bluetooth')
})

test('the microphone refused or taken away, an ad, no music: she is told, and can carry on', async ({ page }) => {
  test.setTimeout(120_000)
  const none = setUpSave()
  none.track.standInYoutubeId = ''
  await seedSave(page, none)
  await page.goto('./#/sing/song')
  await expect(page.getByText('A grown-up needs to add your music before you can sing with it.')).toBeVisible()
  await checkScreen(page, 'kid', 'Sing and record, no music')

  await open(page)
  await refuseMic(page, true)
  await tap(button(page, 'Record my voice'))
  await expect(says(page)).toHaveText('The microphone didn’t start. A grown-up can check the microphone settings.')
  await inReach(page, 'Try again')
  await checkScreen(page, 'kid', 'Sing and record, microphone refused')
  await refuseMic(page, false)
  await begin(page, 'Try again')
  await page.waitForTimeout(1500)
  // What she had sung by then is hers to hear.
  await loseMic(page)
  await listening(page)
})

test('from a practice step: that part, and back to the step she was on', async ({ page }) => {
  const d = setUpSave()
  await seedSave(page, d)
  await page.goto('./#/practice/sec-2/rap-listen')
  await tap(button(page, 'Record my voice'))
  await expectRoute(page, '/sing/sec-2/record')
  // Its words are the ones in sight.
  await expect(line(page, d.sections[0].lines.length + 1)).toBeInViewport()
  await expect(button(page, 'Back to my practice')).toBeVisible()
  await inReach(page, 'Back to my practice', 'Hear the singer', 'Record my voice')
  await checkScreen(page, 'kid', 'Sing and record, from practice')
  await begin(page)
  expect(seeksOf((await ytPlayers(page))[0]).at(-1)).toBeCloseTo(d.sections[1].track.start! - 2, 1)
  await stop(page)
  await listening(page)
  await tap(button(page, 'Back to my practice'))
  await expectRoute(page, '/practice/sec-2/rap-listen')
})

test('Hear the singer plays the whole song with the words, and leads back', async ({ page }) => {
  const d = setUpSave()
  await open(page, d)
  await tap(button(page, 'Hear the singer'))
  await expectRoute(page, '/sing/listen')
  await assertYouTubeRules(page, 'Hear the singer')
  await inReach(page, 'Play', 'Sing and record')
  await checkScreen(page, 'kid', 'Hear the singer')
  await tap(button(page, 'Play'))
  await expect.poll(async () => (await ytPlayers(page)).at(-1)?.playing, { timeout: 15_000 }).toBe(true)
  const video = (await ytPlayers(page)).at(-1)!
  expect(video.videoId).toBe(d.refs.find((r) => r.role === 'listen')!.youtubeId)
  expect(seeksOf(video).every((s) => s === 0)).toBe(true)
  await expect(page.locator('.lyric-line.is-active')).toHaveCount(1, { timeout: 20_000 })
  await tap(button(page, 'Pause'))
  await tap(button(page, 'Sing and record'))
  await expectRoute(page, '/sing/song')
})

test('what she had is still there: her loops, her recordings, her tunes, and every old address', async ({ page }) => {
  test.setTimeout(120_000)
  const d = setUpSave()
  d.parts = [{ id: 'part-a', name: 'Verse 1, line 2', source: 'ref-original', from: 4, to: 6, done: [0.5], createdAt: '2030-01-01T00:00:00.000Z' }]
  d.sections[0].lines[0].tune = { by: 'keys', notes: [[0, 0.5, 62], [0.5, 0.5, 64], [1, 0.8, 62]], at: d.sections[0].lines[0].time, on: `yt:${d.track.standInYoutubeId}` }
  await seedSave(page, d)
  for (const old of ['/sing/sec-1/loops', '/sing/sec-1/loop/part-a', '/sing/sec-1/loop/gone']) {
    await page.goto(`./#${old}`)
    await expectRoute(page, '/sing/sec-1/record')
    await expect(button(page, 'Record my voice')).toBeVisible()
  }
  // A part with no tune goes straight to the page.
  await page.goto('./#/sing/sec-2')
  await expect(page.locator('[data-screen="sing-record"]')).toBeVisible()
  await page.goto('./#/room')
  await expect(page.locator('.my-part')).toHaveCount(1)
  expect((await readSave(page)).parts).toEqual(d.parts)

  // The tunes are under More.
  await page.goto('./#/today')
  await openMore(page)
  await tap(button(page, 'Learn a tune'))
  await expectRoute(page, '/sing')
  await checkScreen(page, 'kid', 'Learn a tune')
  await expect(button(page, 'Verse 1')).toBeVisible()
  await expect(button(page, 'Chorus')).toHaveCount(0)
  await tap(button(page, 'Verse 1'))
  await expect(page.locator('.sing-count')).toHaveText('Line 1 of 1')
  await page.goto('./#/sing')
  await tap(button(page, 'Start'))
  await expectRoute(page, '/sing/copy')
})
