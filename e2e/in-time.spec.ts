/**
 * Her video in time with the demo (version 1.14):
 *  - a grown-up adds the teacher's demo; the app hears her song in it and marks her sections on it;
 *  - she adds a practice video from Photos: the app says which part it is of, and it plays beside the
 *    demo at the same moment of the song, at any speed;
 *  - a video it can't place is asked about, and one tap on the same move in both matches them;
 *  - a video she films in the app is in time from the start.
 * The music is made up; the two videos beside it are iPhone-style files of it (tests/fixtures).
 */
import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { wavFile, madeUpMusic } from '../tests/fixtures/made-up-music'
import type { MediaMeta } from '../src/storage/media'
import type { SaveData } from '../src/storage/schema'
import { assertYouTubeRules, checkScreen, expect, expectRoute, holdGate, openMore, readMedia, readSave, seedSave, setUpSave, tap, test, typeInto, ytPlayers } from './helpers'

const video = (name: string) => ({ name, mimeType: 'video/quicktime', buffer: readFileSync(new URL(`../tests/fixtures/${name}`, import.meta.url)) })
/** Where the two test videos are in the song: the demo's music starts 2.5 seconds in; hers is from 8 to 20. */
const DEMO_AT = -2.5
const HERS_AT = 8

/** Verse 1 is 0 to 10 seconds of the made-up song, the Chorus 10 to 20, the Dance Break the rest. */
function songSave(change: (d: SaveData) => void = () => undefined): SaveData {
  const d = setUpSave()
  d.sections.forEach((s, i) => {
    s.track = { start: i * 10, end: Math.min(24, (i + 1) * 10) }
    s.refs = {}
  })
  // Only what a check adds itself is there to watch with.
  d.refs = d.refs.filter((r) => !['performance', 'mirrored', 'original', 'slow'].includes(r.role))
  change(d)
  return d
}

async function addTrack(page: Page): Promise<void> {
  await tap(page.getByRole('button', { name: 'Her track' }))
  await page.locator('input[type="file"][name="track"]').setInputFiles({ name: 'practice-track.wav', mimeType: 'audio/wav', buffer: Buffer.from(wavFile(madeUpMusic(24))) })
  await expect(page.locator('.track-file')).toContainText('practice-track.wav')
  await tap(page.getByRole('button', { name: 'Done' }))
  await expectRoute(page, '/grownups')
}

async function addDemo(page: Page): Promise<void> {
  await tap(page.getByRole('button', { name: 'Videos' }))
  await typeInto(page.locator('input[name="localLabel"]'), 'Teacher demo')
  await page.locator('input[type="file"][name="localVideo"]').setInputFiles(video('demo.mov'))
  await expect(page.locator('.ref-row[data-kind="local"]')).toHaveCount(1)
}

async function toClips(page: Page): Promise<void> {
  await page.goto('./#/today')
  await openMore(page)
  await tap(page.getByRole('button', { name: 'My clips' }))
  await expectRoute(page, '/clips')
}

const addMine = (page: Page) => page.locator('input[type="file"][name="myVideo"]').setInputFiles(video('practice.mov'))
const clipsOnIpad = async (page: Page) => ((await readMedia(page)) as unknown as MediaMeta[]).filter((m) => m.kind === 'clip')

/** The two videos on the page: where each is in the song, by where it was made to be, and how they play. */
const both = (page: Page) =>
  page.evaluate(
    ([demoAt, hersAt]) => {
      const d = document.querySelector<HTMLVideoElement>('.demo-pane video')
      const m = document.querySelector<HTMLVideoElement>('.my-pane video')
      return { demo: d ? d.currentTime + demoAt : null, mine: m ? m.currentTime + hersAt : null, demoPlaying: !!d && !d.paused, minePlaying: !!m && !m.paused, demoRate: d?.playbackRate, mineRate: m?.playbackRate, demoMuted: d?.muted, mineMuted: m?.muted, flipped: m ? getComputedStyle(m).transform !== 'none' : null }
    },
    [DEMO_AT, HERS_AT] as const,
  )
const apart = async (page: Page) => {
  const b = await both(page)
  return b.minePlaying && b.demoPlaying ? Math.abs(b.mine! - b.demo!) : 9
}

test('the teacher’s demo marks her sections, and her video from Photos plays in time with it', async ({ page }) => {
  test.setTimeout(150_000)
  await seedSave(page, songSave())
  await page.goto('./#/today')
  await holdGate(page)
  await addTrack(page)
  await addDemo(page)
  // The app hears her song in the demo and marks the sections, with nobody tapping.
  await expect(page.locator('.add-local .form-status')).toContainText('3 sections', { timeout: 30_000 })
  const ref = (await readSave(page)).refs.find((r) => r.kind === 'local')!
  expect(ref.lined).toMatchObject({ speed: 1, by: 'sound' })
  expect(Math.abs(ref.lined!.at - DEMO_AT)).toBeLessThan(0.06)
  const marks = (await readSave(page)).sections.map((s) => s.refs[ref.id])
  expect(marks.map((m) => Math.round(m.start! * 2) / 2)).toEqual([2.5, 12.5, 22.5])
  await checkScreen(page, 'grownup', 'videos with a demo in time')

  // Her own video: one file, nothing to fill in.
  await toClips(page)
  await checkScreen(page, 'kid', 'my clips, with nothing in it')
  await addMine(page)
  const kept = page.locator('.clip-added')
  await expect(kept).toContainText('Chorus', { timeout: 30_000 })
  const [clip] = await clipsOnIpad(page)
  expect(clip).toMatchObject({ group: 'section:sec-2', added: true })
  expect(Math.abs(clip.lined!.at - HERS_AT)).toBeLessThan(0.08)
  await checkScreen(page, 'kid', 'my clips, one just added')

  await tap(kept.getByRole('button', { name: 'Watch in time' }))
  await expectRoute(page, /^\/compare\/clip-/)
  await expect(page.locator('.demo-pane')).toContainText('Teacher demo')
  const play = page.getByRole('button', { name: 'Play', exact: true })
  await expect(play).toBeEnabled()
  await checkScreen(page, 'kid', 'her video beside the demo')
  // The same way round as the demo, and only the demo is heard.
  expect(await both(page)).toMatchObject({ flipped: false, mineMuted: true, demoMuted: false })
  await tap(play)
  await expect.poll(() => apart(page), { timeout: 15_000 }).toBeLessThan(0.1)
  // Slower, and still together.
  await tap(page.getByRole('button', { name: 'Slower' }))
  await expect.poll(async () => (await both(page)).demoRate).toBeLessThan(1)
  await expect.poll(() => apart(page), { timeout: 15_000 }).toBeLessThan(0.1)
  await tap(page.getByRole('button', { name: 'Pause' }))
  await expect.poll(async () => (await both(page)).minePlaying || (await both(page)).demoPlaying).toBe(false)

  // Hear hers instead, and flip it.
  await tap(page.getByRole('switch', { name: 'Hear my video' }))
  expect(await both(page)).toMatchObject({ mineMuted: false, demoMuted: true })
  await tap(page.getByRole('switch', { name: 'Flip my video' }))
  await expect.poll(async () => (await both(page)).flipped).toBe(true)

  // One thing that went well and one to work on, once.
  const reflect = page.locator('.reflect')
  await tap(reflect.getByRole('radio').first())
  await tap(reflect.getByRole('button', { name: 'Next' }))
  await tap(reflect.getByRole('radio').first())
  await tap(reflect.getByRole('button', { name: 'Save' }))
  expect((await readSave(page)).reflections.map((r) => [r.kind, r.target])).toEqual([['clip', 'sec-2']])
  await page.reload()
  await expect(play).toBeEnabled()
  await expect(page.locator('.reflect')).toHaveCount(0)
})

test('a YouTube dance with no marks: one move matched by hand, and the next video is in time by itself', async ({ page }) => {
  test.setTimeout(150_000)
  await seedSave(page, songSave((d) => d.refs.push({ id: 'ref-dance', role: 'added', label: 'Dance practice', kind: 'youtube', youtubeId: 'abcdefghijk', mediaId: null, fileName: '', synced: true, alreadyMirrored: false, mirror: false })))
  await page.goto('./#/today')
  await holdGate(page)
  await addTrack(page)
  await toClips(page)
  await addMine(page)
  await tap(page.locator('.clip-added').getByRole('button', { name: 'Watch in time' }))
  const match = page.locator('.match-up')
  await expect(match).toBeVisible()
  await expect(page.locator('.demo-pane iframe')).toBeVisible()
  await assertYouTubeRules(page, 'her video beside a YouTube dance')
  await checkScreen(page, 'kid', 'matching a move')
  await tap(match.getByRole('button', { name: 'Play', exact: true }))
  await expect.poll(async () => (await ytPlayers(page))[0]?.playing).toBe(true)
  await tap(match.getByRole('button', { name: 'Now!' }))
  await expect(match).toHaveAttribute('data-step', 'mine')
  expect((await ytPlayers(page))[0].playing, 'the dance stops for her turn').toBe(false)
  await tap(match.getByRole('button', { name: 'Play', exact: true }))
  await expect.poll(() => page.locator('.my-pane video').evaluate((v) => (v as HTMLVideoElement).currentTime)).toBeGreaterThan(1)
  await tap(match.getByRole('button', { name: 'Now!' }))
  await expect(match).toBeHidden()
  const play = page.getByRole('button', { name: 'Play', exact: true })
  await expect(play).toBeEnabled()
  const [first] = await clipsOnIpad(page)
  expect(Object.keys(first.pairs ?? {})).toEqual(['ref-dance:abcdefghijk'])
  // A nudge moves hers a tenth of a second, and is kept.
  const shift = first.pairs!['ref-dance:abcdefghijk'].shift
  await tap(page.getByRole('button', { name: 'Not in time?' }))
  await tap(page.getByRole('button', { name: 'Mine sooner' }))
  await expect.poll(async () => (await clipsOnIpad(page))[0].pairs!['ref-dance:abcdefghijk'].shift).toBeCloseTo(shift + 0.1, 5)
  // The app now knows where that dance is in the song: another video of hers needs no matching.
  expect((await readSave(page)).refs.find((r) => r.id === 'ref-dance')!.lined).toMatchObject({ by: 'hand', speed: 1 })
  await toClips(page)
  await addMine(page)
  await tap(page.locator('.clip-added').getByRole('button', { name: 'Watch in time' }))
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled()
  await expect(page.locator('.match-up')).toBeHidden()
})

test('with no track to listen for, she says which part it is; a file that isn’t a video is turned away', async ({ page }) => {
  test.setTimeout(120_000)
  await seedSave(page, songSave())
  await toClips(page)
  await page.locator('input[type="file"][name="myVideo"]').setInputFiles({ name: 'notes.mov', mimeType: 'video/quicktime', buffer: Buffer.from('not a video at all') })
  await expect(page.locator('.clip-added')).toContainText('isn’t a video', { timeout: 20_000 })
  expect(await clipsOnIpad(page)).toEqual([])
  await addMine(page)
  const ask = page.locator('.clip-added')
  await expect(ask).toContainText('Which part is this?', { timeout: 20_000 })
  await checkScreen(page, 'kid', 'which part is this')
  expect(await clipsOnIpad(page), 'nothing is kept until she says').toEqual([])
  await tap(ask.getByRole('button', { name: 'The whole routine' }))
  await expect(page.locator('.clip-row')).toHaveCount(1)
  expect((await clipsOnIpad(page))[0]).toMatchObject({ group: 'run', added: true })
  // Nothing to watch with yet: it says so, and her video still plays.
  await tap(page.locator('.clip-added').getByRole('button', { name: 'Watch in time' }))
  await expect(page.locator('[data-screen="compare"]')).toContainText('no dance video')
  await tap(page.getByRole('button', { name: 'Play', exact: true }))
  await expect.poll(async () => (await both(page)).minePlaying).toBe(true)
})

test('a fourth video of a part makes room, and she is told', async ({ page }) => {
  test.setTimeout(120_000)
  await seedSave(page, songSave())
  await toClips(page)
  for (let i = 1; i <= 4; i++) {
    await addMine(page)
    await tap(page.locator('.clip-added').getByRole('button', { name: 'Verse 1' }))
    await expect(page.locator('.clip-row')).toHaveCount(Math.min(3, i))
    await expect(page.locator('.clip-added .notice')).toHaveCount(i === 4 ? 1 : 0)
  }
  await expect(page.locator('.clip-added .notice')).toContainText('Verse 1')
})

test('a section she films in the app plays in time with the demo, with nothing to match', async ({ page }) => {
  test.setTimeout(150_000)
  await seedSave(page, songSave((d) => (d.showtime.walkOnSeconds = 0)))
  await page.goto('./#/today')
  await holdGate(page)
  await addTrack(page)
  await addDemo(page)
  await expect(page.locator('.add-local .form-status')).toContainText('3 sections', { timeout: 30_000 })
  await page.goto('./#/record/sec-2')
  await tap(page.getByRole('button', { name: 'Start camera' }))
  await tap(page.getByRole('button', { name: 'Record', exact: true }))
  await expect(page.locator('.rec-dot')).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(4000)
  await tap(page.getByRole('button', { name: 'Stop' }))
  await expect(page.locator('video.clip-player')).toBeVisible()
  const [clip] = await clipsOnIpad(page)
  // The Chorus starts at 10 seconds, and the music two seconds before it.
  expect(clip.lined).toMatchObject({ by: 'start', speed: 1 })
  expect(clip.added).toBeUndefined()
  expect(Math.abs(clip.lined!.at - 8)).toBeLessThan(0.8)
  const apartNow = () =>
    page.evaluate((at) => {
      const d = document.querySelector<HTMLVideoElement>('.ref-pane video')!
      const m = document.querySelector<HTMLVideoElement>('video.clip-player')!
      return d.paused || m.paused ? 9 : Math.abs(d.currentTime - 2.5 - (m.currentTime + at))
    }, clip.lined!.at)
  await tap(page.getByRole('button', { name: 'Play both' }))
  await expect.poll(apartNow, { timeout: 15_000, intervals: [100] }).toBeLessThan(0.12)
  await toClips(page)
  await tap(page.locator('.clip-row').getByRole('button', { name: 'Watch in time' }))
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled()
  await expect(page.locator('.match-up')).toBeHidden()
  await expect(page.locator('.reflect'), 'she said what went well right after filming').toHaveCount(0)
})

test('a video the browser never starts on is asked for again; one that won’t load says so, with Try again', async ({ page }) => {
  test.setTimeout(120_000)
  // WebKit now and then never begins on a video it was given: no metadata, no error. Here, on purpose.
  await page.addInitScript(() => {
    const src = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src')!
    const w = window as unknown as { __dropLoads: number }
    w.__dropLoads = 0
    Object.defineProperty(HTMLMediaElement.prototype, 'src', {
      ...src,
      set(this: HTMLMediaElement, url: string) {
        if (w.__dropLoads > 0 && this.closest('.demo-pane')) w.__dropLoads--
        else src.set!.call(this, url)
      },
    })
  })
  const drop = (n: number) => page.evaluate((n) => ((window as unknown as { __dropLoads: number }).__dropLoads = n), n)
  await seedSave(page, songSave())
  await page.goto('./#/today')
  await holdGate(page)
  await addTrack(page)
  await addDemo(page)
  await expect(page.locator('.add-local .form-status')).toContainText('3 sections', { timeout: 30_000 })
  await toClips(page)
  await addMine(page)
  const watch = page.locator('.clip-row').getByRole('button', { name: 'Watch in time' })
  await expect(watch).toBeVisible({ timeout: 20_000 })
  await drop(1)
  await tap(watch)
  const play = page.getByRole('button', { name: 'Play', exact: true })
  await expect(play).toBeEnabled({ timeout: 15_000 })
  await tap(play)
  await expect.poll(() => apart(page), { timeout: 15_000, intervals: [100] }).toBeLessThan(0.12)
  await toClips(page)
  await drop(99)
  await tap(watch)
  await expect(page.locator('.compare-status')).toContainText('didn’t load', { timeout: 30_000 })
  await expect(play).toHaveCount(0)
  await drop(0)
  await tap(page.getByRole('button', { name: 'Try again' }))
  await expect(play).toBeEnabled({ timeout: 15_000 })
  await expect(page.locator('.compare-status')).toBeHidden()
})
