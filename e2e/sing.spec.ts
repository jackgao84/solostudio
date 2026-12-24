/**
 * Version 1.16: Sing, on her iPad.
 *  - Copy the tune works with nothing set up. The microphone is asked for once, by itself, with the voice
 *    processing off, before anything sounds; and it is let go as soon as she leaves.
 *  - Line by line: soft tones play a kept tune; when she sings it back there is always one line of words, at
 *    most two arrows, never a number, and nothing about how she sang is kept.
 *  - When the microphone is refused or taken away she is told, and can carry on.
 *  - Record my voice: the count-in, the part, and it stops by itself. She hears it back, with Studio sound on or
 *    off, finds it in My clips, and can delete it. It works with a video for her music too.
 *  - A dance-only routine has no Sing.
 * No real microphone is ever used: see singer.ts.
 */
import type { Page } from '@playwright/test'
import type { SaveData, TuneNote } from '../src/storage/schema'
import { assertYouTubeRules, checkScreen, expectRoute, holdGate, loadTrack, openMore, readMedia, readSave, seedSave, setUpSave, tap } from './helpers'
import { expect, loseMic, mic, refuseMic, sing, test, type Note } from './singer'

const TUNE: TuneNote[] = [
  [0, 0.5, 62],
  [0.5, 0.5, 64],
  [1, 0.5, 66],
  [1.5, 0.5, 64],
  [2, 0.8, 62],
]
const off = (note: number, by: number): Note[] => TUNE.map(([start, long, semitone], i) => [start, long, semitone + (i === note ? by : 0)])
/** The button she needs is on screen as the page opens, whichever way the iPad is held. */
async function inReach(page: Page, name: string): Promise<void> {
  const b = (await page.getByRole('button', { name, exact: true }).last().boundingBox())!
  expect(b.y, `${name} is on screen`).toBeGreaterThanOrEqual(0)
  expect(b.y + b.height, `${name} is on screen without scrolling`).toBeLessThanOrEqual(page.viewportSize()!.height)
}
const words = (page: Page) => page.locator('.sing-now')
const tones = (page: Page) => page.evaluate(() => (window as unknown as { __solostudio: { sounds(): { name: string }[] } }).__solostudio.sounds().filter((s) => s.name === 'tune').length)

function withTunes(lines = 2): SaveData {
  const d = setUpSave()
  for (const l of d.sections[0].lines.slice(0, lines)) l.tune = { by: 'keys', notes: TUNE, at: l.time, on: `yt:${d.track.standInYoutubeId}` }
  return d
}

/** Hear the line, then sing these notes when it is her turn; gives the line of words she got. */
async function turn(page: Page, start: string, notes: Note[] | null): Promise<string> {
  await tap(page.getByRole('button', { name: start, exact: true }))
  await expect(words(page)).toHaveText('Your turn', { timeout: 15_000 })
  await page.waitForTimeout(500)
  if (notes) await sing(page, notes)
  await expect(page.getByRole('button', { name: 'Again', exact: true })).toBeVisible({ timeout: 20_000 })
  return (await words(page).textContent()) ?? ''
}

test('copy the tune: nothing to set up, the microphone asked for once and let go', async ({ page }) => {
  await seedSave(page, setUpSave())
  await page.goto('./#/today')
  await openMore(page)
  await tap(page.getByRole('button', { name: 'Sing', exact: true }))
  await expectRoute(page, '/sing')
  await checkScreen(page, 'kid', 'Sing')
  await tap(page.getByRole('button', { name: 'Start', exact: true }))
  await expectRoute(page, '/sing/copy')
  await expect(page.locator('.sing-count')).toHaveText('Tune 1 of 5')
  await expect(page.locator('.tune__box')).toHaveCount(3)
  await checkScreen(page, 'kid', 'Copy the tune, before')
  expect(await mic(page)).toMatchObject({ asked: 0, open: 0 })
  expect(await tones(page)).toBe(0)

  // A child who only listens is asked, kindly, to come closer; then told nothing twice.
  expect(await turn(page, 'Listen', null)).toBe('The iPad didn’t catch that one. Come a bit closer and try again.')
  expect(await mic(page)).toEqual({ asked: 1, open: 1, constraints: [{ audio: { echoCancellation: false, channelCount: 1 } }] })
  expect(await turn(page, 'Again', null)).toBe('Sing it again, or go on to the next one.')
  await checkScreen(page, 'kid', 'Copy the tune, after her turn')
  await expect(page.locator('.tune__arrow')).toHaveCount(0)
  await tap(page.getByRole('button', { name: 'Next', exact: true }))
  await expect(page.locator('.sing-count')).toHaveText('Tune 2 of 5')
  expect(await mic(page)).toMatchObject({ asked: 1, open: 1 })
  // Leaving in the middle of a tune lets the microphone go.
  await tap(page.locator('.topbar').getByRole('button', { name: 'Sing', exact: true }))
  await expectRoute(page, '/sing')
  expect(await mic(page)).toMatchObject({ asked: 1, open: 0 })
})

test('line by line: which way the tune goes, never a number, and nothing kept', async ({ page }) => {
  test.setTimeout(120_000)
  await seedSave(page, withTunes())
  await page.goto('./#/sing')
  const before = await readSave(page)
  await tap(page.getByRole('button', { name: before.sections[0].name, exact: true }))
  await expectRoute(page, '/sing/sec-1')
  await expect(page.locator('.sing-count')).toHaveText('Line 1 of 2')
  await expect(page.locator('.sing-line')).toHaveText(before.sections[0].lines[0].lyric)
  await checkScreen(page, 'kid', 'Line by line, before')
  await inReach(page, 'Listen')

  expect(await turn(page, 'Listen', off(-1, 0))).toBe('You sang the tune!')
  await expect(page.locator('.tune__voice').first()).toBeAttached()
  await expect(page.locator('.tune__arrow')).toHaveCount(0)
  // An octave lower is the same tune.
  expect(await turn(page, 'Again', TUNE.map(([start, long, s]) => [start, long, s - 12]))).toBe('You sang the tune!')
  // One note too low: the tune goes higher there. One arrow, over that note.
  expect(await turn(page, 'Again', off(2, -2))).toBe('The tune goes a little higher here. Try that bit again.')
  await expect(page.locator('.tune__arrow')).toHaveCount(1)
  await expect(page.locator('.tune__arrow')).toHaveAttribute('data-way', 'higher')
  await expect(page.locator('.tune__box.is-marked')).toHaveCount(1)
  await expect(page.getByText('These are the app’s guesses. Your teacher’s ears come first.')).toBeVisible()
  await checkScreen(page, 'kid', 'Line by line, one place to try again')
  await inReach(page, 'Again')
  // Never a number about her, anywhere on the page.
  expect((await page.locator('[data-screen]').innerText()).replace(/Line \d of \d/, '').replace(/ \d+ (of|\w+)/g, '')).not.toMatch(/\d+ ?%|\bscore|\bpoints/i)

  await tap(page.getByRole('button', { name: 'Next', exact: true }))
  await expect(words(page)).toHaveText('Your turn', { timeout: 15_000 })
  await sing(page, off(-1, 0))
  await expect(words(page)).toHaveText('You sang the tune!', { timeout: 20_000 })
  await tap(page.getByRole('button', { name: 'Next', exact: true }))
  await expect(words(page)).toHaveText('That was the last line. Now try it with the music.')
  await checkScreen(page, 'kid', 'Line by line, the end')
  expect(await mic(page)).toMatchObject({ asked: 1, open: 0 })
  expect({ ...(await readSave(page)), activity: null }).toEqual({ ...before, activity: null })
  expect((await readMedia(page)).filter((m) => m.kind === 'take')).toEqual([])
  await tap(page.locator('.sing-row').getByRole('button', { name: 'Record my voice' }))
  await expectRoute(page, '/sing/sec-1/record')
})

test('the microphone refused, then taken away in the middle', async ({ page }) => {
  await seedSave(page, withTunes())
  await page.goto('./#/sing/sec-1')
  await refuseMic(page, true)
  await tap(page.getByRole('button', { name: 'Listen', exact: true }))
  await expect(words(page)).toHaveText('The microphone didn’t start. A grown-up can check the microphone settings.')
  // Nothing sounded before the answer.
  expect(await tones(page)).toBe(0)
  await checkScreen(page, 'kid', 'the microphone refused')
  await refuseMic(page, false)
  await tap(page.getByRole('button', { name: 'Try again' }))
  await expect(words(page)).toHaveText('Your turn', { timeout: 15_000 })
  await loseMic(page)
  await expect(words(page)).toHaveText('The microphone stopped. Start again when you’re ready.')
  expect(await mic(page)).toMatchObject({ asked: 2, open: 0 })
  expect(await turn(page, 'Start again', off(-1, 0))).toBe('You sang the tune!')
})

test('record my voice with her track: it stops by itself, plays back, and is in My clips', async ({ page }) => {
  test.setTimeout(150_000)
  await seedSave(page, setUpSave())
  await page.goto('./#/today')
  await holdGate(page)
  await loadTrack(page, 20)
  await page.goto('./#/sing/sec-1')
  // No tunes kept: the part opens on recording.
  await expect(page.locator('[data-screen="sing-record"]')).toBeVisible()
  await expect(words(page)).toHaveText('Sing or rap it with the music. It stops by itself.')
  await checkScreen(page, 'kid', 'Record my voice')
  await tap(page.getByRole('button', { name: 'Record my voice' }))
  await expect(page.locator('.count-in')).toHaveText('5', { timeout: 10_000 })
  await expect(page.locator('.rec-dot')).toBeVisible({ timeout: 10_000 })
  await sing(page, [[2.4, 1, 62], [4, 1, 64], [5.6, 1, 66]])
  await expect(page.locator('.lyric-line.is-active')).toHaveCount(1)
  await checkScreen(page, 'kid', 'Record my voice, recording')
  await expectRoute(page, /^\/sing\/back\/take-/)
  await expect(page.getByRole('button', { name: 'Hear it back' })).toBeEnabled({ timeout: 30_000 })
  expect(await mic(page)).toMatchObject({ asked: 1, open: 0 })
  const [take] = (await readMedia(page)).filter((m) => m.kind === 'take')
  expect(take).toMatchObject({ group: 'section:sec-1', type: 'audio/wav' })
  await checkScreen(page, 'kid', 'Hear it back')
  await inReach(page, 'Record again')

  // Nobody can tell how late these headphones are, so she can move her voice; her choice is kept.
  await tap(page.getByRole('button', { name: 'My voice sooner' }))
  expect(await page.evaluate(() => localStorage.getItem('solostudio:sing-late'))).toBe('0.1')
  await expect(page.getByRole('button', { name: 'Hear it back' })).toBeEnabled({ timeout: 30_000 })
  await tap(page.getByRole('button', { name: 'Hear it back' }))
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible()
  const studio = page.getByRole('switch', { name: 'Studio sound' })
  await expect(studio).toHaveAttribute('aria-checked', 'true')
  await tap(studio)
  await expect(studio).toHaveAttribute('aria-checked', 'false')
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Hear it back' })).toBeVisible({ timeout: 30_000 })

  await tap(page.locator('.topbar').getByRole('button', { name: 'My clips' }))
  await expectRoute(page, '/clips')
  const row = page.locator('.clip-row[data-kind="take"]')
  await expect(row).toHaveCount(1)
  await checkScreen(page, 'kid', 'My clips with a recording')
  await tap(row.getByRole('button', { name: 'Delete' }))
  await tap(row.getByRole('button', { name: 'Yes, delete it' }))
  await expect(row).toHaveCount(0)
  expect((await readMedia(page)).filter((m) => m.kind === 'take')).toEqual([])
})

test('record my voice with a video for her music, stop early, and leave half way', async ({ page }) => {
  test.setTimeout(120_000)
  await seedSave(page, setUpSave())
  await page.goto('./#/sing/sec-1/record')
  await expect(page.locator('.track-area iframe')).toBeVisible()
  await assertYouTubeRules(page, 'Record my voice')
  await inReach(page, 'Record my voice')
  await tap(page.getByRole('button', { name: 'Record my voice' }))
  // Stopped in the count-in: nothing is kept.
  await tap(page.getByRole('button', { name: 'Stop' }))
  await expect(page.locator('.count-in')).toBeHidden()
  expect(await mic(page)).toMatchObject({ asked: 1, open: 0 })
  await tap(page.getByRole('button', { name: 'Record my voice' }))
  await expect(page.locator('.rec-dot')).toBeVisible({ timeout: 15_000 })
  await sing(page, [[1, 1, 62]])
  await page.waitForTimeout(3000)
  await tap(page.getByRole('button', { name: 'Stop' }))
  await expectRoute(page, /^\/sing\/back\/take-/)
  await expect(page.getByRole('button', { name: 'Hear it back' })).toBeEnabled({ timeout: 30_000 })
  // By itself: there is no video on this page.
  await expect(page.locator('iframe')).toHaveCount(0)
  await tap(page.getByRole('button', { name: 'Record again' }))
  await expectRoute(page, '/sing/sec-1/record')
  await tap(page.getByRole('button', { name: 'Record my voice' }))
  await expect(page.locator('.rec-dot')).toBeVisible({ timeout: 15_000 })
  await page.goto('./#/today')
  await expectRoute(page, '/today')
  await expect.poll(async () => (await mic(page)).open).toBe(0)
  await page.waitForTimeout(1500)
  expect((await readMedia(page)).filter((m) => m.kind === 'take')).toHaveLength(1)
  await expectRoute(page, '/today')
})

test('a dance-only routine has no Sing', async ({ page }) => {
  const d = setUpSave()
  d.routine = 'dance'
  await seedSave(page, d)
  await page.goto('./#/today')
  await openMore(page)
  await expect(page.getByRole('button', { name: 'My clips' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sing', exact: true })).toHaveCount(0)
  await page.goto('./#/sing')
  await expectRoute(page, '/today')
})
