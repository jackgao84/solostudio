/**
 * Record my voice from her practice (version 1.18; the steps and loops that were checked here went in 1.20, see
 * one-button.spec.ts): it is on each step where she raps or sings, and she gets back to the step she was on.
 * No real microphone is ever used: see singer.ts.
 */
import type { Page } from '@playwright/test'
import { checkScreen, expectRoute, seedSave, setUpSave, tap } from './helpers'
import { expect, test } from './singer'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

/** The button she needs is on screen as the page opens, whichever way the iPad is held. */
async function inReach(page: Page, name: string): Promise<void> {
  const b = (await button(page, name).last().boundingBox())!
  expect(b.y, `${name} is on screen`).toBeGreaterThanOrEqual(0)
  expect(b.y + b.height, `${name} is on screen without scrolling`).toBeLessThanOrEqual(page.viewportSize()!.height)
}

test('Record my voice is on the practice steps, and she gets back to the step she was on', async ({ page }) => {
  test.setTimeout(120_000)
  await seedSave(page, setUpSave())
  for (const rung of ['rap-listen', 'rap-memory-100', 'together-mark-75']) {
    await page.goto(`./#/practice/sec-1/${rung}`)
    await expect(button(page, 'Record my voice')).toBeVisible()
    await inReach(page, 'Record my voice')
  }
  await page.goto('./#/practice/sec-1/rap-listen')
  await checkScreen(page, 'kid', 'a practice step with Record my voice')
  await tap(button(page, 'Record my voice'))
  await expectRoute(page, '/sing/sec-1/record')
  await tap(button(page, 'Hear the singer'))
  await tap(button(page, 'Back to my practice'))
  await expectRoute(page, '/practice/sec-1/rap-listen')
  // Dancing has no voice to record.
  await page.goto('./#/practice/sec-1/dance-watch')
  await expect(button(page, 'I did it')).toBeVisible()
  await expect(button(page, 'Record my voice')).toHaveCount(0)
  // From home there is no practice to go back to.
  await page.goto('./#/sing')
  await page.goto('./#/sing/song')
  await expect(button(page, 'Record my voice')).toBeVisible()
  await expect(button(page, 'Back to my practice')).toHaveCount(0)
})

test('in today’s practice: record, hear it, and carry on where she was', async ({ page }) => {
  test.setTimeout(120_000)
  await seedSave(page, setUpSave())
  await page.goto('./#/today')
  await tap(page.getByRole('button', { name: 'Start today’s practice' }))
  // Whichever step of today is the first with her voice.
  const rec = button(page, 'Record my voice')
  await expect(async () => {
    if (await rec.isVisible()) return
    await tap(button(page, 'Next'))
    await page.waitForTimeout(300)
    expect(await rec.isVisible()).toBe(true)
  }).toPass({ timeout: 60_000 })
  const was = await page.evaluate(() => location.hash)
  expect(was).toContain('session=1')
  await tap(rec)
  await expectRoute(page, /^\/sing\/sec-\d\/record$/)
  await tap(rec)
  await expect(page.locator('.rec-dot')).toBeVisible({ timeout: 15_000 })
  await page.waitForTimeout(3000)
  await tap(button(page, 'Stop when you like'))
  await expect(page.locator('.sing-now')).toHaveText('Here you are. Listen…', { timeout: 30_000 })
  await tap(button(page, 'Back to my practice'))
  expect(await page.evaluate(() => location.hash)).toBe(was)
  // Still today's practice: Next goes on.
  await expect(button(page, 'Next')).toBeVisible()
})

test('a karaoke step in the practice room has Record my voice too', async ({ page }) => {
  const d = setUpSave()
  for (const s of d.sections) delete s.refs['ref-karaoke']
  await seedSave(page, d)
  await page.goto('./#/practice/sec-1/rap-fade')
  await expectRoute(page, '/room')
  await tap(button(page, 'Record my voice'))
  await expectRoute(page, '/sing/sec-1/record')
  await tap(button(page, 'Back to my practice'))
  await expectRoute(page, '/room')
  await expect(page.locator('.room-step')).toBeVisible()
  // The practice room by itself is for any video: there is no part to record.
  await page.goto('./#/room')
  await expect(page.getByRole('heading', { name: 'Practice room' })).toBeVisible()
  await expect(button(page, 'Record my voice')).toHaveCount(0)
})

test('once she has gone somewhere else, the way back to an old practice step is gone too', async ({ page }) => {
  await seedSave(page, setUpSave())
  await page.goto('./#/practice/sec-1/rap-listen')
  await tap(button(page, 'Record my voice'))
  await expect(button(page, 'Back to my practice')).toBeVisible()
  await tap(button(page, 'Today'))
  await expectRoute(page, '/today')
  // As from My clips: straight to a singing page, without going through the list of parts.
  await page.evaluate(() => (location.hash = '#/sing/sec-1/record'))
  await expectRoute(page, '/sing/sec-1/record')
  await expect(button(page, 'Record my voice')).toBeVisible()
  await expect(button(page, 'Back to my practice')).toHaveCount(0)
})
