/**
 * Moves (version 1.9), on an iPad: a page of skills for any song, opened from her home. Each move has
 * its steps beside a video she can slow down and loop; "I did it" ticks it and the tick stays. A
 * grown-up can swap any move's video. The page opens with no song set up at all.
 */
import { KID_COPY } from '../src/content/kid'
import { MOVES, MOVE_GROUPS } from '../src/content/moves'
import { assertYouTubeRules, checkScreen, expect, expectRoute, holdGate, openMore, readSave, seedSave, setUpSave, tap, test } from './helpers'

const M = KID_COPY.moves

function ready() {
  const save = setUpSave()
  save.tour.seen = true
  return save
}

test('from her home to a move: steps, a video she can slow down, and a tick that stays', async ({ page }) => {
  await seedSave(page, ready())
  await page.goto('./#/today')
  await openMore(page)
  await tap(page.getByRole('button', { name: KID_COPY.nav.moves, exact: true }))
  await expectRoute(page, '/moves')
  for (const g of MOVE_GROUPS) await expect(page.getByRole('heading', { name: g.title, exact: true })).toBeVisible()
  await expect(page.locator('.move-card')).toHaveCount(MOVES.length)
  await expect(page.locator('.move-card.is-done')).toHaveCount(0)
  await checkScreen(page, 'kid', 'the moves')

  const move = MOVES.find((m) => m.id === 'dime-stops')!
  await tap(page.locator('.move-card[data-move="dime-stops"]'))
  await expectRoute(page, '/move/dime-stops')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(move.title)
  expect(await page.locator('.move-steps li').allInnerTexts()).toEqual(move.steps)
  await assertYouTubeRules(page, 'a move')
  await tap(page.getByRole('button', { name: KID_COPY.practice.slower }))
  await expect(page.locator('.video-controls .speed')).toContainText('75')
  await checkScreen(page, 'kid', 'one move')

  await tap(page.getByRole('button', { name: M.didIt }))
  await expectRoute(page, '/moves')
  await expect(page.locator('.move-card[data-move="dime-stops"]')).toHaveClass(/is-done/)
  expect((await readSave(page)).lessons.moves!.done).toEqual(['dime-stops'])
  await page.reload()
  await expect(page.locator('.move-card.is-done')).toHaveCount(1)
})

test('a move she has ticked opens again, and the tick can come off', async ({ page }) => {
  const save = ready()
  save.lessons.moves = { done: ['hips'], videos: {} }
  await seedSave(page, save)
  await page.goto('./#/move/hips')
  await tap(page.getByRole('button', { name: M.untick }))
  await expect(page.getByRole('button', { name: M.didIt })).toBeVisible()
  expect((await readSave(page)).lessons.moves!.done).toEqual([])
})

test('a grown-up swaps a move’s video, and she gets it', async ({ page }) => {
  await seedSave(page, ready())
  await page.goto('./#/today')
  await holdGate(page)
  await page.evaluate(() => (location.hash = '#/grownups/lessons'))
  await tap(page.getByText('Moves: change a video'))
  const row = page.locator('.lesson-admin[data-move="robot"]')
  await row.getByLabel('The robot: video').fill('https://youtu.be/AAAAAAAAAAA')
  await row.getByLabel('The robot: start at').fill('0:20')
  await tap(row.getByRole('button', { name: 'Save video' }))
  await expect(row.getByText('Saved.')).toBeVisible()
  await checkScreen(page, 'grownup', 'the moves’ videos')
  expect((await readSave(page)).lessons.moves!.videos).toEqual({ robot: { youtubeId: 'AAAAAAAAAAA', start: 20 } })
  await page.evaluate(() => (location.hash = '#/move/robot'))
  await expect(page.locator('iframe')).toHaveAttribute('src', /\/embed\/AAAAAAAAAAA\?/)

  await page.evaluate(() => (location.hash = '#/today'))
  await holdGate(page)
  await page.evaluate(() => (location.hash = '#/grownups/lessons'))
  await tap(page.getByText('Moves: change a video'))
  await tap(row.getByRole('button', { name: 'Use the default' }))
  expect((await readSave(page)).lessons.moves!.videos).toEqual({})
})
