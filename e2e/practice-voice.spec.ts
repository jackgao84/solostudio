/**
 * Version 1.20: her voice is recorded by itself while she practises, on the four steps where the voice is hers.
 *  - Practice goes on just as it did: a small red dot is all there is to see. When she pauses, she can hear herself or
 *    save it. It never plays by itself, and nothing is kept unless she saves it.
 *  - The microphone is only open while she practises. Refused, or taken away, it is never in her way.
 *  - No other step listens, and a grown-up can turn it off.
 * No real microphone is ever used: see singer.ts.
 */
import type { Page } from '@playwright/test'
import type { SaveData } from '../src/storage/schema'
import { progressOf, tickStep } from '../src/model/progress'
import { checkScreen, expectRoute, holdGate, openMore, readMedia, readSave, seedSave, setUpSave, tap, ytPlayers } from './helpers'
import { expect, loseMic, mic, refuseMic, sing, test } from './singer'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const dot = (page: Page) => page.getByRole('img', { name: 'Recording your voice' })
const takes = async (page: Page) => (await readMedia(page)).filter((m) => m.kind === 'take')
const playing = (page: Page) => expect.poll(async () => (await ytPlayers(page)).at(-1)?.playing, { timeout: 20_000 }).toBe(true)

/** Short parts, so a go is soon over. */
function short(): SaveData {
  const d = setUpSave()
  for (const s of d.sections) {
    s.track.end = s.track.start! + 5
    for (const r of Object.values(s.refs)) r.end = r.start! + 5
  }
  return d
}
async function step(page: Page, id: string, d: SaveData = short()): Promise<void> {
  await seedSave(page, d)
  await page.goto(`./#/practice/sec-1/${id}`)
  await expect(button(page, 'Play')).toBeVisible()
}
async function onScreen(page: Page, ...names: string[]): Promise<void> {
  for (const name of names) {
    const b = (await button(page, name).boundingBox())!
    expect(b.y + b.height, `${name} is on screen without scrolling`).toBeLessThanOrEqual(page.viewportSize()!.height)
  }
}

test('she practises, pauses, hears herself, and saves it if she wants to', async ({ page }) => {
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
  await step(page, 'rap-memory-100')
  expect(await mic(page)).toMatchObject({ asked: 0, open: 0 })
  await expect(dot(page)).toBeHidden()
  await expect(button(page, 'Hear me')).toHaveCount(0)

  await tap(button(page, 'Play'))
  await expect(page.locator('.count-in')).toHaveText('5', { timeout: 10_000 })
  expect(await mic(page)).toEqual({ asked: 1, open: 1, constraints: [{ audio: { echoCancellation: false, channelCount: 1 } }] })
  await expect(dot(page)).toBeVisible()
  await playing(page)
  await sing(page, [[0.5, 1.5, 62], [2.5, 1.5, 64]])
  await checkScreen(page, 'kid', 'practice with the red dot')
  const places = await Promise.all(['Pause', 'Again', 'I did it'].map((n) => button(page, n).boundingBox()))
  // It goes round as always, on the same microphone.
  await expect(page.locator('.count-in')).toHaveText('6', { timeout: 20_000 })
  expect(await mic(page)).toMatchObject({ asked: 1, open: 1 })
  await page.evaluate(() => void ((window as unknown as { __lasts: number[] }).__lasts.length = 0))

  await tap(button(page, 'Pause'))
  await expect(button(page, 'Hear me')).toBeVisible()
  await expect(button(page, 'Save')).toBeVisible()
  await expect(dot(page)).toBeHidden()
  expect(await mic(page)).toMatchObject({ asked: 1, open: 0 })
  await onScreen(page, 'Hear me', 'Save')
  // Her usual buttons stayed where they were.
  expect(await Promise.all(['Play', 'Again', 'I did it'].map((n) => button(page, n).boundingBox()))).toEqual(places)
  await checkScreen(page, 'kid', 'practice, paused, with Hear me and Save')
  // Nothing plays by itself, and nothing is kept.
  await page.waitForTimeout(1200)
  expect(await page.evaluate(() => (window as unknown as { __lasts: number[] }).__lasts.filter((s) => s > 3))).toEqual([])
  expect(await takes(page)).toEqual([])

  // The whole go she finished, not the one that had not begun: seven seconds of music and her last note.
  await tap(button(page, 'Hear me'))
  await expect(button(page, 'Stop')).toBeVisible()
  await expect(page.locator('.lyric-line.is-active')).toHaveCount(1, { timeout: 15_000 })
  const [lasts] = await page.evaluate(() => (window as unknown as { __lasts: number[] }).__lasts.filter((s) => s > 3))
  expect(lasts).toBeGreaterThan(6.5)
  expect(lasts).toBeLessThan(9)
  await tap(button(page, 'Stop'))
  await expect(button(page, 'Hear me')).toBeVisible()

  await tap(button(page, 'Save'))
  await expect(button(page, 'Saved')).toBeDisabled()
  await expect(page.getByText('It’s in My clips. It stays on this iPad.')).toBeVisible()
  expect((await takes(page)).map((t) => t.group)).toEqual(['section:sec-1'])
  await checkScreen(page, 'kid', 'practice, saved')
  await page.goto('./#/clips')
  await tap(button(page, 'Hear it back'))
  await expect(button(page, 'Hear it back')).toBeEnabled({ timeout: 30_000 })
})

test('not saved, the next go takes its place, and it is gone when she leaves', async ({ page }) => {
  test.setTimeout(150_000)
  await step(page, 'rap-say')
  await tap(button(page, 'Play'))
  await playing(page)
  await page.waitForTimeout(3500)
  await tap(button(page, 'Pause'))
  await expect(button(page, 'Hear me')).toBeVisible()
  // Hearing it, then going on: her voice stops, and the microphone is hers again.
  await tap(button(page, 'Hear me'))
  await expect(button(page, 'Stop')).toBeVisible()
  await tap(button(page, 'Play'))
  await expect(button(page, 'Stop')).toHaveCount(0)
  await expect(button(page, 'Hear me')).toHaveCount(0)
  await expect(dot(page)).toBeVisible()
  expect(await mic(page)).toMatchObject({ asked: 2, open: 1 })
  // Leaving in the middle lets the microphone go, and keeps nothing.
  await tap(button(page, 'I did it'))
  await expectRoute(page, '/practice/sec-1/rap-fade')
  expect(await mic(page)).toMatchObject({ asked: 2, open: 0 })
  await expect(button(page, 'Hear me')).toHaveCount(0)
  expect(await takes(page)).toEqual([])
})

test('only the four steps where the voice is hers listen', async ({ page }) => {
  test.setTimeout(150_000)
  await seedSave(page, short())
  let asked = 0
  for (const [id, hers] of [['rap-listen', false], ['rap-say', true], ['rap-fade', true], ['rap-memory-75', true], ['together-mark-75', false], ['dance-follow-75', false]] as const) {
    await page.goto(`./#/practice/sec-1/${id}`)
    await tap(button(page, 'Play'))
    await expect(page.locator('.count-in')).toHaveText('5', { timeout: 10_000 })
    if (hers) asked++
    expect(await mic(page), id).toMatchObject({ asked, open: hers ? 1 : 0 })
    await expect(dot(page)).toBeVisible({ visible: hers })
  }
  await page.goto('./#/today')
  await expect.poll(async () => (await mic(page)).open).toBe(0)
})

test('the microphone refused or taken away is never in her way', async ({ page }) => {
  test.setTimeout(120_000)
  await step(page, 'rap-memory-100')
  await refuseMic(page, true)
  await tap(button(page, 'Play'))
  await playing(page)
  await expect(dot(page)).toBeHidden()
  await tap(button(page, 'Pause'))
  await expect(button(page, 'Hear me')).toHaveCount(0)
  // Said once is enough: the iPad doesn't ask again at every go.
  await tap(button(page, 'Play'))
  await playing(page)
  expect(await mic(page)).toMatchObject({ asked: 1, open: 0 })

  await page.reload()
  await tap(button(page, 'Play'))
  await playing(page)
  await expect(dot(page)).toBeVisible()
  await page.waitForTimeout(3000)
  await loseMic(page)
  await expect(dot(page)).toBeHidden()
  await expect(button(page, 'Pause')).toBeVisible()
  await tap(button(page, 'Pause'))
  // What it heard until then is still hers.
  await expect(button(page, 'Hear me')).toBeVisible()
})

test('a grown-up can turn it off', async ({ page }) => {
  await seedSave(page, short())
  await page.goto('./#/today')
  await holdGate(page)
  const on = page.getByRole('switch', { name: 'Record her voice while she practises' })
  await expect(on).toHaveAttribute('aria-checked', 'true')
  await checkScreen(page, 'grownup', 'the switch for recording in practice')
  await tap(on)
  await expect(on).toHaveAttribute('aria-checked', 'false')
  expect((await readSave(page)).settings.practiceVoice).toBe(false)
  await page.goto('./#/practice/sec-1/rap-memory-100')
  await tap(button(page, 'Play'))
  await playing(page)
  await expect(dot(page)).toBeHidden()
  await tap(button(page, 'Pause'))
  await expect(button(page, 'Hear me')).toHaveCount(0)
  expect(await mic(page)).toMatchObject({ asked: 0, open: 0 })
  // Her own button is still there.
  await expect(button(page, 'Record my voice')).toBeVisible()
})

test('in today’s practice, where the music starts by itself, and with the video big', async ({ page }) => {
  test.setTimeout(150_000)
  // She has done Listen and read already, so today's rap is hers to say.
  const d = short()
  for (const x of d.sections) d.progress[x.id] = tickStep(progressOf(d.progress, x.id), 'rap', 'rap-listen', '2030-01-01')
  await seedSave(page, d)
  await page.goto('./#/today')
  await tap(page.getByRole('button', { name: 'Start today’s practice' }))
  await expect(async () => {
    if (/\/practice\/sec-\d\/rap-(say|fade|memory)/.test(page.url())) return
    await tap(button(page, 'Next'))
    await page.waitForTimeout(300)
    expect(page.url()).toMatch(/\/practice\/sec-\d\/rap-(say|fade|memory)/)
  }).toPass({ timeout: 60_000 })
  await expect(dot(page)).toBeVisible({ timeout: 15_000 })
  expect((await mic(page)).open).toBe(1)
  await playing(page)
  await tap(button(page, 'Big video'))
  await expect(dot(page)).toBeInViewport()
  await page.waitForTimeout(3000)
  await tap(button(page, 'Pause'))
  await expect(button(page, 'Hear me')).toBeInViewport()
  await expect(button(page, 'Save')).toBeInViewport()
  await checkScreen(page, 'kid', 'practice in Big video, paused')
  await tap(button(page, 'Small video'))
  await tap(button(page, 'Next'))
  await expect.poll(async () => (await mic(page)).open).toBeLessThanOrEqual(1)
})

test('a karaoke step that opens in the practice room records her too; the room by itself doesn’t', async ({ page }) => {
  test.setTimeout(120_000)
  const d = short()
  for (const s of d.sections) delete s.refs['ref-karaoke']
  await seedSave(page, d)
  await page.goto('./#/practice/sec-1/rap-fade')
  await expectRoute(page, '/room')
  await tap(button(page, 'Play'))
  await playing(page)
  await expect(dot(page)).toBeVisible()
  await page.waitForTimeout(3000)
  await tap(button(page, 'Pause'))
  await expect(button(page, 'Hear me')).toBeVisible()
  await checkScreen(page, 'kid', 'the practice room, paused, with Hear me and Save')
  await tap(button(page, 'Save'))
  await expect.poll(async () => (await takes(page)).map((t) => t.group)).toEqual(['section:sec-1'])
  const { asked } = await mic(page)
  await page.goto('./#/today')
  await openMore(page)
  await tap(button(page, 'Practice room'))
  await tap(button(page, 'Play'))
  await playing(page)
  await expect(dot(page)).toBeHidden()
  expect(await mic(page)).toMatchObject({ asked, open: 0 })
})

test('with Bluetooth headphones it doesn’t listen: their microphone would make her music sound like a phone call', async ({ page }) => {
  test.setTimeout(120_000)
  await page.addInitScript(() => Object.defineProperty(MediaStreamTrack.prototype, 'label', { get: () => 'AirPods Pro' }))
  await step(page, 'rap-memory-100')
  await tap(button(page, 'Play'))
  await playing(page)
  await expect(dot(page)).toBeHidden()
  expect((await mic(page)).open).toBe(0)
  await page.waitForTimeout(3000)
  await tap(button(page, 'Pause'))
  await expect(button(page, 'Hear me')).toHaveCount(0)
  // It has seen which one it is: the music isn't disturbed at every go.
  const { asked } = await mic(page)
  await tap(button(page, 'Play'))
  await playing(page)
  await tap(button(page, 'Pause'))
  expect(await mic(page)).toMatchObject({ asked, open: 0 })
  // Her own button is still there: then she knows she is recording.
  await expect(button(page, 'Record my voice')).toBeVisible()
})
