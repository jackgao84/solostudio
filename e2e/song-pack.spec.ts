/**
 * Song packs (version 1.7), on an iPad: a grown-up pastes a pack on Songs, sees which lines need
 * fixing, then imports it as a new song with its videos in place; the current song is untouched.
 */
import { checkScreen, expect, expectRoute, holdGate, readSave, seedSave, setUpSave, tap, test, typeInto } from './helpers'

const A = 'AAAAAAAAAAA'
const B = 'BBBBBBBBBBB'

test('import a song pack as a new song, after fixing a line', async ({ page }) => {
  const save = setUpSave()
  save.profile.songName = 'First song'
  await seedSave(page, save)
  await page.goto('./#/today')
  const before = await readSave(page)

  await holdGate(page)
  await tap(page.getByRole('button', { name: 'Songs' }))
  await expectRoute(page, '/grownups/songs')
  await tap(page.getByText('Other ways to add a song'))
  const card = page.locator('.import-pack')
  await card.scrollIntoViewIfNeeded()
  await checkScreen(page, 'grownup', 'songs with import')

  // A line with no link: nothing is added, and the line is named.
  await typeInto(card.getByLabel('Song pack'), `Solo Studio song pack\nSong: Second song\nMirrored follow-along\nKaraoke: https://youtu.be/${B}`)
  await tap(card.getByRole('button', { name: 'Import song' }))
  await expect(card.locator('.import-error')).toContainText('Line 3')
  await expect(page.locator('.song-row')).toHaveCount(1)

  await typeInto(card.getByLabel('Song pack'), `Solo Studio song pack\nSong: Second song\nMirrored follow-along: https://www.youtube.com/watch?v=${A}\nKaraoke: https://youtu.be/${B}`)
  await tap(card.getByRole('button', { name: 'Import song' }))
  await expect(card.locator('.form-status')).toContainText('Added Second song with 2 videos')
  await expect(page.locator('.song-row')).toHaveCount(2)
  await expect(page.locator('.song-row.is-current')).toHaveAttribute('data-song', 'song-1')

  const now = await readSave(page)
  expect(now.refs).toEqual(before.refs)
  const second = now.songs.find((s) => s.id === 'song-2')!
  expect(second.name).toBe('Second song')
  expect(second.refs.map((r) => [r.role, r.youtubeId, r.alreadyMirrored])).toEqual([
    ['mirrored', A, true],
    ['karaoke', B, false],
  ])

  // Working on it shows its videos in Grown-ups → Videos.
  await tap(page.locator('.song-row[data-song="song-2"]').getByRole('button', { name: 'Work on this song' }))
  await expect(page.locator('.song-row.is-current')).toHaveAttribute('data-song', 'song-2')
  await page.goto('./#/grownups/refs')
  await expect(page.locator('.ref-row')).toHaveCount(2)
  await expect(page.locator('.ref-row[data-ref-id="ref-mirrored"] input[name="youtubeId"]')).toHaveValue(A)
})

test('import and set it up now opens Set up on the new song', async ({ page }) => {
  await seedSave(page, setUpSave())
  await page.goto('./#/today')
  await holdGate(page)
  await tap(page.getByRole('button', { name: 'Songs' }))
  await tap(page.getByText('Other ways to add a song'))
  const card = page.locator('.import-pack')
  await typeInto(card.getByLabel('Song pack'), `Karaoke (no voice): ${B}`)
  await typeInto(card.getByLabel('Song name (optional)'), 'Typed name')
  await tap(card.getByRole('button', { name: 'Import and set it up now' }))
  await expectRoute(page, '/grownups/setup')
  const now = await readSave(page)
  expect(now.songId).toBe('song-2')
  expect(now.profile.songName).toBe('Typed name')
  expect(now.refs.map((r) => r.youtubeId)).toEqual([B])
})
