/**
 * Find videos (version 1.8; since 1.9 it is how a new song starts), on an iPad: a grown-up types a
 * song, saves their YouTube key the first time, and the song is made with its videos filled in. Any
 * video can then be swapped for another or None. YouTube's answers are stand-ins routed by the check;
 * a refusal is said plainly and adds nothing.
 */
import type { Page } from '@playwright/test'
import { SEARCHES } from '../src/model/find-videos'
import { KEYS } from '../src/storage/keys'
import { checkScreen, expect, expectRoute, holdGate, readSave, seedSave, setUpSave, tap, test, typeInto } from './helpers'

const KEY = `AIza${'k'.repeat(35)}`
const idFor = (i: number, n: number) => `${String.fromCharCode(65 + i)}${n}`.padEnd(11, 'x')

async function answerSearches(page: Page): Promise<string[]> {
  const asked: string[] = []
  await page.context().route('https://www.googleapis.com/youtube/v3/search**', (route) => {
    const u = new URL(route.request().url())
    const q = u.searchParams.get('q') ?? ''
    asked.push(q)
    const i = SEARCHES.findIndex((s) => q.endsWith(s.words))
    const items = i === SEARCHES.findIndex((s) => s.role === 'slow') ? [] : [1, 2].map((n) => ({ id: { videoId: idFor(i, n) }, snippet: { title: `Video ${n} for ${SEARCHES[i].words}`, channelTitle: 'Channel' } }))
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items }) })
  })
  return asked
}

async function openNewSong(page: Page): Promise<void> {
  await seedSave(page, setUpSave())
  await page.goto('./#/today')
  await holdGate(page)
  await tap(page.getByRole('button', { name: 'New song' }))
  await expectRoute(page, '/grownups/new-song')
}

test('type a song, save a key once, and its videos fill in by themselves; then change two of them', async ({ page }) => {
  const asked = await answerSearches(page)
  await openNewSong(page)
  const card = page.locator('.new-song')

  await typeInto(card.getByLabel('Song and singer'), 'Test Song Singer')
  await tap(card.getByRole('button', { name: 'Make this song' }))
  // The first time only: the key. Nothing is asked of YouTube, or added, before it is there.
  await typeInto(card.getByLabel('YouTube key'), 'not a key')
  await tap(card.getByRole('button', { name: 'Save key and find the videos' }))
  await expect(card.locator('.import-error')).toBeVisible()
  expect(asked).toEqual([])
  expect((await readSave(page)).songs).toEqual([])
  await checkScreen(page, 'grownup', 'new song: the key')
  await typeInto(card.getByLabel('YouTube key'), KEY)
  await tap(card.getByRole('button', { name: 'Save key and find the videos' }))

  // Every kind searched, a video of each filled in, and the song made: nothing else to tap.
  await expect(card.locator('.find-kind')).toHaveCount(SEARCHES.length)
  expect(await page.evaluate((k) => localStorage.getItem(k), KEYS.youtubeKey)).toBe(KEY)
  expect(asked).toEqual(SEARCHES.map((s) => `Test Song Singer ${s.words}`))
  await expect(card.locator('.find-kind[data-role="slow"]')).toContainText('Nothing found.')
  await expect(card.getByRole('heading', { name: '7 videos added' })).toBeVisible()
  let now = await readSave(page)
  expect(now.profile.songName).toBe('Test Song Singer')
  expect(now.refs.map((r) => r.role)).toEqual(['listen', 'original', 'performance', 'mirrored', 'tutorialFull', 'tutorialParts', 'karaoke'])
  await checkScreen(page, 'grownup', 'new song: its videos')

  // The second karaoke video, and no live performance.
  const kind = (role: string) => card.locator(`.find-kind[data-role="${role}"]`)
  await tap(kind('karaoke').getByRole('button', { name: /^Change/ }))
  await tap(kind('karaoke').locator('.find-choice').nth(1))
  await tap(kind('performance').getByRole('button', { name: /^Change/ }))
  await checkScreen(page, 'grownup', 'new song: changing a video')
  await tap(kind('performance').getByRole('radio', { name: 'None' }))
  await typeInto(card.getByLabel('Song name'), 'Test Song')
  await expect(card.getByRole('heading', { name: '6 videos added' })).toBeVisible()

  now = await readSave(page)
  const karaoke = SEARCHES.findIndex((s) => s.role === 'karaoke')
  const mirrored = SEARCHES.findIndex((s) => s.role === 'mirrored')
  expect(now.profile.songName).toBe('Test Song')
  expect(now.refs.map((r) => r.role)).toEqual(['listen', 'original', 'mirrored', 'tutorialFull', 'tutorialParts', 'karaoke'])
  expect(now.refs.find((r) => r.role === 'karaoke')?.youtubeId).toBe(idFor(karaoke, 2))
  expect(now.refs.find((r) => r.role === 'mirrored')).toMatchObject({ youtubeId: idFor(mirrored, 1), alreadyMirrored: true })
  // The key is never part of the save.
  expect(JSON.stringify(now)).not.toContain(KEY)
})

test('a refusal from YouTube is said plainly, and nothing is added', async ({ page, problems }) => {
  await page.context().route('https://www.googleapis.com/youtube/v3/search**', (route) =>
    route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: { code: 403, errors: [{ reason: 'quotaExceeded' }] } }) }),
  )
  await openNewSong(page)
  const card = page.locator('.new-song')
  await typeInto(card.getByLabel('Song and singer'), 'Test Song')
  await tap(card.getByRole('button', { name: 'Make this song' }))
  await typeInto(card.getByLabel('YouTube key'), KEY)
  await tap(card.getByRole('button', { name: 'Save key and find the videos' }))
  await expect(card.locator('.import-error')).toContainText('used up')
  await expect(card.locator('.find-kind')).toHaveCount(0)
  expect((await readSave(page)).songs).toEqual([])
  // The browser itself logs the refused search (a 403) as a failed load; that is the refusal this
  // check is about, so it is taken off the list. Any other problem still fails the check.
  const REFUSED = /^console\.error: Failed to load resource: the server responded with a status of 403/
  expect(problems.filter((p) => REFUSED.test(p)).length).toBeGreaterThan(0)
  for (let i = problems.length - 1; i >= 0; i--) if (REFUSED.test(problems[i])) problems.splice(i, 1)
})
