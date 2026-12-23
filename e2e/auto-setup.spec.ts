/**
 * A song that sets itself up (version 1.11), on an iPad: a grown-up types the song, and its videos,
 * its words and every section come with it. The karaoke video is her music, and one tap as the first
 * words start lines everything up. Then she can practise. YouTube's and the lyrics site's answers are
 * stand-ins routed by the check, and every line is a placeholder.
 */
import type { Page } from '@playwright/test'
import { KID_COPY } from '../src/content/kid'
import { SEARCHES } from '../src/model/find-videos'
import { LADDERS } from '../src/model/ladders'
import { KEYS } from '../src/storage/keys'
import type { SaveData } from '../src/storage/schema'
import { WHOLE_SONG, foundWords } from '../tests/fixtures/found-words'
import { lyricLine } from '../tests/fixtures/placeholders'
import { TRACK_FILE, checkScreen, expect, expectRoute, holdGate, readSave, seedSave, setUpSave, tap, test, typeInto, wav, ytPlayers } from './helpers'

const KEY = `AIza${'k'.repeat(35)}`
const NAMES = ['Verse 1', 'Pre-chorus', 'Chorus', 'Verse 2', 'Pre-chorus 2', 'Chorus 2', 'Dance break', 'Bridge', 'Chorus 3']
const KARAOKE = `${String.fromCharCode(65 + SEARCHES.findIndex((s) => s.role === 'karaoke'))}1`.padEnd(11, 'x')

/** YouTube finds two of each kind; the lyrics site finds the song. What the lyrics site was asked is kept. */
async function answers(page: Page, words: unknown[]): Promise<string[]> {
  const asked: string[] = []
  await page.context().route('https://www.googleapis.com/youtube/v3/search**', (route) => {
    const q = new URL(route.request().url()).searchParams.get('q') ?? ''
    const i = SEARCHES.findIndex((s) => q.endsWith(s.words))
    const items = [1, 2].map((n) => ({ id: { videoId: `${String.fromCharCode(65 + i)}${n}`.padEnd(11, 'x') }, snippet: { title: `Video ${n} for ${SEARCHES[i]?.words}`, channelTitle: 'Channel' } }))
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items }) })
  })
  await page.context().route('https://lrclib.net/api/search**', (route) => {
    asked.push(new URL(route.request().url()).search)
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(words) })
  })
  return asked
}

async function openNewSong(page: Page, save: SaveData = setUpSave()): Promise<void> {
  await seedSave(page, save)
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEYS.youtubeKey, KEY] as const)
  await page.goto('./#/today')
  await holdGate(page)
  await tap(page.getByRole('button', { name: 'New song' }))
}

test('type a song, tap once, and she can practise it', async ({ page }) => {
  test.setTimeout(150_000)
  const asked = await answers(page, [foundWords(WHOLE_SONG), foundWords(WHOLE_SONG.slice(0, 3), { id: 2, title: 'Test Song (Live)' })])
  const before = setUpSave()
  await openNewSong(page, before)
  await typeInto(page.getByLabel('Song and singer'), 'Test Song Singer')
  await tap(page.getByRole('button', { name: 'Make this song' }))

  // Videos, words, sections and music, with nothing to paste and no file to find.
  await expect(page.getByRole('heading', { name: `${SEARCHES.length} videos added` })).toBeVisible()
  const words = page.locator('.found-words').filter({ hasText: 'Her words' })
  await expect(words).toContainText('9 sections, 28 lines')
  await expect(page.locator('[data-music="karaoke"]')).toBeVisible()
  // The lyrics site gets the song and singer, and nothing else.
  expect(asked).toEqual(['?q=Test+Song+Singer'])
  await tap(words.getByText('Read them through'))
  await expect(words.getByText(lyricLine(4, 'Verse 2'))).toBeVisible()
  await checkScreen(page, 'grownup', 'a song with its words')
  let now = await readSave(page)
  expect(now.sections.map((s) => s.name)).toEqual(NAMES)
  expect(now.track).toMatchObject({ mediaId: null, standInYoutubeId: KARAOKE, playAlong: true })
  expect(now.songs[0].sections).toEqual(before.sections)

  // One tap as the first words start. (The words' own times put them at 10 seconds.)
  const line = page.locator('.new-song .line-up')
  await expect(line.locator('.line-up__first')).toHaveText(lyricLine(1, 'Verse 1'))
  await page.evaluate(() => scrollTo(0, 0))
  await expect.poll(async () => (await ytPlayers(page)).map((p) => p.videoId)).toEqual([KARAOKE])
  const now1 = line.getByRole('button', { name: 'The words start now' })
  await expect(now1).toBeInViewport({ ratio: 1 })
  await expect(page.locator('iframe')).toBeInViewport({ ratio: 1 })
  // Nothing to tap until the song itself plays.
  await expect(now1).toBeDisabled()
  await tap(line.getByRole('button', { name: 'Play the music' }))
  await expect(now1).toBeEnabled()
  await page.waitForTimeout(3000)
  await tap(now1)
  await expect(line.locator('.saved-note')).toContainText('every section moved')
  await checkScreen(page, 'grownup', 'lined up on the same page')
  await expectRoute(page, '/grownups/new-song')

  // Every section can still be nudged and heard, one tap further on.
  await tap(line.getByRole('button', { name: 'Fine-tune each section' }))
  await expectRoute(page, '/grownups/setup')
  const step = page.locator('.wizard-step[data-step="starts"]')
  await expect(page.locator('.wizard-step:visible')).toHaveCount(1)
  await expect(step.locator('.start-row')).toHaveCount(NAMES.length)
  await checkScreen(page, 'grownup', 'lined up')
  now = await readSave(page)
  const first = now.sections[0]
  expect(first.lines[0].time!).toBeGreaterThan(1.5)
  expect(first.lines[0].time!).toBeLessThan(6)
  // Everything moved together: the gaps between the sections and lines are as they were found.
  expect(first.lines[1].time! - first.lines[0].time!).toBeCloseTo(4, 1)
  expect(now.sections[2].track.start! - first.track.start!).toBeCloseTo(24, 1)

  // A nudge moves one section and keeps its lines' own times.
  await tap(step.locator('.start-row').nth(1).getByRole('button', { name: 'Later by 0.5 seconds' }))
  const nudged = (await readSave(page)).sections[1]
  expect(nudged.lines[1].time).toBe(now.sections[1].lines[1].time)
  await tap(page.getByRole('button', { name: 'Back to practice' }))

  // She practises a section to the karaoke video, with no word about a missing track.
  await expectRoute(page, '/today')
  const chorus = now.sections[2].id
  const step1 = LADDERS.together.find((x) => x.source === 'track')!
  await page.evaluate((to) => (location.hash = `#${to}`), `/practice/${chorus}/${step1.id}`)
  await expectRoute(page, `/practice/${chorus}/${step1.id}`)
  await expect(page.locator('iframe')).toHaveAttribute('src', new RegExp(`/embed/${KARAOKE}\\?`))
  await expect(page.getByText(KID_COPY.practice.standIn)).toHaveCount(0)
  await tap(page.getByRole('button', { name: KID_COPY.practice.play, exact: true }))
  await expect.poll(async () => (await ytPlayers(page)).some((x) => x.playing), { timeout: 15_000 }).toBe(true)
})

test('no words found: the song still starts as before, and the karaoke video is one tap away', async ({ page }) => {
  await answers(page, [])
  await openNewSong(page)
  await typeInto(page.getByLabel('Song and singer'), 'Test Song')
  await tap(page.getByRole('button', { name: 'Make this song' }))
  await expect(page.locator('.found-words').first()).toContainText('Nothing found')
  await tap(page.getByRole('button', { name: 'Next: add the music' }))
  await tap(page.getByRole('button', { name: 'Use the karaoke video' }))
  await expect(page.locator('.wizard-step[data-step="lines"]')).toHaveClass(/is-open/)
  expect((await readSave(page)).track).toMatchObject({ mediaId: null, standInYoutubeId: KARAOKE, playAlong: true })
  await checkScreen(page, 'grownup', 'find her words')
})

test('setup finds the words for a song that has none, and her own file then asks for the tap again', async ({ page }) => {
  await answers(page, [foundWords(WHOLE_SONG)])
  const save = setUpSave()
  save.sections = []
  save.profile.songName = 'Test Song'
  save.wizard = { at: 'lines', done: [] }
  save.track = { mediaId: null, fileName: '', duration: null, standInYoutubeId: KARAOKE, playAlong: true }
  await seedSave(page, save)
  await page.goto('./#/today')
  await holdGate(page)
  await page.evaluate(() => (location.hash = '#/grownups/setup?step=lines'))
  const lines = page.locator('.wizard-step[data-step="lines"]')
  await expect(lines.getByLabel('Song and singer')).toHaveValue('Test Song')
  await tap(lines.getByRole('button', { name: 'Find her words' }))
  const starts = page.locator('.wizard-step[data-step="starts"]')
  await expect(starts.locator('.line-up__first')).toBeVisible()
  await tap(starts.getByRole('button', { name: 'Keep them as they are' }))
  await expect(starts.locator('.start-row')).toHaveCount(NAMES.length)
  expect((await readSave(page)).wizard.lineUp).toBeUndefined()

  // Her own file takes the karaoke video's place; it starts at another moment, so one tap again.
  await page.evaluate(() => (location.hash = '#/grownups/setup?step=track'))
  await page.locator('input[type="file"][name="track"]').setInputFiles({ name: TRACK_FILE, mimeType: 'audio/wav', buffer: wav(12) })
  await expect(starts.locator('.line-up__first')).toBeVisible()
  const now = await readSave(page)
  expect(now.track.playAlong).toBeUndefined()
  expect(now.track.mediaId).toBeTruthy()
  expect(now.sections.map((s) => s.name)).toEqual(NAMES)
})

test('an advert first: the tap waits for the song', async ({ page }) => {
  await answers(page, [])
  const save = setUpSave()
  save.track = { mediaId: null, fileName: '', duration: null, standInYoutubeId: KARAOKE, playAlong: true }
  save.wizard = { at: 'starts', done: ['timing'], lineUp: true }
  await seedSave(page, save)
  await page.goto('./#/today')
  await holdGate(page)
  // The player exists once a step with a video has opened; from then on Play is answered with an advert.
  await page.evaluate(() => (location.hash = '#/grownups/setup?step=starts'))
  await expect.poll(async () => (await ytPlayers(page)).length).toBe(1)
  await page.evaluate(() => {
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
    location.hash = '#/grownups'
  })
  await expectRoute(page, '/grownups')
  await page.evaluate(() => (location.hash = '#/grownups/setup?step=starts'))
  const step = page.locator('.wizard-step[data-step="starts"]')
  const before = (await readSave(page)).sections
  await tap(step.getByRole('button', { name: 'Play the music' }))
  await expect.poll(() => page.evaluate(() => (window as unknown as { __adverts: number }).__adverts)).toBe(1)
  await page.waitForTimeout(1000)
  await expect(step.getByRole('button', { name: 'The words start now' })).toBeDisabled()
  expect((await readSave(page)).sections).toEqual(before)
})

test('sections with a start but no line times can still be lined up with other music', async ({ page }) => {
  await answers(page, [])
  const save = setUpSave()
  for (const x of save.sections) for (const l of x.lines) l.time = null
  save.track = { mediaId: null, fileName: '', duration: null, standInYoutubeId: KARAOKE, playAlong: true }
  save.wizard = { at: 'starts', done: [], lineUp: true }
  const first = [...save.sections].filter((x) => x.track.start != null).sort((a, b) => a.track.start! - b.track.start!)[0]
  await seedSave(page, save)
  await page.goto('./#/today')
  await holdGate(page)
  await page.evaluate(() => (location.hash = '#/grownups/setup?step=starts'))
  const step = page.locator('.wizard-step[data-step="starts"]')
  await expect(step.locator('.line-up__first')).toHaveText(first.name)
  await tap(step.getByRole('button', { name: 'Keep them as they are' }))
  await expect(step.locator('.start-row')).toHaveCount(save.sections.length)
})

test('leaving out the words or the karaoke video means the song is not ready yet', async ({ page }) => {
  await answers(page, [foundWords(WHOLE_SONG)])
  const save = setUpSave()
  save.setup.complete = false
  await openNewSong(page, save)
  await typeInto(page.getByLabel('Song and singer'), 'Test Song')
  await tap(page.getByRole('button', { name: 'Make this song' }))
  const line = page.locator('.new-song .line-up')
  await expect(line).toBeVisible()
  expect((await readSave(page)).setup.complete).toBe(true)

  await tap(page.getByRole('button', { name: 'Change: her words' }))
  await tap(page.getByRole('radiogroup', { name: 'Her words' }).getByRole('radio', { name: 'None' }))
  await expect(page.getByRole('button', { name: 'Next: her words' })).toBeVisible()
  await expect(line).toHaveCount(0)
  let now = await readSave(page)
  expect(now.sections).toEqual([])
  expect(now.setup.complete).toBe(false)

  await tap(page.getByRole('radiogroup', { name: 'Her words' }).getByRole('radio').first())
  await expect(line).toBeVisible()
  await tap(page.getByText('See or change them'))
  const karaoke = page.locator('.find-kind[data-role="karaoke"]')
  await tap(karaoke.getByRole('button', { name: /^Change/ }))
  await tap(karaoke.getByRole('radio', { name: 'None' }))
  await expect(page.getByRole('button', { name: 'Next: add the music' })).toBeVisible()
  await expect(page.locator('[data-music="karaoke"]')).toBeHidden()
  now = await readSave(page)
  expect(now.track.playAlong).toBeUndefined()
  expect(now.setup.complete).toBe(false)
})

test('the lyrics site is down: it says so, and the song still gets its videos', async ({ page }) => {
  await answers(page, [])
  await page.context().route('https://lrclib.net/api/search**', (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: 'not an answer' }))
  await openNewSong(page)
  await typeInto(page.getByLabel('Song and singer'), 'Test Song')
  await tap(page.getByRole('button', { name: 'Make this song' }))
  await expect(page.getByRole('heading', { name: `${SEARCHES.length} videos added` })).toBeVisible()
  await expect(page.locator('.found-words').first()).toContainText('couldn’t be reached')
  await expect(page.getByRole('button', { name: 'Next: add the music' })).toBeVisible()
})

for (const lineUp of [true, false]) {
  test(`Play waits until the video can take it (${lineUp ? 'one tap' : 'tapping each section'})`, async ({ page }) => {
    await answers(page, [])
    const save = setUpSave()
    save.track = { mediaId: null, fileName: '', duration: null, standInYoutubeId: KARAOKE, playAlong: true }
    save.wizard = { at: 'starts', done: ['timing'], ...(lineUp ? { lineUp } : {}) }
    await seedSave(page, save)
    await page.goto('./#/today')
    await holdGate(page)
    await page.evaluate(() => (location.hash = '#/grownups/setup?step=starts'))
    await expect.poll(async () => (await ytPlayers(page)).length).toBe(1)
    // From now on YouTube is slow: the player is there, but takes no command until it is let go.
    await page.evaluate(() => {
      type Opts = { events: { onReady(): void } }
      const w = window as unknown as { YT: { Player: new (el: unknown, o: Opts) => unknown }; __letGo: () => void }
      const Real = w.YT.Player
      w.YT.Player = function (el: unknown, o: Opts) {
        const ready = o.events.onReady
        return new Real(el, { ...o, events: { ...o.events, onReady: () => (w.__letGo = ready) } })
      } as unknown as typeof Real
      location.hash = '#/grownups'
    })
    await expectRoute(page, '/grownups')
    await page.evaluate(() => (location.hash = '#/grownups/setup?step=starts'))
    const play = page.locator('.wizard-step[data-step="starts"]').getByRole('button', { name: 'Play the music' })
    await page.waitForFunction(() => !!(window as unknown as { __letGo?: unknown }).__letGo)
    await expect(play).toBeDisabled()
    await page.evaluate(() => (window as unknown as { __letGo: () => void }).__letGo())
    await expect(play).toBeEnabled()
    await tap(play)
    await expect.poll(async () => (await ytPlayers(page)).some((x) => x.playing)).toBe(true)
  })
}
