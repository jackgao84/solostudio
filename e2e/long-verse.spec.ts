/**
 * Version 1.19: a verse longer than its panel. The line she is on is always in sight, all of it, whichever way
 * the iPad is held. (Up to 1.18 the panel scrolled too far: the first half of a long verse lit up out of sight.)
 */
import { expect, seedSave, setUpSave, tap, test } from './helpers'
import { lyricLine } from '../tests/fixtures/placeholders'

test('the line she is on stays in sight all through a long verse', async ({ page }) => {
  const save = setUpSave()
  const verse = save.sections[0]
  const at = verse.track.start!
  verse.lines = Array.from({ length: 16 }, (_, i) => ({ id: `long-${i}`, lyric: lyricLine(i + 1, 'Verse 1'), lang: 'en', meaning: '', breaths: [], time: at + 0.4 + i }))
  verse.track.end = at + 17
  save.sections[1].track.start = at + 17
  save.sections[1].track.end = at + 24
  save.sections[2].track.start = at + 24
  save.sections[2].track.end = at + 30
  await seedSave(page, save)
  await page.goto('./#/practice/sec-1/together-full-100')
  await tap(page.getByRole('button', { name: 'Play', exact: true }))
  const hidden: string[] = []
  for (const n of [2, 5, 8, 11, 14]) {
    await expect(page.locator('.lyric-line').nth(n - 1)).toHaveClass(/is-active/, { timeout: 15_000 })
    // It glides there.
    await page.waitForTimeout(500)
    const out = await page.evaluate(() => {
      const line = document.querySelector('.lyric-line.is-active')!
      const a = line.getBoundingClientRect()
      const box = line.parentElement!.getBoundingClientRect()
      return a.top < box.top - 1 || a.bottom > box.bottom + 1 ? `line ${Number(line.getAttribute('data-index')) + 1}` : ''
    })
    if (out) hidden.push(out)
  }
  expect(hidden, 'lit out of sight').toEqual([])
})
