/**
 * No show needed (version 1.17.1), on an iPad: a new song is all set without a show date, on the page it
 * is made on, in setup and on the grown-ups' home. The date can still be added, and is then counted.
 * YouTube's and the lyrics site's answers are stand-ins, and every line is a placeholder.
 */
import type { Page } from '@playwright/test'
import { addDays } from '../src/model/dates'
import { SEARCHES } from '../src/model/find-videos'
import { KEYS } from '../src/storage/keys'
import type { SaveData } from '../src/storage/schema'
import { WHOLE_SONG, foundWords } from '../tests/fixtures/found-words'
import { checkScreen, expect, expectRoute, holdGate, readSave, seedSave, setUpSave, tap, test, today, TRACK_FILE, typeInto, wav } from './helpers'

const ALL_SET = 'All set: she can practise this song now.'

function noShow(): SaveData {
  const save = setUpSave()
  save.tour.seen = true
  save.show = null
  save.plan = null
  return save
}

/** One video of each kind, the karaoke one as long as the song, and its words. */
async function answers(page: Page): Promise<void> {
  const json = (body: unknown) => ({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) })
  await page.context().route('https://www.googleapis.com/youtube/v3/search**', (route) => {
    const q = new URL(route.request().url()).searchParams.get('q') ?? ''
    const i = SEARCHES.findIndex((s) => q.endsWith(s.words))
    return route.fulfill(json({ items: [{ id: { videoId: `V${i}`.padEnd(11, 'x') }, snippet: { title: `Test Song ${SEARCHES[i]?.words}`, channelTitle: 'Channel' } }] }))
  })
  await page.context().route('https://www.googleapis.com/youtube/v3/videos**', (route) => {
    const ids = new URL(route.request().url()).searchParams.get('id') ?? ''
    return route.fulfill(json({ items: ids.split(',').map((id) => ({ id, contentDetails: { duration: 'PT2M20S' } })) }))
  })
  await page.context().route('https://lrclib.net/api/search**', (route) => route.fulfill(json([foundWords(WHOLE_SONG, { length: 140 })])))
}

test('a new song is all set after the one tap; a date can still be added', async ({ page }) => {
  await answers(page)
  await seedSave(page, noShow())
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEYS.youtubeKey, `AIza${'k'.repeat(35)}`] as const)
  await page.goto('./#/today')
  await holdGate(page)
  await tap(page.getByRole('button', { name: 'New song' }))
  await typeInto(page.getByLabel('Song and singer'), 'Test Song Test Singer')
  await tap(page.getByRole('button', { name: 'Make this song' }))
  const card = page.locator('.new-song')
  await expect(card.locator('.setup-left')).toHaveText('1 thing left')

  const line = card.locator('.line-up')
  await tap(line.getByRole('button', { name: 'Play the music' }))
  const now = line.getByRole('button', { name: 'The words start now' })
  await expect(now).toBeEnabled()
  await page.waitForTimeout(1200)
  await tap(now)
  await expect(card.locator('.setup-left')).toHaveText(ALL_SET)
  await expect(page.locator('.setup-dots')).toHaveAttribute('aria-label', '5 of 5 done')
  await checkScreen(page, 'grownup', 'all set without a show')

  const show = card.locator('.show-date')
  await expect(show.getByRole('heading')).toHaveText('A show, if there is one')
  await show.getByLabel('Show date').fill(addDays(today(), 25))
  await tap(show.getByRole('button', { name: 'Save the date' }))
  await expect(show.getByRole('heading')).toHaveText('The show')
  await expect(page.locator('.setup-dots')).toHaveAttribute('aria-label', '6 of 6 done')
  await expect(card.locator('.setup-left')).toHaveText(ALL_SET)
})

test('setup says all set without a date, and offers it as something extra', async ({ page }) => {
  await seedSave(page, noShow())
  await page.goto('./#/today')
  await holdGate(page)
  await page.evaluate(() => (location.hash = '#/grownups/setup?step=track'))
  await page.locator('input[type="file"][name="track"]').setInputFiles({ name: TRACK_FILE, mimeType: 'audio/wav', buffer: wav(12) })
  await expect.poll(async () => (await readSave(page)).track.mediaId).toBeTruthy()
  await expect(page.locator('.setup-ready')).toContainText(ALL_SET)
  await expect(page.locator('.wizard-step[data-step="track"]')).toHaveClass(/is-open/)
  await expect(page.getByRole('button', { name: 'Next: a show date, if there is one' })).toBeVisible()
  await checkScreen(page, 'grownup', 'setup all set without a show')
})

for (const [name, show] of [['no show', null], ['a show that has been', { name: 'Showcase', date: addDays(today(), -10) }]] as const) {
  test(`the grown-ups’ home says the song is ready, and nothing about a date (${name})`, async ({ page }) => {
    const save = noShow()
    save.show = show
    save.track = { ...save.track, mediaId: null, standInYoutubeId: 'JSFG-IE8n_c', playAlong: true }
    await seedSave(page, save)
    await page.goto('./#/today')
    await holdGate(page)
    const project = page.locator('.project')
    await expect(project).toContainText('Ready to practise.')
    await expect(project).not.toContainText(/date/i)
    await tap(project.getByRole('button', { name: 'Set up: check or change' }))
    await expectRoute(page, '/grownups/setup')
    await expect(page.locator('.wizard-step:visible')).toHaveCount(7)
  })
}
