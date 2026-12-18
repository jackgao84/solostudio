/**
 * Find videos (version 1.8), on an iPad: a grown-up saves their YouTube key, searches for a song,
 * keeps the first video of each kind or picks another or None, and adds the song. YouTube's answers
 * are stand-ins routed by the check; a refusal is said plainly and adds nothing.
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

async function openSongs(page: Page): Promise<void> {
  await seedSave(page, setUpSave())
  await page.goto('./#/today')
  await holdGate(page)
  await tap(page.getByRole('button', { name: 'Songs' }))
  await expectRoute(page, '/grownups/songs')
}

test('save a key, find a song’s videos, change two picks and add the song', async ({ page }) => {
  const asked = await answerSearches(page)
  await openSongs(page)
  const card = page.locator('.find-videos')

  await typeInto(card.getByLabel('YouTube key'), 'not a key')
  await tap(card.getByRole('button', { name: 'Save key' }))
  await expect(card.locator('.import-error')).toBeVisible()
  await typeInto(card.getByLabel('YouTube key'), KEY)
  await tap(card.getByRole('button', { name: 'Save key' }))
  expect(await page.evaluate((k) => localStorage.getItem(k), KEYS.youtubeKey)).toBe(KEY)

  await typeInto(card.getByLabel('Song and singer'), 'Test Song Singer')
  await tap(card.getByRole('button', { name: 'Find videos' }))
  await expect(card.locator('.find-kind')).toHaveCount(SEARCHES.length)
  expect(asked).toEqual(SEARCHES.map((s) => `Test Song Singer ${s.words}`))
  await expect(card.locator('.find-kind[data-role="slow"]')).toContainText('Nothing found.')
  await card.scrollIntoViewIfNeeded()
  await checkScreen(page, 'grownup', 'find videos')

  // The second karaoke video, and no live performance.
  await tap(card.locator('.find-kind[data-role="karaoke"] .find-choice').nth(1))
  await tap(card.locator('.find-kind[data-role="performance"]').getByRole('radio', { name: 'None' }))
  await typeInto(card.getByLabel('Song name'), 'Test Song')
  await tap(card.getByRole('button', { name: 'Add this song' }))
  await expect(card.locator('.form-status')).toContainText('Added Test Song with 6 videos')

  const song = (await readSave(page)).songs.find((s) => s.name === 'Test Song')!
  const karaoke = SEARCHES.findIndex((s) => s.role === 'karaoke')
  const mirrored = SEARCHES.findIndex((s) => s.role === 'mirrored')
  expect(song.refs.map((r) => r.role)).toEqual(['listen', 'original', 'mirrored', 'tutorialFull', 'tutorialParts', 'karaoke'])
  expect(song.refs.find((r) => r.role === 'karaoke')?.youtubeId).toBe(idFor(karaoke, 2))
  expect(song.refs.find((r) => r.role === 'mirrored')).toMatchObject({ youtubeId: idFor(mirrored, 1), alreadyMirrored: true })
  // The key is never part of the save.
  expect(JSON.stringify(await readSave(page))).not.toContain(KEY)
})

test('a refusal from YouTube is said plainly, and nothing is added', async ({ page, problems }) => {
  await page.context().route('https://www.googleapis.com/youtube/v3/search**', (route) =>
    route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: { code: 403, errors: [{ reason: 'quotaExceeded' }] } }) }),
  )
  await openSongs(page)
  const card = page.locator('.find-videos')
  await typeInto(card.getByLabel('YouTube key'), KEY)
  await tap(card.getByRole('button', { name: 'Save key' }))
  await typeInto(card.getByLabel('Song and singer'), 'Test Song')
  await tap(card.getByRole('button', { name: 'Find videos' }))
  await expect(card.locator('.import-error')).toContainText('used up')
  await expect(card.locator('.find-kind')).toHaveCount(0)
  expect((await readSave(page)).songs).toEqual([])
  // The browser itself logs the refused search (a 403) as a failed load; that is the refusal this
  // check is about, so it is taken off the list. Any other problem still fails the check.
  const REFUSED = /^console\.error: Failed to load resource: the server responded with a status of 403/
  expect(problems.filter((p) => REFUSED.test(p)).length).toBeGreaterThan(0)
  for (let i = problems.length - 1; i >= 0; i--) if (REFUSED.test(problems[i])) problems.splice(i, 1)
})
