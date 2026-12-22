/**
 * Setup one step at a time (version 1.9), on an iPad:
 *  - New song goes straight through: the song, its videos, her track, her lines, a tap as each section
 *    starts, the show date. One step on screen at a time, each leading to the next;
 *  - a song can be started without a YouTube key or its videos, and left for later without taking her
 *    off the song she is on;
 *  - after a show has been, the date step sets the next one, so her new plan starts from today;
 *  - the grown-ups' home and Songs say how far each song has got and what comes next.
 * YouTube's answers are stand-ins routed by the check, and every line is a placeholder.
 */
import type { Page } from '@playwright/test'
import { addDays } from '../src/model/dates'
import { SEARCHES } from '../src/model/find-videos'
import { KEYS } from '../src/storage/keys'
import { lyricLine } from '../tests/fixtures/placeholders'
import { TRACK_FILE, checkScreen, expect, expectRoute, holdGate, holdTrack, readSave, releaseTrack, seedSave, setUpSave, tap, test, today, typeInto, wav } from './helpers'

const KEY = `AIza${'k'.repeat(35)}`

async function answerSearches(page: Page): Promise<void> {
  await page.context().route('https://www.googleapis.com/youtube/v3/search**', (route) => {
    const q = new URL(route.request().url()).searchParams.get('q') ?? ''
    const i = SEARCHES.findIndex((s) => q.endsWith(s.words))
    const items = [1, 2].map((n) => ({ id: { videoId: `${String.fromCharCode(65 + i)}${n}`.padEnd(11, 'x') }, snippet: { title: `Video ${n} for ${SEARCHES[i].words}`, channelTitle: 'Channel' } }))
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items }) })
  })
}

/** Only this step is on screen, whatever else the page holds. */
async function onlyStep(page: Page, step: string): Promise<void> {
  await expect(page.locator(`.wizard-step[data-step="${step}"]`)).toHaveClass(/is-open/)
  await expect(page.locator('.wizard-step:visible')).toHaveCount(1)
  await expect(page.locator('.wizard-step:visible')).toHaveAttribute('data-step', step)
}

test('from a song’s name to ready to practise, one step at a time', async ({ page }) => {
  test.setTimeout(150_000)
  await answerSearches(page)
  const save = setUpSave()
  save.show = null
  save.plan = null
  await seedSave(page, save)
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEYS.youtubeKey, KEY] as const)
  await page.goto('./#/today')
  await holdGate(page)
  await tap(page.getByRole('button', { name: 'New song' }))

  // With the key saved, typing the song is all it takes.
  await typeInto(page.getByLabel('Song and singer'), 'Test Song')
  await tap(page.getByRole('button', { name: 'Make this song' }))
  await expect(page.getByRole('heading', { name: `${SEARCHES.length} videos added` })).toBeVisible()
  await tap(page.getByRole('button', { name: 'Next: add the music' }))

  await expectRoute(page, '/grownups/setup')
  await onlyStep(page, 'track')
  await expect(page.locator('.setup-dots')).toHaveAttribute('aria-label', '2 of 6 done')
  await checkScreen(page, 'grownup', 'one step: the music')
  await page.locator('input[type="file"][name="track"]').setInputFiles({ name: TRACK_FILE, mimeType: 'audio/wav', buffer: wav(12) })

  await onlyStep(page, 'lines')
  await page.locator('textarea[name="songText"]').fill(['[Verse 1]', lyricLine(1, 'Verse 1'), '[Chorus]', lyricLine(1, 'Chorus')].join('\n'))
  await tap(page.getByRole('button', { name: 'Save her lines' }))

  await onlyStep(page, 'starts')
  await tap(page.getByRole('button', { name: 'Play her track' }))
  await page.waitForTimeout(700)
  await tap(page.getByRole('button', { name: 'Verse 1 starts now' }))
  await page.waitForTimeout(1500)
  await tap(page.getByRole('button', { name: 'Chorus starts now' }))
  await expect(page.locator('.setup-dots')).toHaveAttribute('aria-label', '5 of 6 done')
  await tap(page.getByRole('button', { name: /^Next:/ }))

  await onlyStep(page, 'dates')
  await page.locator('[name="showDate"]').fill(addDays(today(), 25))
  await tap(page.getByRole('button', { name: 'Save dates' }))
  await expect(page.locator('.setup-dots')).toHaveAttribute('aria-label', '6 of 6 done')
  await expect(page.locator('.setup-ready')).toBeVisible()
  await checkScreen(page, 'grownup', 'all set')

  // The exact follow-along, line timing and beat can wait: they are one tap away, never in the way.
  await expect(page.locator('.wizard-step[data-step="follow"]')).toBeHidden()
  await tap(page.getByRole('button', { name: 'All the steps' }))
  await expect(page.locator('.wizard-step:visible')).toHaveCount(7)
  await checkScreen(page, 'grownup', 'all the steps')

  await tap(page.getByRole('button', { name: 'Back to practice' }))
  await expectRoute(page, '/today')
  await expect(page.locator('.dday')).toHaveText('D-25')
  const now = await readSave(page)
  expect(now.profile.songName).toBe('Test Song')
  expect(now.refs).toHaveLength(SEARCHES.length)
  expect(now.sections.map((s) => s.name)).toEqual(['Verse 1', 'Chorus'])
  // The song she had is on the shelf, untouched.
  expect(now.songs.map((s) => s.sections)).toEqual([save.sections])
})

test('no key: the song can start without videos, and be left for later without moving her off her song', async ({ page }) => {
  const save = setUpSave()
  save.profile.songName = 'First song'
  await seedSave(page, save)
  await page.goto('./#/today')
  await holdGate(page)
  await expect(page.locator('.project')).toContainText('First song')
  await tap(page.getByRole('button', { name: 'New song' }))
  await tap(page.getByRole('button', { name: 'Make this song' }))
  await expect(page.locator('.import-error')).toBeVisible()
  await typeInto(page.getByLabel('Song and singer'), 'Second song')
  await tap(page.getByRole('button', { name: 'Make this song' }))
  await tap(page.getByRole('button', { name: 'Start it without videos' }))
  await expect(page.locator('.new-song')).toContainText('Second song')
  expect((await readSave(page)).profile.songName).toBe('Second song')
  await tap(page.getByRole('button', { name: 'Do the rest later' }))

  await expectRoute(page, '/grownups/songs')
  let now = await readSave(page)
  expect(now.songId).toBe('song-1')
  expect(now.sections).toEqual(save.sections)
  const row = page.locator('.song-row[data-song="song-2"]')
  await expect(row).toContainText('Next: add the music')
  await expect(row.locator('.setup-dots')).toHaveAttribute('aria-label', '2 of 6 done')
  await checkScreen(page, 'grownup', 'songs as projects')
  await tap(row.getByRole('button', { name: 'Carry on' }))
  await expectRoute(page, '/grownups/setup')
  await onlyStep(page, 'track')
  now = await readSave(page)
  expect(now.songId).toBe('song-2')
})

test('after the show, the date step sets the next show and her plan starts from today', async ({ page }) => {
  const save = setUpSave()
  save.show = { name: 'Showcase', date: addDays(today(), -3) }
  save.plan!.startDate = addDays(today(), -30)
  await seedSave(page, save)
  await page.goto('./#/today')
  await holdGate(page)
  await page.evaluate(() => (location.hash = '#/grownups/setup?step=dates'))
  await onlyStep(page, 'dates')
  const step = page.locator('.wizard-step[data-step="dates"]')
  await expect(step.locator('[name="showDate"]')).toHaveCount(0)
  await typeInto(step.locator('[name="newShowName"]'), 'Talent show')
  await step.locator('[name="newShowDate"]').fill(addDays(today(), 40))
  await tap(step.getByRole('button', { name: 'Reset the plan for this show' }))
  await tap(step.getByRole('button', { name: 'Yes, reset it' }))
  await expect(step).toHaveClass(/is-done/)
  const now = await readSave(page)
  expect(now.show).toEqual({ name: 'Talent show', date: addDays(today(), 40) })
  expect(now.pastShows).toEqual([save.show])
  expect(now.plan?.startDate).toBe(today())
})

test('two taps too close together: the step says so and is not done until they are tapped again', async ({ page }) => {
  await seedSave(page, setUpSave({ sections: 2 }))
  await page.goto('./#/today')
  await holdGate(page)
  await page.evaluate(() => (location.hash = '#/grownups/setup?step=track'))
  await page.locator('input[type="file"][name="track"]').setInputFiles({ name: TRACK_FILE, mimeType: 'audio/wav', buffer: wav(12) })
  await expect.poll(async () => (await readSave(page)).track.mediaId).toBeTruthy()
  await page.evaluate(() => (location.hash = '#/grownups/setup?step=starts'))
  const step = page.locator('.wizard-step[data-step="starts"]')
  await tap(step.getByRole('button', { name: 'Tap them again' }))
  await tap(step.getByRole('button', { name: 'Play her track' }))
  await page.waitForTimeout(800)
  // Both buttons sit in the same place, so a double tap marks two sections at once.
  await step.locator('.tap-big').click()
  await step.locator('.tap-big').click()
  await expect(step.locator('.import-error')).toContainText('Verse 1')
  await expect(step).not.toHaveClass(/is-done/)
  await expect(page.locator('.setup-ready')).toHaveCount(0)

  await tap(step.getByRole('button', { name: 'Tap them again' }))
  await tap(step.getByRole('button', { name: 'Play her track' }))
  await page.waitForTimeout(500)
  await tap(step.locator('.tap-big'))
  await page.waitForTimeout(1500)
  await tap(step.locator('.tap-big'))
  await expect(step).toHaveClass(/is-done/)
  await expect(step.locator('.import-error')).toHaveCount(0)
  await expect(page.locator('.setup-ready')).toBeVisible()
})

test('a step opened while her track is still saving stays open when it finishes', async ({ page }) => {
  await seedSave(page, setUpSave())
  await page.goto('./#/today')
  await holdGate(page)
  await tap(page.getByRole('button', { name: /^(Set up|Carry on setting up)/ }))
  const all = page.getByRole('button', { name: 'All the steps' })
  if (await all.isVisible()) await tap(all)
  const head = (step: string) => page.locator(`.wizard-step[data-step="${step}"] .wizard-step__head`)
  if (!(await page.locator('input[type="file"][name="track"]').count())) await tap(head('track'))
  await holdTrack(page)
  await page.locator('input[type="file"][name="track"]').setInputFiles({ name: TRACK_FILE, mimeType: 'audio/wav', buffer: wav(8) })
  await tap(head('dates'))
  await expect(page.locator('.wizard-step[data-step="dates"]')).toHaveClass(/is-open/)

  expect(await releaseTrack(page), 'her track was held').toBeGreaterThan(0)
  await expect.poll(async () => (await readSave(page)).track.mediaId).toBeTruthy()
  await expect(page.locator('.wizard-step[data-step="track"]')).toHaveClass(/is-done/)
  await expect(page.locator('.wizard-step[data-step="dates"]')).toHaveClass(/is-open/)
})
