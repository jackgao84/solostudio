/**
 * A new song on one page (version 1.12), on an iPad: once a song is typed, everything left is on the
 * page it lands on. One tap lines up the words, the show date is a field below it, and the videos are
 * folded away unless one needs a look. The karaoke video picked is the one as long as the song.
 * YouTube's and the lyrics site's answers are stand-ins, and every line is a placeholder.
 */
import type { Page } from '@playwright/test'
import { addDays } from '../src/model/dates'
import { SEARCHES } from '../src/model/find-videos'
import { KEYS } from '../src/storage/keys'
import type { SaveData } from '../src/storage/schema'
import { WHOLE_SONG, foundWords } from '../tests/fixtures/found-words'
import { checkScreen, expect, expectRoute, holdGate, readSave, seedSave, setUpSave, tap, test, today, typeInto, ytPlayers } from './helpers'

const KEY = `AIza${'k'.repeat(35)}`
/** The song the lyrics site finds is 140 seconds long. */
const SONG = 140
const kar = (n: number) => `KARAOKE${n}`.padEnd(11, 'x')

/** Two videos of each kind, and karaoke videos of these lengths, in this order. */
async function answers(page: Page, karaoke: number[], title = 'Test Song Karaoke'): Promise<string[]> {
  const lengthsAsked: string[] = []
  const json = (body: unknown) => ({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) })
  await page.context().route('https://www.googleapis.com/youtube/v3/search**', (route) => {
    const q = new URL(route.request().url()).searchParams.get('q') ?? ''
    const i = SEARCHES.findIndex((s) => q.endsWith(s.words))
    const ids = SEARCHES[i]?.role === 'karaoke' ? karaoke.map((_, n) => kar(n)) : [1, 2].map((n) => `${String.fromCharCode(65 + i)}${n}`.padEnd(11, 'x'))
    return route.fulfill(json({ items: ids.map((videoId, n) => ({ id: { videoId }, snippet: { title: videoId.startsWith('KARAOKE') ? `${title} ${n}` : `Video ${n} for ${SEARCHES[i]?.words}`, channelTitle: 'Channel' } })) }))
  })
  await page.context().route('https://www.googleapis.com/youtube/v3/videos**', (route) => {
    const ids = new URL(route.request().url()).searchParams.get('id') ?? ''
    lengthsAsked.push(ids)
    return route.fulfill(json({ items: ids.split(',').map((id) => ({ id, contentDetails: { duration: `PT${Math.floor(karaoke[Number(id[7])] / 60)}M${karaoke[Number(id[7])] % 60}S` } })) }))
  })
  await page.context().route('https://lrclib.net/api/search**', (route) => route.fulfill(json([foundWords(WHOLE_SONG, { length: SONG })])))
  return lengthsAsked
}

async function makeSong(page: Page, save: SaveData): Promise<void> {
  await seedSave(page, save)
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEYS.youtubeKey, KEY] as const)
  await page.goto('./#/today')
  await holdGate(page)
  await tap(page.getByRole('button', { name: 'New song' }))
  await typeInto(page.getByLabel('Song and singer'), 'Test Song Test Singer')
  await tap(page.getByRole('button', { name: 'Make this song' }))
  await expect(page.locator('.new-song .line-up')).toBeVisible()
}

async function lineUp(page: Page): Promise<void> {
  const line = page.locator('.new-song .line-up')
  await tap(line.getByRole('button', { name: 'Play the music' }))
  const now = line.getByRole('button', { name: 'The words start now' })
  await expect(now).toBeEnabled()
  await page.waitForTimeout(1200)
  await tap(now)
  await expect(line.locator('.saved-note')).toBeVisible()
}

test('one page from the song’s name to all set: one tap, and a show date if there is one', async ({ page }) => {
  await answers(page, [SONG])
  const save = setUpSave()
  save.show = null
  save.plan = null
  await makeSong(page, save)
  const card = page.locator('.new-song')
  await expect(card.locator('.setup-left')).toHaveText('1 thing left')
  // The song is called what the lyrics site calls it, without the singer.
  await expect(card.getByLabel('Song name')).toHaveValue('Test Song')
  expect((await readSave(page)).profile.songName).toBe('Test Song')
  // The videos are folded away: none of them needs a look.
  await expect(card.getByRole('heading', { name: `${SEARCHES.length} videos added` })).toBeVisible()
  await expect(card.locator('.find-kind:visible')).toHaveCount(0)
  await checkScreen(page, 'grownup', 'a new song on one page')

  await lineUp(page)
  await expect(card.locator('.setup-left')).toHaveText('All set: she can practise this song now.')
  // Checked by ear, right here.
  const line = card.locator('.line-up')
  await tap(line.getByRole('button', { name: 'Hear the Chorus', exact: true }))
  await expect.poll(async () => (await ytPlayers(page))[0]?.playing).toBe(true)
  await tap(line.getByRole('button', { name: 'Stop' }))
  await expect.poll(async () => (await ytPlayers(page))[0]?.playing).toBe(false)

  const show = card.locator('.show-date')
  await tap(show.getByRole('button', { name: 'Save the date' }))
  await expect(show.locator('.import-error')).toBeVisible()
  await typeInto(show.getByLabel('Show name'), 'Talent show')
  await show.getByLabel('Show date').fill(addDays(today(), 25))
  await tap(show.getByRole('button', { name: 'Save the date' }))
  await expect(show).toContainText('Talent show')
  await expect(card.locator('.setup-left')).toHaveText('All set: she can practise this song now.')
  await expect(page.locator('.setup-dots')).toHaveAttribute('aria-label', '6 of 6 done')
  await checkScreen(page, 'grownup', 'all set on one page')

  await tap(card.getByRole('button', { name: 'Back to practice' }))
  await expectRoute(page, '/today')
  await expect(page.locator('.dday')).toHaveText('D-25')
  expect(await ytPlayers(page)).toEqual([])
  const now = await readSave(page)
  expect(now.show).toEqual({ name: 'Talent show', date: addDays(today(), 25) })
  expect(now.plan?.startDate).toBe(today())
  expect(now.wizard.lineUp).toBeUndefined()
})

test('the karaoke video as long as the song is her music; one that isn’t says so and asks for the tap again', async ({ page }) => {
  // YouTube's first is a longer cut; the second is the song; the third has title cards.
  const asked = await answers(page, [200, SONG + 1, SONG + 22])
  await makeSong(page, setUpSave())
  const card = page.locator('.new-song')
  expect(asked).toEqual([[0, 1, 2].map(kar).join(',')])
  expect((await readSave(page)).track.standInYoutubeId).toBe(kar(1))
  await expect.poll(async () => (await ytPlayers(page)).map((p) => p.videoId)).toEqual([kar(1)])
  // Her show already has its date: there is only the tap.
  await expect(card.locator('.setup-left')).toHaveText('1 thing left')
  await expect(card.locator('.show-date input')).toHaveCount(0)
  await lineUp(page)
  await expect(card.locator('.setup-left')).toHaveText('All set: she can practise this song now.')

  await tap(card.getByText('See or change them'))
  const row = card.locator('.find-kind[data-role="karaoke"]')
  await expect(row.locator('.find-kind__check')).toHaveCount(0)
  await tap(row.getByRole('button', { name: /^Change/ }))
  await expect(row.getByRole('radio').nth(0)).toContainText('2:21')
  await tap(row.getByRole('radio', { name: /3:20/ }))
  await expect(row.locator('.find-kind__check')).toContainText('60 seconds longer than the song')
  await checkScreen(page, 'grownup', 'a karaoke video that doesn’t fit')
  await expect(card.locator('.setup-left')).toHaveText('1 thing left')
  await expect.poll(async () => (await ytPlayers(page)).map((p) => p.videoId)).toEqual([kar(0)])
  await expect(card.locator('.line-up').getByRole('button', { name: 'The words start now' })).toBeVisible()
})

test('when no karaoke video fits, it is said without opening the list', async ({ page }) => {
  await answers(page, [90, 95])
  await makeSong(page, setUpSave())
  const row = page.locator('.new-song .find-kind:visible')
  await expect(row).toHaveCount(1)
  await expect(row).toHaveAttribute('data-role', 'karaoke')
  await expect(row.locator('.find-kind__check')).toContainText('50 seconds shorter than the song')
  // Before the tap, not after it.
  const [warning, line] = await Promise.all([row.boundingBox(), page.locator('.new-song .line-up').boundingBox()])
  expect(warning!.y + warning!.height).toBeLessThanOrEqual(line!.y)
  await checkScreen(page, 'grownup', 'no karaoke video fits')
})

test('once a show has been, the next one is set on the same page', async ({ page }) => {
  await answers(page, [SONG])
  const save = setUpSave()
  save.show = { name: 'Showcase', date: addDays(today(), -3) }
  save.plan!.startDate = addDays(today(), -30)
  await makeSong(page, save)
  const show = page.locator('.new-song .show-date')
  await typeInto(show.locator('[name="newShowName"]'), 'Talent show')
  await show.locator('[name="newShowDate"]').fill(addDays(today(), 40))
  await tap(show.getByRole('button', { name: 'Reset the plan for this show' }))
  await tap(show.getByRole('button', { name: 'Yes, reset it' }))
  await expect(show).toContainText('Talent show')
  await expect(show.locator('input')).toHaveCount(0)
  const now = await readSave(page)
  expect(now.show).toEqual({ name: 'Talent show', date: addDays(today(), 40) })
  expect(now.pastShows).toEqual([save.show])
  expect(now.sections).toHaveLength(9)
})
