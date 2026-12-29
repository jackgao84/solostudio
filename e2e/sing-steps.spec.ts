/**
 * Version 1.18: singing in steps, on her iPad.
 *  - Every part has the same steps, always on show: sing along, my loops, record it all.
 *  - My loops: she taps the first and the last line, hears it, saves it, and sings it over her music; she is
 *    recorded and hears herself straight after. Nothing is said about how it went, and a loop's goes aren't kept.
 *  - Saved loops are there next time, one after another, and in the practice room.
 *  - A part with no lines: Loop start and Loop end.
 *  - Record my voice is on the practice steps, and she gets back to the step she was on.
 * No real microphone is ever used: see singer.ts.
 */
import type { Page } from '@playwright/test'
import type { SaveData, TuneNote } from '../src/storage/schema'
import { assertYouTubeRules, checkScreen, expectRoute, holdGate, loadTrack, openMore, readMedia, readSave, seedSave, setUpSave, tap, ytPlayers } from './helpers'
import { lyricLine } from '../tests/fixtures/placeholders'
import { expect, loseMic, mic, refuseMic, sing, test } from './singer'

const now = (page: Page) => page.locator('.sing-now')
const step = (page: Page, name: string) => page.locator('.sing-steps').getByRole('button', { name, exact: true })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const line = (page: Page, n: number) => page.locator('.loop-line').nth(n - 1)
const takes = async (page: Page) => (await readMedia(page)).filter((m) => m.kind === 'take')

/** The button she needs is on screen as the page opens, whichever way the iPad is held. */
async function inReach(page: Page, name: string): Promise<void> {
  const b = (await button(page, name).last().boundingBox())!
  expect(b.y, `${name} is on screen`).toBeGreaterThanOrEqual(0)
  expect(b.y + b.height, `${name} is on screen without scrolling`).toBeLessThanOrEqual(page.viewportSize()!.height)
}

async function stepsOn(page: Page, names: string[], current: string): Promise<void> {
  await expect(page.locator('.sing-steps').getByRole('button')).toHaveText(names.map((n, i) => `${i + 1}${n}`))
  await expect(page.locator('.sing-steps [aria-current="step"]')).toHaveCount(1)
  await expect(step(page, current)).toHaveAttribute('aria-current', 'step')
}
const THREE = ['Sing along', 'My loops', 'Record it all']

/** Two lines of Verse 1 picked, saved, and the page to sing them on. */
async function makeLoop(page: Page, first: number, last: number): Promise<void> {
  await expect(now(page)).toHaveText('Tap the first line you want to sing.')
  await tap(line(page, first))
  await tap(line(page, last))
  await tap(button(page, 'Save my loop'))
  await expectRoute(page, /^\/sing\/sec-1\/loop\/part-/)
}

/** One go at the loop on the page: the count-in, singing, and it stops by itself. */
async function oneGo(page: Page, start: string): Promise<void> {
  await tap(button(page, start))
  await expect(page.locator('.count-in')).toHaveText('5', { timeout: 10_000 })
  await expect(page.locator('.rec-dot')).toBeVisible({ timeout: 10_000 })
  await sing(page, [[1.5, 1, 62], [3, 1, 64]])
  await expect(now(page)).toHaveText('Here you are. Listen…', { timeout: 30_000 })
}

test('a part opens on sing along, with its steps always on show', async ({ page }) => {
  await seedSave(page, setUpSave())
  await page.goto('./#/today')
  await openMore(page)
  await tap(button(page, 'Sing'))
  await checkScreen(page, 'kid', 'Sing')
  await tap(button(page, 'Verse 1'))
  await expectRoute(page, '/sing/sec-1/along')
  await stepsOn(page, THREE, 'Sing along')
  await assertYouTubeRules(page, 'Sing along')
  await expect(page.locator('.lyric-line')).toHaveCount(4)
  await checkScreen(page, 'kid', 'Sing along')
  await inReach(page, 'Play')

  // The count-in, then the video with the singer from its place, with the words lighting up.
  await tap(button(page, 'Play'))
  await expect(page.locator('.count-in')).toHaveText('5', { timeout: 10_000 })
  await expect(page.locator('.lyric-line.is-active')).toHaveCount(1, { timeout: 15_000 })
  const [video] = await ytPlayers(page)
  expect(video.videoId).toBe((await readSave(page)).refs.find((r) => r.role === 'listen')!.youtubeId)
  await tap(button(page, 'Pause'))
  // Nothing listens on this step.
  expect(await mic(page)).toMatchObject({ asked: 0, open: 0 })

  await tap(button(page, 'Next: My loops'))
  await expectRoute(page, '/sing/sec-1/loops')
  await stepsOn(page, THREE, 'My loops')
  await tap(step(page, 'Record it all'))
  await expectRoute(page, '/sing/sec-1/record')
  await stepsOn(page, THREE, 'Record it all')
  await expect(button(page, 'Record my voice')).toBeVisible()
  await inReach(page, 'Record my voice')
  await checkScreen(page, 'kid', 'Record it all')
  await tap(step(page, 'Sing along'))
  await expectRoute(page, '/sing/sec-1/along')
})

test('a video with the singer that nobody has marked: it opens near her part and she finds it herself', async ({ page }) => {
  const d = setUpSave()
  d.track.standInYoutubeId = d.refs.find((r) => r.role === 'karaoke')!.youtubeId
  for (const s of d.sections) s.refs = {}
  await seedSave(page, d)
  await page.goto('./#/sing/sec-2/along')
  await expect(page.getByText('Your part is close to here. If it isn’t, move the video to it, then tap Loop start and Loop end.')).toBeVisible()
  await expect(button(page, 'Loop start')).toBeVisible()
  await tap(button(page, 'Play'))
  await expect.poll(async () => (await ytPlayers(page))[0]?.playing, { timeout: 15_000 }).toBe(true)
  const at = (await ytPlayers(page))[0] as unknown as { seeks: number[] }
  // Chorus starts at 10 seconds of her music.
  expect(at.seeks.at(-1)).toBe(5)
  // Its times aren't known on this video, so no line pretends to be the one being sung.
  await page.waitForTimeout(1500)
  await expect(page.locator('.lyric-line.is-active')).toHaveCount(0)
  await checkScreen(page, 'kid', 'Sing along, not marked')
})

test('she picks lines, hears them, saves the loop, sings it, and hears herself straight after', async ({ page }) => {
  test.setTimeout(150_000)
  await seedSave(page, setUpSave())
  const before = await readSaveAfter(page, './#/sing/sec-1/loops')
  await expect(now(page)).toHaveText('Tap the first line you want to sing.')
  await expect(page.locator('.loop-line')).toHaveCount(4)
  await expect(button(page, 'Save my loop')).toHaveCount(0)
  await checkScreen(page, 'kid', 'My loops, before')
  await tap(line(page, 2))
  await expect(now(page)).toHaveText('Now tap the last line. For just one line, tap it again.')
  await expect(page.locator('.loop-line[aria-pressed="true"]')).toHaveCount(1)
  await tap(line(page, 3))
  await expect(now(page)).toHaveText('That’s your loop. Hear it, then save it.')
  await expect(page.locator('.loop-line[aria-pressed="true"]')).toHaveCount(2)
  await checkScreen(page, 'kid', 'My loops, picked')
  await inReach(page, 'Hear it')
  await inReach(page, 'Save my loop')

  // Heard on her own music, from just before the first line to the end of the last one.
  await tap(button(page, 'Hear it'))
  await expect.poll(async () => (await ytPlayers(page))[0]?.playing, { timeout: 15_000 }).toBe(true)
  expect(((await ytPlayers(page))[0] as unknown as { seeks: number[] }).seeks.at(-1)).toBeCloseTo(before.sections[0].lines[1].time! - 1.5, 2)
  await expect.poll(async () => (await ytPlayers(page))[0]?.playing, { timeout: 15_000 }).toBe(false)
  await expect(button(page, 'Hear it')).toBeVisible()
  // A mistake costs one tap.
  await tap(button(page, 'Pick again'))
  await expect(now(page)).toHaveText('Tap the first line you want to sing.')
  await expect(page.locator('.loop-line[aria-pressed="true"]')).toHaveCount(0)
  await makeLoop(page, 2, 3)

  const [kept] = (await readSave(page)).parts
  expect(kept).toMatchObject({ name: 'Verse 1, lines 2 to 3', source: 'ref-original', from: before.sections[0].lines[1].time, to: before.sections[0].lines[3].time, done: [] })
  await stepsOn(page, THREE, 'My loops')
  await expect(page.locator('.lyric-line')).toHaveCount(2)
  await expect(page.locator('.lyric-line').first()).toContainText(before.sections[0].lines[1].lyric)
  await checkScreen(page, 'kid', 'a loop, before')
  await inReach(page, 'Record my voice')

  await oneGo(page, 'Record my voice')
  // It plays by itself: the microphone is off, the video is quiet, and nothing was kept.
  expect(await mic(page)).toMatchObject({ asked: 1, open: 0 })
  expect((await ytPlayers(page)).every((p) => !p.playing)).toBe(true)
  expect(await takes(page)).toEqual([])
  await expect(button(page, 'Pause')).toBeVisible()
  await expect(now(page)).toHaveText('Go again, or sing another loop.', { timeout: 30_000 })
  await expect(page.getByText('These goes aren’t kept. Record it all to keep your singing.')).toBeVisible()
  await checkScreen(page, 'kid', 'a loop, after her go')
  await inReach(page, 'Again')
  // Never a word or a number about how she sang.
  expect(await page.locator('[data-screen]').innerText()).not.toMatch(/\d+ ?%|\bscore|\bpoints|well done|great|higher|lower/i)
  await tap(button(page, 'Hear it back'))
  await expect(button(page, 'Pause')).toBeVisible()
  // Again starts straight away, in the middle of hearing it too.
  await oneGo(page, 'Again')
  expect(await mic(page)).toMatchObject({ asked: 2, open: 0 })

  // Leaving in the middle lets the microphone go, and brings nothing back.
  await tap(button(page, 'Again'))
  await expect(page.locator('.rec-dot')).toBeVisible({ timeout: 15_000 })
  await tap(step(page, 'My loops'))
  await expectRoute(page, '/sing/sec-1/loops')
  await expect.poll(async () => (await mic(page)).open).toBe(0)
  await page.waitForTimeout(1500)
  await expectRoute(page, '/sing/sec-1/loops')
  expect(await takes(page)).toEqual([])
})

async function readSaveAfter(page: Page, url: string): Promise<SaveData> {
  await page.goto(url)
  return readSave(page)
}

test('with her track as a file she hears her voice with the music, straight after', async ({ page }) => {
  test.setTimeout(150_000)
  // How long each sound that is started lasts, in seconds.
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
  await loadTrack(page, 20)
  await page.goto('./#/sing/sec-1/loops')
  await makeLoop(page, 2, 2)
  expect((await readSave(page)).parts[0]).toMatchObject({ name: 'Verse 1, line 2', source: 'track' })
  await expect(page.locator('iframe')).toHaveCount(0)
  await oneGo(page, 'Record my voice')
  const lasts = await page.evaluate(() => (window as unknown as { __lasts: number[] }).__lasts.at(-1)!)
  // One line of 1.6 seconds, with the moment of music before it: not the count-in, and not the whole part.
  expect(lasts).toBeGreaterThan(2.9)
  expect(lasts).toBeLessThan(5)
  expect(await takes(page)).toEqual([])
})

test('her loops are there next time, one after another, in the practice room too, and she can delete one', async ({ page }) => {
  test.setTimeout(120_000)
  await seedSave(page, setUpSave())
  await page.goto('./#/sing/sec-1/loops')
  await makeLoop(page, 1, 1)
  // The only one: there is no next.
  await expect(button(page, 'Next loop')).toHaveCount(0)
  await tap(step(page, 'My loops'))
  await expect(page.locator('.sing-loop-row')).toHaveCount(1)
  await tap(button(page, 'Make a new loop'))
  await makeLoop(page, 3, 4)
  await page.reload()
  await page.goto('./#/sing/sec-1/loops')
  await expect(page.locator('.sing-loop-row__name')).toHaveText(['Verse 1, line 1', 'Verse 1, lines 3 to 4'])
  // Her loops come first: the lines wait until she asks for them.
  await expect(page.locator('.loop-line')).toHaveCount(0)
  await checkScreen(page, 'kid', 'My loops, with two')
  // The same lines again are the same loop.
  await tap(button(page, 'Make a new loop'))
  await makeLoop(page, 1, 1)
  expect((await readSave(page)).parts).toHaveLength(2)
  await tap(button(page, 'Next loop'))
  await expect(page.locator('.sing-loop__name')).toHaveText('Verse 1, lines 3 to 4')
  await tap(button(page, 'Next loop'))
  await expect(page.locator('.sing-loop__name')).toHaveText('Verse 1, line 1')

  await page.goto('./#/room')
  await expect(page.locator('.my-part__name')).toHaveText(['Verse 1, line 1', 'Verse 1, lines 3 to 4'])
  await expect(page.locator('.my-part__meta').first()).toHaveText('On Original')

  // Another part has none of them.
  await page.goto('./#/sing/sec-2/loops')
  await expect(page.locator('.sing-loop-row')).toHaveCount(0)
  await page.goto('./#/sing/sec-1/loops')
  const row = page.locator('.sing-loop-row').first()
  await tap(row.getByRole('button', { name: 'Delete Verse 1, line 1' }))
  await expect(page.locator('.sing-loop-row')).toHaveCount(2)
  await tap(row.getByRole('button', { name: 'Yes, delete it' }))
  await expect(page.locator('.sing-loop-row__name')).toHaveText(['Verse 1, lines 3 to 4'])
  await tap(button(page, 'Sing Verse 1, lines 3 to 4'))
  await expectRoute(page, /^\/sing\/sec-1\/loop\/part-/)
  // A loop that isn't there any more goes back to her loops.
  await page.goto('./#/sing/sec-1/loop/part-gone')
  await expectRoute(page, '/sing/sec-1/loops')
})

test('with a long verse the lines stay under her finger, and what to do next comes to her', async ({ page }) => {
  const d = setUpSave()
  const span = d.sections[0].track
  const [first] = d.sections[0].lines
  const each = (span.end! - span.start!) / 14
  d.sections[0].lines = Array.from({ length: 14 }, (_, i) => ({ ...first, id: `long-${i}`, lyric: lyricLine(i + 1, 'Verse 1'), time: span.start! + i * each }))
  await seedSave(page, d)
  await page.goto('./#/sing/sec-1/loops')
  await expect(page.locator('.loop-line')).toHaveCount(14)
  await expect(page.locator('iframe')).toHaveCount(1)
  // Several lines show as the page opens, with what to do above them.
  await expect(line(page, 4)).toBeInViewport({ ratio: 1 })
  await expect(now(page)).toBeInViewport({ ratio: 1 })
  const top = async () => Math.round((await line(page, 1).boundingBox())!.y)
  const before = await top()
  await tap(line(page, 1))
  await expect(now(page)).toHaveText('Now tap the last line. For just one line, tap it again.')
  expect(await top()).toBe(before)
  await tap(line(page, 2))
  await expect(now(page)).toHaveText('That’s your loop. Hear it, then save it.')
  expect(await top()).toBe(before)
  // A last line far down: the buttons are on screen without her looking for them.
  await tap(button(page, 'Pick again'))
  await tap(line(page, 1))
  await line(page, 14).scrollIntoViewIfNeeded()
  await tap(line(page, 14))
  await expect(now(page)).toBeInViewport({ ratio: 1 })
  await expect(button(page, 'Hear it')).toBeInViewport({ ratio: 1 })
  await expect(button(page, 'Save my loop')).toBeInViewport({ ratio: 1 })
  await assertYouTubeRules(page, 'My loops, a long verse')
  await checkScreen(page, 'kid', 'My loops, a long verse')
})

test('a loop a little out is moved with the arrows before it is saved', async ({ page }) => {
  await seedSave(page, setUpSave())
  const d = await readSaveAfter(page, './#/sing/sec-1/loops')
  await tap(line(page, 2))
  await tap(line(page, 2))
  await tap(button(page, 'Loop start earlier'))
  await tap(button(page, 'Loop end later'))
  await tap(button(page, 'Loop end later'))
  await tap(button(page, 'Save my loop'))
  await expectRoute(page, /^\/sing\/sec-1\/loop\/part-/)
  const [p] = (await readSave(page)).parts
  expect(p.from).toBeCloseTo(d.sections[0].lines[1].time! - 0.2, 5)
  expect(p.to).toBeCloseTo(d.sections[0].lines[2].time! + 0.4, 5)
  // Still that line's loop.
  expect(p.name).toBe('Verse 1, line 2')
  await expect(page.locator('.lyric-line')).toHaveCount(1)
})

test('a part with no lines: Loop start and Loop end while the music plays', async ({ page }) => {
  test.setTimeout(120_000)
  const d = setUpSave()
  d.sections[0].lines = []
  await seedSave(page, d)
  await page.goto('./#/sing/sec-1/loops')
  await expect(now(page)).toHaveText('Play your music. Tap Loop start where you want to begin, and Loop end where you want to stop.')
  await checkScreen(page, 'kid', 'My loops, no lines')
  await tap(button(page, 'Play'))
  await expect.poll(async () => (await ytPlayers(page))[0]?.playing, { timeout: 15_000 }).toBe(true)
  await page.waitForTimeout(2500)
  await tap(button(page, 'Loop start'))
  await page.waitForTimeout(1500)
  await tap(button(page, 'Loop end'))
  await expect(now(page)).toHaveText('That’s your loop. Hear it, then save it.')
  await tap(button(page, 'Save my loop'))
  await expectRoute(page, /^\/sing\/sec-1\/loop\/part-/)
  await expect(page.locator('.sing-loop__name')).toHaveText('Verse 1, loop 1')
  await expect(page.locator('.lyric-line')).toHaveCount(0)
  await oneGo(page, 'Record my voice')
})

test('no music yet, and the microphone refused or taken away: she is told, and can carry on', async ({ page }) => {
  test.setTimeout(120_000)
  const none = setUpSave()
  none.track.standInYoutubeId = ''
  none.refs = none.refs.filter((r) => r.role === 'mirrored')
  await seedSave(page, none)
  for (const where of ['along', 'loops', 'record']) {
    await page.goto(`./#/sing/sec-1/${where}`)
    await expect(page.getByText('A grown-up needs to add your music before you can sing with it.')).toBeVisible()
    await checkScreen(page, 'kid', `no music, ${where}`)
  }
  await seedSave(page, setUpSave())
  await page.goto('./#/sing/sec-1/loops')
  await makeLoop(page, 2, 3)
  await refuseMic(page, true)
  await tap(button(page, 'Record my voice'))
  await expect(now(page)).toHaveText('The microphone didn’t start. A grown-up can check the microphone settings.')
  await refuseMic(page, false)
  await tap(button(page, 'Try again'))
  await expect(page.locator('.rec-dot')).toBeVisible({ timeout: 15_000 })
  await page.waitForTimeout(3000)
  // What she had sung by then is played to her.
  await loseMic(page)
  await expect(now(page)).toHaveText('Here you are. Listen…', { timeout: 30_000 })
})

test('a part with tunes kept begins with the tune, and then has the same steps', async ({ page }) => {
  const TUNE: TuneNote[] = [[0, 0.5, 62], [0.5, 0.5, 64], [1, 0.8, 62]]
  const d = setUpSave()
  d.sections[0].lines[0].tune = { by: 'keys', notes: TUNE, at: d.sections[0].lines[0].time, on: `yt:${d.track.standInYoutubeId}` }
  await seedSave(page, d)
  await page.goto('./#/sing')
  await tap(button(page, 'Verse 1'))
  await expectRoute(page, '/sing/sec-1')
  const four = ['Learn the tune', ...THREE]
  await stepsOn(page, four, 'Learn the tune')
  await inReach(page, 'Listen')
  await checkScreen(page, 'kid', 'Learn the tune')
  await tap(step(page, 'My loops'))
  await stepsOn(page, four, 'My loops')
  await tap(step(page, 'Record it all'))
  await stepsOn(page, four, 'Record it all')
  await inReach(page, 'Record my voice')
})

test('Record my voice is on the practice steps, and she gets back to the step she was on', async ({ page }) => {
  test.setTimeout(120_000)
  await seedSave(page, setUpSave())
  for (const rung of ['rap-listen', 'rap-memory-100', 'together-mark-75']) {
    await page.goto(`./#/practice/sec-1/${rung}`)
    await expect(button(page, 'Record my voice')).toBeVisible()
    await inReach(page, 'Record my voice')
  }
  await page.goto('./#/practice/sec-1/rap-listen')
  await checkScreen(page, 'kid', 'a practice step with Record my voice')
  await tap(button(page, 'Record my voice'))
  await expectRoute(page, '/sing/sec-1/record')
  await tap(step(page, 'My loops'))
  await tap(button(page, 'Back to my practice'))
  await expectRoute(page, '/practice/sec-1/rap-listen')
  // Dancing has no voice to record.
  await page.goto('./#/practice/sec-1/dance-watch')
  await expect(button(page, 'I did it')).toBeVisible()
  await expect(button(page, 'Record my voice')).toHaveCount(0)
  // From More there is no practice to go back to.
  await page.goto('./#/sing')
  await tap(button(page, 'Verse 1'))
  await expectRoute(page, '/sing/sec-1/along')
  await expect(button(page, 'Back to my practice')).toHaveCount(0)
})

test('in today’s practice: record, hear it, and carry on where she was', async ({ page }) => {
  test.setTimeout(120_000)
  await seedSave(page, setUpSave())
  await page.goto('./#/today')
  await tap(page.getByRole('button', { name: 'Start today’s practice' }))
  // Whichever step of today is the first with her voice.
  const rec = button(page, 'Record my voice')
  await expect(async () => {
    if (await rec.isVisible()) return
    await tap(button(page, 'Next'))
    await page.waitForTimeout(300)
    expect(await rec.isVisible()).toBe(true)
  }).toPass({ timeout: 60_000 })
  const was = await page.evaluate(() => location.hash)
  expect(was).toContain('session=1')
  await tap(rec)
  await expectRoute(page, /^\/sing\/sec-\d\/record$/)
  await tap(rec)
  await expect(page.locator('.rec-dot')).toBeVisible({ timeout: 15_000 })
  await page.waitForTimeout(3000)
  await tap(button(page, 'Stop'))
  await expectRoute(page, /^\/sing\/back\/take-/)
  await tap(button(page, 'Back to my practice'))
  expect(await page.evaluate(() => location.hash)).toBe(was)
  // Still today's practice: Next goes on.
  await expect(button(page, 'Next')).toBeVisible()
})

test('a karaoke step in the practice room has Record my voice too', async ({ page }) => {
  const d = setUpSave()
  for (const s of d.sections) delete s.refs['ref-karaoke']
  await seedSave(page, d)
  await page.goto('./#/practice/sec-1/rap-fade')
  await expectRoute(page, '/room')
  await tap(button(page, 'Record my voice'))
  await expectRoute(page, '/sing/sec-1/record')
  await tap(button(page, 'Back to my practice'))
  await expectRoute(page, '/room')
  await expect(page.locator('.room-step')).toBeVisible()
  // The practice room by itself is for any video: there is no part to record.
  await page.goto('./#/room')
  await expect(page.getByRole('heading', { name: 'Practice room' })).toBeVisible()
  await expect(button(page, 'Record my voice')).toHaveCount(0)
})

test('she is told when to come in: at her line, not at the end of the count', async ({ page }) => {
  await seedSave(page, setUpSave())
  await page.goto('./#/sing/sec-1/loops')
  await makeLoop(page, 2, 3)
  await expect(now(page)).toHaveText('Sing when your line lights up. You hear yourself straight after.')
  // With no words to light up, she sings with the music.
  const d = setUpSave()
  d.sections[0].lines = []
  const at = d.sections[0].track.start!
  d.parts = [{ id: 'part-own', name: 'My bit', source: 'ref-original', from: at + 1, to: at + 4, done: [], createdAt: '2026-01-01T00:00:00.000Z' }]
  await seedSave(page, d)
  await page.goto('./#/sing/sec-1/loop/part-own')
  await expect(now(page)).toHaveText('Sing with your music. You hear yourself straight after.')
})

test('a very long loop: she is told it records two minutes', async ({ page }) => {
  const d = setUpSave()
  d.sections[0].track = { start: null, end: null }
  d.parts = [{ id: 'part-long', name: 'Nearly all of it', source: 'ref-original', from: 100, to: 400, done: [], createdAt: '2026-01-01T00:00:00.000Z' }]
  await seedSave(page, d)
  await page.goto('./#/sing/sec-1/loop/part-long')
  await expect(page.getByText('This part is long. It records the first two minutes.')).toBeVisible()
  await expect(button(page, 'Record my voice')).toBeVisible()
})

test('once she has gone somewhere else, the way back to an old practice step is gone too', async ({ page }) => {
  await seedSave(page, setUpSave())
  await page.goto('./#/practice/sec-1/rap-listen')
  await tap(button(page, 'Record my voice'))
  await expect(button(page, 'Back to my practice')).toBeVisible()
  await tap(button(page, 'Today'))
  await expectRoute(page, '/today')
  // As from My clips: straight to a singing page, without going through the list of parts.
  await page.evaluate(() => (location.hash = '#/sing/sec-1/record'))
  await expectRoute(page, '/sing/sec-1/record')
  await expect(button(page, 'Record my voice')).toBeVisible()
  await expect(button(page, 'Back to my practice')).toHaveCount(0)
})
