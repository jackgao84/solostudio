/**
 * The day before the show (version 1.5) stays light: one full run and the walk-on, then rest.
 * Home says so, and lists a warm-up, one run-through, the walk-on, the listening run and the
 * cool-down. The walk-on block runs Showtime's walk-on on its own page (the walk to her spot with a
 * countdown, then the opening pose held for a spoken "5, 6, 7, 8"), with no music: in the guided
 * session it is said first ("Next: Walk-on") and starts by itself. A grown-up chose a 3-second walk.
 */
import { BLOCK_COPY } from '../src/content/blocks'
import { KID_COPY } from '../src/content/kid'
import { COUNT_IN_WORDS } from '../src/model/countin'
import { checkScreen, expect, expectRoute, readSave, seedSave, setUpSave, tap, today, ytPlayers } from './helpers'
import { nothingSpokenOverMedia, spoken, test, words } from './voice'

const TYPES = ['warmup', 'runthrough', 'walkon', 'listen', 'cooldown']

test('home on the day before: one full run and the walk-on, then rest', async ({ page }) => {
  const save = setUpSave({ showInDays: 1 })
  save.tour.seen = true
  await seedSave(page, save)
  await page.goto('./#/today')
  await expect(page.locator('.dday')).toHaveText('D-1')
  await expect(page.locator('.day-before')).toHaveText(KID_COPY.today.dayBefore)
  await expect(page.locator('.light-day')).toHaveCount(0)
  expect(await page.locator('.block').evaluateAll((els) => els.map((e) => e.getAttribute('data-type')))).toEqual(TYPES)
  await expect(page.locator('.block[data-type="walkon"] .block__title')).toHaveText(BLOCK_COPY.walkon.title)
  await expect(page.locator('.block[data-type="runthrough"]')).toHaveCount(1)
  await expect(page.locator('.showday')).toHaveCount(0)
  await checkScreen(page, 'kid', 'home the day before')
})

test('the walk-on in the guided session: said first, then the walk and the opening pose, no music', async ({ page }) => {
  test.setTimeout(90_000)
  const save = setUpSave({ showInDays: 1 })
  save.tour.seen = true
  save.showtime = { breaths: 1, walkOnSeconds: 3 }
  const t = today()
  save.days[t] = { order: [], done: [`${t}-0-warmup`, `${t}-1-runthrough`] }
  await seedSave(page, save)
  await page.goto('./#/today')
  await tap(page.getByRole('button', { name: KID_COPY.today.startPractice }))
  await expectRoute(page, `/block/${t}-2-walkon`)
  await expect(page.getByRole('heading', { name: BLOCK_COPY.walkon.title })).toBeVisible()
  await expect.poll(() => words(page)).toContain(`Next: ${BLOCK_COPY.walkon.title}`)
  await checkScreen(page, 'kid', 'walk-on block in the session')

  // It starts by itself: the walk with its countdown, then the opening pose and its count.
  await expect(page.locator('.routine-stage[data-step="walk"]')).toBeVisible({ timeout: 10_000 })
  await expect(page.locator('.walk-count')).toHaveText('3')
  await expect(page.locator('.routine-stage[data-step="pose"]')).toBeVisible({ timeout: 6000 })
  await expect(page.locator('.routine-done')).toHaveText(KID_COPY.showtime.walkOnDone, { timeout: 10_000 })
  const said = await words(page)
  expect(said.filter((w) => COUNT_IN_WORDS.includes(w))).toEqual(COUNT_IN_WORDS)
  expect(said).toContain(KID_COPY.showtime.walk)
  expect(said).toContain(KID_COPY.showtime.pose)
  // No music: her track, a video or YouTube never played.
  expect(await page.evaluate(() => Array.from(document.querySelectorAll('audio, video')).some((m) => !(m as HTMLMediaElement).paused))).toBe(false)
  expect((await ytPlayers(page)).some((p) => p.playing)).toBe(false)
  expect(await nothingSpokenOverMedia(page)).toEqual([])
  await checkScreen(page, 'kid', 'walk-on done')

  // Next: the listening run; the walk-on is done for the day.
  await tap(page.getByRole('button', { name: KID_COPY.session.next }))
  await expectRoute(page, `/block/${t}-3-listen`)
  expect((await readSave(page)).days[t].done).toContain(`${t}-2-walkon`)
})

test('the walk-on block on its own: she starts it, then All done', async ({ page }) => {
  test.setTimeout(60_000)
  const save = setUpSave({ showInDays: 1 })
  save.tour.seen = true
  save.showtime = { breaths: 1, walkOnSeconds: 3 }
  await seedSave(page, save)
  await page.goto('./#/today')
  await tap(page.locator('.block[data-type="walkon"]').getByRole('button', { name: `Start ${BLOCK_COPY.walkon.title}` }))
  const t = today()
  await expectRoute(page, `/block/${t}-2-walkon`)
  await expect(page.getByText(BLOCK_COPY.walkon.how)).toBeVisible()
  // Nothing starts until she taps.
  await page.waitForTimeout(3000)
  await expect(page.locator('.routine-stage')).toHaveCount(0)
  await tap(page.getByRole('button', { name: KID_COPY.showtime.practiseWalkOn }))
  await expect(page.locator('.routine-stage[data-step="walk"]')).toBeVisible()
  await expect(page.locator('.routine-done')).toHaveText(KID_COPY.showtime.walkOnDone, { timeout: 15_000 })
  await tap(page.getByRole('button', { name: KID_COPY.block.allDone }))
  await expectRoute(page, '/today')
  await expect(page.locator('.block[data-type="walkon"] .block__done')).toHaveText(KID_COPY.today.doneMark)
})

test('the walk-on as the last thing in the session: "That’s today’s practice done" is said in full', async ({ page }) => {
  test.setTimeout(60_000)
  // Notes every recorded line that is stopped before its end.
  await page.addInitScript(() => {
    const stops: string[] = []
    ;(window as unknown as { __clipStops: string[] }).__clipStops = stops
    const stop = AudioBufferSourceNode.prototype.stop
    AudioBufferSourceNode.prototype.stop = function (this: AudioBufferSourceNode & { solostudioSay?: unknown }, ...args: unknown[]) {
      if (typeof this.solostudioSay === 'string') stops.push(this.solostudioSay)
      return (stop as (...a: unknown[]) => void).apply(this, args)
    }
  })
  const save = setUpSave({ showInDays: 1 })
  save.tour.seen = true
  save.showtime = { breaths: 1, walkOnSeconds: 3 }
  const t = today()
  // Everything else is done already (she did those on their own).
  save.days[t] = { order: [], done: [`${t}-0-warmup`, `${t}-1-runthrough`, `${t}-3-listen`, `${t}-4-cooldown`] }
  await seedSave(page, save)
  await page.goto('./#/today')
  await tap(page.getByRole('button', { name: KID_COPY.today.startPractice }))
  await expectRoute(page, `/block/${t}-2-walkon`)
  await expect(page.locator('.routine-done')).toHaveText(KID_COPY.showtime.walkOnDone, { timeout: 15_000 })
  await tap(page.getByRole('button', { name: KID_COPY.session.next }))
  await expectRoute(page, '/today')
  const done = KID_COPY.cues.sessionDone
  await expect.poll(async () => (await spoken(page)).filter((u) => u.clip).map((u) => u.text)).toContain(done)
  await page.waitForTimeout(3000)
  expect(await page.evaluate(() => (window as unknown as { __clipStops: string[] }).__clipStops)).not.toContain(done)
})
