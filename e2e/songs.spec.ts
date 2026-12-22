/**
 * The song library (version 1.6), on an iPad: a grown-up adds a second song and switches to it; the
 * first song's sections, lines and tempo wait on the shelf and come back exactly as they were when
 * she picks it again on My songs.
 */
import { KID_COPY } from '../src/content/kid'
import { fill } from '../src/ui/dom'
import { checkScreen, expect, expectRoute, holdGate, readSave, seedSave, setUpSave, tap, test, typeInto } from './helpers'

const S = KID_COPY.songs

test('a second song, and back to the first with nothing lost', async ({ page }) => {
  const save = setUpSave()
  save.profile.songName = 'First song'
  await seedSave(page, save)
  await page.goto('./#/today')
  const before = await readSave(page)

  await holdGate(page)
  await tap(page.getByRole('button', { name: 'Songs' }))
  await expectRoute(page, '/grownups/songs')
  await checkScreen(page, 'grownup', 'songs')
  await tap(page.getByText('Other ways to add a song'))
  const add = page.locator('.add-song')
  await typeInto(add.getByLabel('Song name'), 'Second song')
  await tap(add.getByRole('button', { name: 'Add song' }))
  await expect(page.locator('.song-row')).toHaveCount(2)
  await tap(page.locator('.song-row[data-song="song-2"]').getByRole('button', { name: 'Work on this song' }))
  await expect(page.locator('.song-row.is-current')).toHaveAttribute('data-song', 'song-2')

  let now = await readSave(page)
  expect(now.songId).toBe('song-2')
  expect(now.profile.songName).toBe('Second song')
  expect(now.sections).toEqual([])
  expect(now.tempo).toEqual({ bpm: null, offset: null })

  // Her side: My songs on Today, and the first song again.
  await page.goto('./#/songs')
  await expectRoute(page, '/songs')
  await expect(page.getByRole('heading', { name: S.title })).toBeVisible()
  await checkScreen(page, 'kid', 'my songs')
  await tap(page.getByRole('button', { name: fill(S.pickLabel, { song: 'First song' }) }))
  await expect(page.locator('.song-row.is-current')).toHaveAttribute('data-song', 'song-1')

  now = await readSave(page)
  expect(now.songId).toBe('song-1')
  expect(now.sections).toEqual(before.sections)
  expect(now.tempo).toEqual(before.tempo)
  expect(now.track).toEqual(before.track)
  expect(now.refs).toEqual(before.refs)
  expect(now.songs.map((s) => s.id)).toEqual(['song-2'])

  await page.reload()
  expect((await readSave(page)).sections).toEqual(before.sections)
})
