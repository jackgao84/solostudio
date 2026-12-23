/**
 * Searching for a video (version 1.11), on an iPad: from Videos, for the song she is on (add one, or
 * swap one she has), and from Lessons and narration, for a lesson or a move. The YouTube key is asked
 * for once. YouTube's answers are stand-ins routed by the check.
 */
import type { Page } from '@playwright/test'
import { FOUND } from '../src/model/find-videos'
import { KEYS } from '../src/storage/keys'
import { assertYouTubeRules, checkScreen, expect, holdGate, readSave, seedSave, setUpSave, tap, test, typeInto, ytPlayers } from './helpers'

const KEY = `AIza${'k'.repeat(35)}`
const SEARCH = 'https://www.googleapis.com/youtube/v3/search**'
const id = (n: number) => `F${n}`.padEnd(11, 'x')

/** YouTube answers every search with the same list; what was asked is kept. */
async function answers(page: Page): Promise<string[]> {
  const asked: string[] = []
  await page.context().route(SEARCH, (route) => {
    asked.push(new URL(route.request().url()).searchParams.get('q') ?? '')
    const items = Array.from({ length: FOUND }, (_, i) => ({ id: { videoId: id(i + 1) }, snippet: { title: `Found ${i + 1}`, channelTitle: 'A teacher' } }))
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items }) })
  })
  return asked
}

async function openGrown(page: Page, at: string, key: boolean): Promise<void> {
  const save = setUpSave()
  save.profile.songName = 'Test Song'
  await seedSave(page, save)
  if (key) await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEYS.youtubeKey, KEY] as const)
  await page.goto('./#/today')
  await holdGate(page)
  await page.evaluate((to) => (location.hash = `#${to}`), at)
}

test('find a tutorial for the song she is on: the key once, watch it here, then add it', async ({ page }) => {
  const asked = await answers(page)
  await openGrown(page, '/grownups/refs', false)
  const card = page.locator('.find-video-card')
  await expect(card.getByLabel('What to look for')).toHaveValue('Test Song dance tutorial')
  await typeInto(card.getByLabel('What to look for'), 'Test Song chorus slow tutorial')
  await tap(card.getByRole('button', { name: 'Search', exact: true }))
  // The first time only: the key. Nothing is asked of YouTube before it is there.
  expect(asked).toEqual([])
  await typeInto(card.getByLabel('YouTube key'), 'not a key')
  await tap(card.getByRole('button', { name: 'Save key and search' }))
  await expect(card.locator('.import-error')).toBeVisible()
  await typeInto(card.getByLabel('YouTube key'), KEY)
  await tap(card.getByRole('button', { name: 'Save key and search' }))

  await expect(card.locator('.found-video')).toHaveCount(FOUND)
  expect(asked).toEqual(['Test Song chorus slow tutorial'])
  await checkScreen(page, 'grownup', 'videos found')

  // Watch one here before choosing it; watching another closes the first.
  const found = (n: number) => card.locator('.found-video').nth(n - 1)
  await tap(found(2).getByRole('button', { name: 'Watch: Found 2' }))
  await expect.poll(async () => (await ytPlayers(page)).map((p) => p.videoId)).toEqual([id(2)])
  await assertYouTubeRules(page, 'a found video')
  await tap(found(3).getByRole('button', { name: 'Watch: Found 3' }))
  await expect.poll(async () => (await ytPlayers(page)).map((p) => p.videoId)).toEqual([id(3)])

  const before = (await readSave(page)).refs.length
  await tap(found(3).getByRole('button', { name: 'Add to her videos: Found 3' }))
  await expect(card.locator('.saved-note')).toHaveText('Added: Found 3. It is in the practice room now.')
  await expect.poll(async () => (await ytPlayers(page)).length).toBe(0)
  const now = await readSave(page)
  expect(now.refs).toHaveLength(before + 1)
  expect(now.refs.at(-1)).toMatchObject({ role: 'added', label: 'Found 3', youtubeId: id(3) })
  expect(JSON.stringify(now)).not.toContain(KEY)
})

test('swap one of her videos for another found the same way', async ({ page }) => {
  const asked = await answers(page)
  await openGrown(page, '/grownups/refs', true)
  const refId = (await readSave(page)).refs.find((r) => r.role === 'tutorialFull')!.id
  const row = page.locator(`.ref-row[data-ref-id="${refId}"]`)
  await tap(row.getByRole('button', { name: /^Find another/ }))
  // It searches by itself, for this kind of video.
  await expect(row.locator('.found-video')).toHaveCount(FOUND)
  expect(asked).toEqual(['Test Song dance tutorial'])
  await checkScreen(page, 'grownup', 'finding another tutorial')
  await tap(row.getByRole('button', { name: 'Use this one: Found 2' }))
  await expect(row.locator('.found-video')).toHaveCount(0)
  await expect(row.locator('input[name="youtubeId"]')).toHaveValue(id(2))
  expect((await readSave(page)).refs.find((r) => r.role === 'tutorialFull')?.youtubeId).toBe(id(2))
})

test('find another video for a move and a lesson', async ({ page }) => {
  const asked = await answers(page)
  await openGrown(page, '/grownups/lessons', true)
  await tap(page.getByText('Moves: change a video'))
  const move = page.locator('.lesson-admin[data-move="robot"]')
  await tap(move.getByRole('button', { name: 'Find another: The robot' }))
  await expect(move.locator('.found-video')).toHaveCount(FOUND)
  expect(asked[0]).toMatch(/robot.*tutorial/)
  await checkScreen(page, 'grownup', 'finding a move’s video')
  await tap(move.getByRole('button', { name: 'Use this one: Found 4' }))
  await expect(move.getByText('Saved.')).toBeVisible()
  const lesson = page.locator('.lesson-admin[data-lesson]').first()
  await tap(lesson.getByRole('button', { name: /^Find another/ }))
  await tap(lesson.getByRole('button', { name: 'Use this one: Found 1' }))
  await expect(lesson.getByText('Saved.')).toBeVisible()
  const now = await readSave(page)
  expect(now.lessons.moves!.videos).toEqual({ robot: { youtubeId: id(4), start: 0 } })
  expect(Object.values(now.lessons.videos)).toEqual([{ youtubeId: id(1), start: 0 }])
  await page.evaluate(() => (location.hash = '#/move/robot'))
  await expect(page.locator('iframe')).toHaveAttribute('src', new RegExp(`/embed/${id(4)}\\?`))
})

test('nothing found, and a refusal, are said plainly', async ({ page, problems }) => {
  let refuse = false
  await page.context().route(SEARCH, (route) =>
    refuse
      ? route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: { code: 403, errors: [{ reason: 'quotaExceeded' }] } }) })
      : route.fulfill({ status: 200, contentType: 'application/json', body: '{"items":[]}' }),
  )
  await openGrown(page, '/grownups/refs', true)
  const card = page.locator('.find-video-card')
  await tap(card.getByRole('button', { name: 'Search', exact: true }))
  await expect(card.locator('.import-error')).toContainText('found nothing')
  refuse = true
  await tap(card.getByRole('button', { name: 'Search', exact: true }))
  await expect(card.locator('.import-error')).toContainText('used up')
  // The refused search is logged by the browser itself as a failed load: that is what this check is about.
  const REFUSED = /^console\.error: Failed to load resource: the server responded with a status of 403/
  for (let i = problems.length - 1; i >= 0; i--) if (REFUSED.test(problems[i])) problems.splice(i, 1)
})
