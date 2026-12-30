/**
 * Version 1.16: Sing, on her iPad (Learn a tune, and Sing and record, since 1.20).
 *  - Copy the tune works with nothing set up. The microphone is asked for once, by itself, with the voice
 *    processing off, before anything sounds; and it is let go as soon as she leaves.
 *  - Line by line: soft tones play a kept tune; when she sings it back there is always one line of words, at
 *    most two arrows, never a number, and nothing about how she sang is kept.
 *  - When the microphone is refused or taken away she is told, and can carry on.
 *  - Record my voice: the count-in, the song, and it stops by itself. Saved, it is in My clips: she hears it back
 *    there with Studio sound on or off, and can delete it. It works with a video for her music too.
 *  - Her video loads slowly, waits, or stops: only what was sung to music is kept, and all of that.
 *  - A dance-only routine has no Sing.
 * No real microphone is ever used: see singer.ts.
 */
import type { Page } from '@playwright/test'
import type { SaveData, TuneNote } from '../src/storage/schema'
import { assertYouTubeRules, checkScreen, expectRoute, holdGate, loadTrack, openMore, readMedia, readSave, seedSave, setUpSave, tap, YT_API_STUB, ytPlayers } from './helpers'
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
  await tap(page.getByRole('button', { name: 'Learn a tune', exact: true }))
  await expectRoute(page, '/sing')
  await checkScreen(page, 'kid', 'Learn a tune')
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
  await tap(page.locator('.topbar').getByRole('button', { name: 'Learn a tune', exact: true }))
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

test('record my voice with her track: it stops by itself, plays back, and once saved is in My clips', async ({ page }) => {
  test.setTimeout(150_000)
  await seedSave(page, setUpSave())
  await page.goto('./#/today')
  await holdGate(page)
  await loadTrack(page, 20)
  await page.goto('./#/sing/sec-2')
  // No tunes kept: the part opens on recording.
  await expect(page.locator('[data-screen="sing-record"]')).toBeVisible()
  await expect(words(page)).toHaveText('Tap red and sing, or tap a line to start there.')
  await checkScreen(page, 'kid', 'Record my voice')
  await tap(page.getByRole('button', { name: 'Record my voice' }))
  await expect(page.locator('.count-in')).toHaveText('5', { timeout: 10_000 })
  await expect(page.locator('.rec-dot')).toBeVisible({ timeout: 10_000 })
  await sing(page, [[2.4, 1, 62], [4, 1, 64], [5.6, 1, 66]])
  await expect(page.locator('.lyric-line.is-active')).toHaveCount(1)
  await checkScreen(page, 'kid', 'Record my voice, recording')
  await heard(page)
  expect(await mic(page)).toMatchObject({ asked: 1, open: 0 })
  const take = await saved(page)
  expect(take).toMatchObject({ group: 'section:sec-2', type: 'audio/wav' })
  await page.goto('./#/clips')
  await tap(page.getByRole('button', { name: 'Hear it back' }))
  await expectRoute(page, /^\/sing\/back\/take-/)
  await expect(page.getByRole('button', { name: 'Hear it back' })).toBeEnabled({ timeout: 30_000 })
  await checkScreen(page, 'kid', 'Hear it back')
  await inReach(page, 'Record again')

  // Nobody can tell how late these headphones are, so she can move her voice; her choice is kept. Every tap counts,
  // however quick, and nothing moves under her finger or says anything untrue.
  const sooner = page.getByRole('button', { name: 'My voice sooner' })
  await tap(sooner)
  expect(await page.evaluate(() => localStorage.getItem('solostudio:sing-late'))).toBe('0.1')
  await expect(page.getByRole('switch', { name: 'Studio sound' })).toBeVisible({ timeout: 30_000 })
  const seen = await page.evaluate(async () => {
    const button = [...document.querySelectorAll('button')].find((b) => b.textContent === 'My voice sooner')!
    const places = new Set<number>()
    let gone = false
    const look = () => {
      places.add(Math.round(button.getBoundingClientRect().top))
      gone ||= !button.isConnected || !!document.body.innerText.match(/isn’t on this iPad|couldn’t be opened/)
    }
    for (let i = 0; i < 3; i++) {
      button.click()
      look()
      await new Promise((r) => setTimeout(r, 80))
    }
    for (let i = 0; i < 40; i++) {
      look()
      await new Promise((r) => setTimeout(r, 50))
    }
    return { places: places.size, gone }
  })
  expect(seen).toEqual({ places: 1, gone: false })
  expect(await page.evaluate(() => localStorage.getItem('solostudio:sing-late'))).toBe('0.22')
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

/** What each sound that is started lasts, in seconds. */
const LASTS = () => {
  const w = window as unknown as { __lasts: number[] }
  w.__lasts = []
  const start = AudioBufferSourceNode.prototype.start
  AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, ...at: [number?, number?, number?]) {
    w.__lasts.push(this.buffer?.duration ?? 0)
    return start.apply(this, at)
  }
}
interface Take {
  id: string
  group: string
  type: string
  size: number
  sung: { on: string; musicAt: number; quiet: [number, number] }
}
const takes = async (page: Page): Promise<Take[]> => (await readMedia(page)).filter((m) => m.kind === 'take') as unknown as Take[]
/** Her go is over and plays back by itself, on the same page. */
const heard = (page: Page) => expect(words(page)).toHaveText('Here you are. Listen…', { timeout: 60_000 })
/** She saves the go she hears: the newest recording there is. */
async function saved(page: Page): Promise<Take> {
  const had = (await takes(page)).map((t) => t.id)
  await tap(page.getByRole('button', { name: 'Save', exact: true }))
  await expect(page.getByRole('button', { name: 'Saved', exact: true })).toBeVisible()
  const [take] = (await takes(page)).filter((t) => !had.includes(t.id))
  return take
}
const stop = (page: Page) => tap(page.getByRole('button', { name: 'Stop when you like' }))
/** The whole of it, from My clips. */
async function openClip(page: Page): Promise<void> {
  await page.goto('./#/clips')
  await tap(page.getByRole('button', { name: 'Hear it back' }).first())
  await expectRoute(page, /^\/sing\/back\/take-/)
}
/** Tap Hear it back: how long what she hears lasts, and how long her whole recording is. */
async function heardOf(page: Page, take: Take): Promise<{ lasts: number; whole: number }> {
  await expect(page.getByRole('button', { name: 'Hear it back' })).toBeEnabled({ timeout: 30_000 })
  await page.evaluate(() => void ((window as unknown as { __lasts: number[] }).__lasts.length = 0))
  await tap(page.getByRole('button', { name: 'Hear it back' }))
  const [lasts] = await page.evaluate(() => (window as unknown as { __lasts: number[] }).__lasts)
  return { lasts, whole: (take.size - 44) / 2 / 48_000 }
}

test('record my voice with a video for her music, stop early, and leave half way', async ({ page }) => {
  test.setTimeout(120_000)
  await page.addInitScript(LASTS)
  // Her track is in the save, and not on this iPad: the video plays instead.
  const d = setUpSave()
  d.track = { ...d.track, mediaId: 'track-gone', fileName: 'practice-track.wav', duration: 20 }
  await seedSave(page, d)
  await page.goto('./#/sing/sec-1/record')
  await expect(page.locator('.track-area iframe')).toBeVisible()
  await assertYouTubeRules(page, 'Record my voice')
  await inReach(page, 'Record my voice')
  await tap(page.getByRole('button', { name: 'Record my voice' }))
  // Stopped in the count-in: nothing is kept.
  await stop(page)
  await expect(page.locator('.count-in')).toBeHidden()
  expect(await mic(page)).toMatchObject({ asked: 1, open: 0 })
  // A second quick tap, on what has taken the button's place, doesn't stop it again.
  await page.waitForTimeout(600)
  await page.evaluate(async () => {
    const find = (kind: string) => document.querySelector<HTMLButtonElement>(`.sing-buttons [data-kind="${kind}"]`)
    find('record')!.click()
    while (!find('stop')) await new Promise(requestAnimationFrame)
    find('stop')!.click()
  })
  await expect(page.locator('.count-in')).toBeVisible()
  await expect(page.locator('.rec-dot')).toBeVisible({ timeout: 15_000 })
  await sing(page, [[1, 1, 62]])
  await page.waitForTimeout(3000)
  await stop(page)
  await heard(page)
  const take = await saved(page)
  await openClip(page)
  await expect(page.getByRole('button', { name: 'Hear it back' })).toBeEnabled({ timeout: 30_000 })
  // By itself: there is no video on this page. Nor is there anything to hear before the music began.
  await expect(page.locator('iframe')).toHaveCount(0)
  expect(take.sung.on).toMatch(/^yt:/)
  expect(take.sung.musicAt).toBeGreaterThan(2.5)
  const { lasts, whole } = await heardOf(page, take)
  expect(lasts).toBeLessThan(whole * 1.1 - take.sung.musicAt + 1.7)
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

test('her music doesn’t load: no recording without it, and it is there again when it does', async ({ page, context }) => {
  test.setTimeout(120_000)
  let blocked = true
  await context.route('https://www.youtube.com/iframe_api', (r) => (blocked ? r.fulfill({ status: 200, contentType: 'application/javascript', body: '' }) : r.fallback()))
  await page.clock.install()
  await seedSave(page, setUpSave())
  await page.goto('./#/sing/sec-1/record')
  await page.clock.runFor(30_000)
  await expect(page.locator('.yt-error')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Record my voice' })).toHaveCount(0)
  await checkScreen(page, 'kid', 'Record my voice, her video didn’t load')
  blocked = false
  await page.clock.resume()
  await tap(page.getByRole('button', { name: 'Try again' }))
  await expect(page.getByRole('button', { name: 'Record my voice' })).toBeVisible({ timeout: 15_000 })
})

test('what she has sung is kept: when the iPad takes the microphone, and when it can’t be mixed', async ({ page }) => {
  test.setTimeout(120_000)
  // Heard as it is when the part of the app that mixes doesn't load.
  await page.addInitScript(LASTS)
  await page.addInitScript(() => {
    const w = window as unknown as { Worker: typeof Worker }
    const Real = w.Worker
    w.Worker = class extends Real {
      constructor(url: string | URL, o?: WorkerOptions) {
        super(String(url).includes('studio') ? 'data:text/javascript,throw new Error("no")' : url, o)
      }
    }
  })
  await seedSave(page, setUpSave())
  await page.goto('./#/sing/sec-1/record')
  await tap(page.getByRole('button', { name: 'Record my voice' }))
  await expect(page.locator('.rec-dot')).toBeVisible({ timeout: 15_000 })
  await page.waitForTimeout(3000)
  await loseMic(page)
  await heard(page)
  const take = await saved(page)
  await openClip(page)
  expect(take.sung.on).toMatch(/^yt:/)
  await expect(page.getByRole('button', { name: 'Hear it back' })).toBeEnabled({ timeout: 30_000 })
  await expect(page.getByText(/isn’t on this iPad|couldn’t be opened/)).toHaveCount(0)
  // With a video for her music there is nothing to hear before it began: the count-in is left out.
  const { lasts, whole } = await heardOf(page, take)
  expect(take.sung.musicAt).toBeGreaterThan(2)
  expect(lasts).toBeLessThan(whole * 1.1 - take.sung.musicAt + 0.5)
})

test('her video loads slowly, waits or stops: what was sung to music is kept, and nothing else', async ({ page, context }) => {
  test.setTimeout(150_000)
  // The stand-in for YouTube, which can also do what a slow connection does.
  const slow = YT_API_STUB.replace(
    'fake.players.push(st)',
    `fake.players.push(st)
    st.fail = () => { st.playing = false; fire('onError', 5) }
    st.load = () => { st.pos = now(); st.playing = false; fire('onStateChange', 3) }
    st.run = () => { st.base = performance.now(); st.playing = true; fire('onStateChange', 1) }`,
  ).replace('if (st.destroyed || st.playing) return', `if (st.destroyed || st.playing) return
      if (st.stuck) return fire('onStateChange', 3)`)
  await context.route('https://www.youtube.com/iframe_api', (r) => r.fulfill({ status: 200, contentType: 'application/javascript', body: slow }))
  const video = (what: 'fail' | 'load' | 'run' | 'stick') =>
    page.evaluate((w) => {
      const p = (window as unknown as { __ytFake: { players: Record<string, unknown>[] } }).__ytFake.players.filter((x) => !x.destroyed).at(-1)!
      if (w === 'stick') p.stuck = true
      else (p[w] as () => void)()
    }, what)
  const start = page.getByRole('button', { name: 'Record my voice' })
  const recording = () => expect(page.locator('.rec-dot')).toBeVisible({ timeout: 15_000 })
  const open = async () => {
    await page.goto('./#/sing')
    await page.goto('./#/sing/sec-1/record')
    await expect(start).toBeVisible()
  }
  await seedSave(page, setUpSave())

  // It waits in the middle: the beginning of what she sang is still part of it.
  await open()
  await tap(start)
  await recording()
  await page.waitForTimeout(1000)
  await video('load')
  await page.waitForTimeout(4000)
  await video('run')
  await page.waitForTimeout(500)
  await stop(page)
  await heard(page)
  const first = await saved(page)
  const countIn = (4 * 60) / (await readSave(page)).tempo.bpm!
  expect(first.sung.musicAt - first.sung.quiet[1]).toBeLessThan(countIn + 1)

  // It never gets going: there is nothing to keep, so nothing older makes room for it.
  await open()
  await video('stick')
  await tap(start)
  await recording()
  await page.waitForTimeout(2000)
  await stop(page)
  await expect(words(page)).toHaveText('Nothing was recorded that time. Try again.')
  expect(await takes(page)).toHaveLength(1)

  // It stops for good, while she sings: what she has sung is hers.
  await open()
  await tap(start)
  await recording()
  await page.waitForTimeout(2500)
  await video('fail')
  await heard(page)
  await saved(page)
  expect(await takes(page)).toHaveLength(2)

  // She has started it herself: it waits for the count-in. It stops then: no button to sing without it.
  await open()
  await video('run')
  await tap(start)
  await expect(page.locator('.count-in')).toBeVisible()
  expect((await ytPlayers(page)).at(-1)!.playing).toBe(false)
  await video('fail')
  await expect(page.locator('.yt-error')).toBeVisible()
  await expect(start).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Stop when you like' })).toHaveCount(0)
  expect(await takes(page)).toHaveLength(2)
  expect(await mic(page)).toMatchObject({ open: 0 })
})

test('a recording of another song says which, and has that song’s music', async ({ page }) => {
  test.setTimeout(150_000)
  await seedSave(page, setUpSave())
  await page.goto('./#/today')
  await holdGate(page)
  await loadTrack(page, 20)
  await page.goto('./#/sing/sec-1/record')
  await tap(page.getByRole('button', { name: 'Record my voice' }))
  await expect(page.locator('.rec-dot')).toBeVisible({ timeout: 15_000 })
  await page.waitForTimeout(2500)
  await stop(page)
  await heard(page)
  await saved(page)
  await openClip(page)
  await expect(page.getByRole('button', { name: 'My voice sooner' })).toBeVisible({ timeout: 30_000 })
  // She is on another song now. Written with the app closed, so its own saving can't land on top.
  const d = await readSave(page)
  const { track, refs, sections, tempo, guide, progress, parts, wizard } = d
  const song = { id: d.songId, name: 'First song', track, refs, sections, tempo, guide, progress, parts, wizard, teacherNotes: {}, createdAt: '2031-03-03T10:00:00.000Z' }
  const other = { ...d, songId: 'song-2', songs: [...d.songs, song], sections: [], track: { mediaId: null, fileName: '', duration: null, standInYoutubeId: '' } }
  await seedSave(page, other)
  await page.goto('./#/clips')
  await expect(page.getByRole('heading', { name: 'First song: Verse 1' })).toBeVisible()
  await tap(page.locator('.clip-row[data-kind="take"]').getByRole('button', { name: 'Hear it back' }))
  await expect(page.getByText(/^First song · Verse 1 · /)).toBeVisible()
  // Mixed with the music it was sung to, so it can be moved.
  await expect(page.getByRole('button', { name: 'My voice sooner' })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole('button', { name: 'Record again' })).toHaveCount(0)

  // The song has no name, as the first one often has none; then the part is taken out of it.
  const heading = async (first: Partial<typeof song>, text: string) => {
    await seedSave(page, { ...other, songs: [...d.songs, { ...song, ...first }] })
    await page.goto('./#/clips')
    await expect(page.getByRole('heading', { name: text, exact: true })).toBeVisible()
  }
  await heading({ name: '' }, 'Song 1: Verse 1')
  await heading({ sections: [] }, 'An old part')
})

test('a dance-only routine has no Sing', async ({ page }) => {
  const d = setUpSave()
  d.routine = 'dance'
  await seedSave(page, d)
  await page.goto('./#/today')
  await openMore(page)
  await expect(page.getByRole('button', { name: 'My clips' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Learn a tune', exact: true })).toHaveCount(0)
  await page.goto('./#/sing')
  await expectRoute(page, '/today')
})
