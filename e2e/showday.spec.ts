/**
 * Show day (version 1.5), on her own track.
 *
 * On the show date home is a calm Show day page in place of the plan: no new learning, no ladder
 * steps, no lesson path. Five steps in order: a body and voice warm-up, one marking run of the whole
 * routine with her track, the Showtime walk-on and bow without the song, the breathing circle, and
 * "I'm excited". "Let's get ready" goes through them one after another; each says what is next (in
 * the coach's voice), and nothing is ever said over her track.
 *
 * A grown-up can open the page early from the grown-ups' area to try it: home still shows the plan,
 * and nothing is marked in her days. A grown-up chose 1 breath and a 3-second walk here, to keep
 * the check short.
 */
import type { Page } from '@playwright/test'
import { AUDIENCE_SOUNDS } from '../src/audio/audience'
import { BLOCK_COPY } from '../src/content/blocks'
import { KID_COPY } from '../src/content/kid'
import { ROUTINES } from '../src/content/routines'
import { COUNT_IN_WORDS } from '../src/model/countin'
import { checkScreen, expect, expectRoute, holdGate, loadTrack, readSave, seedSave, setUpSave, tap, today, trackAudio } from './helpers'
import { nothingSpokenOverMedia, sounds, spoken, test, words } from './voice'

const D = KID_COPY.showDay
const TRACK_SECONDS = 6
const TITLES = [BLOCK_COPY.warmup.title, D.markTitle, D.walkonTitle, D.breatheTitle, D.excitedTitle]
const STEPS = ['warmup', 'mark', 'walkon', 'breathe', 'excited']

/** The routine steps shown until the step is done. */
async function stepsUntilDone(page: Page, ms = 60_000): Promise<string[]> {
  const seen: string[] = []
  const t0 = Date.now()
  while (Date.now() - t0 < ms) {
    const s = await page.evaluate(() => {
      if (document.querySelector('.showtime-stage')) return 'track'
      return document.querySelector('.routine-stage')?.getAttribute('data-step') ?? null
    })
    if (s && seen[seen.length - 1] !== s) seen.push(s)
    if (await page.locator('.routine-done').isVisible()) break
    await page.waitForTimeout(100)
  }
  return seen
}

async function audience(page: Page) {
  return (await sounds(page)).filter((p) => (AUDIENCE_SOUNDS as readonly string[]).includes(p.name))
}

async function expectNoPlan(page: Page): Promise<void> {
  for (const sel of ['.block', '.blocks .block', '.lesson-path', '.path-item', '.checks', '.tour-card', '.today-skill', '.today-lessons', '.light-day', '.show-over'])
    await expect(page.locator(sel), sel).toHaveCount(0)
  for (const name of [KID_COPY.today.startPractice, KID_COPY.room.open, KID_COPY.nav.sections, KID_COPY.nav.lessons, KID_COPY.nav.showtime, KID_COPY.nav.clips])
    await expect(page.getByRole('button', { name, exact: true }), name).toHaveCount(0)
}

test('on the show date, home is a calm Show day page: no plan, no lessons, no ladder steps', async ({ page }) => {
  const save = setUpSave({ showInDays: 0 })
  save.progress['sec-1'] = {
    rap: { done: ['rap-listen', 'rap-say', 'rap-fade', 'rap-memory-75', 'rap-memory-100'], fade: 0, finishedAt: '2030-01-01T00:00:00.000Z', review: { step: 0, due: today(), shaky: false } },
    dance: { done: [], fade: 0, finishedAt: null, review: null },
    together: { done: [], fade: 0, finishedAt: null, review: null },
    shaky: false,
    shakyDue: null,
  }
  await seedSave(page, save)
  await page.goto('./#/today')
  const day = page.locator('.showday')
  await expect(day).toBeVisible()
  await expect(page.locator('.dday')).toHaveText(KID_COPY.today.ddayToday)
  await expect(page.locator('.countdown')).toHaveText('Today is Showcase!')
  await expect(day.locator('.showday-step')).toHaveCount(5)
  expect(await day.locator('.showday-step').evaluateAll((els) => els.map((e) => e.getAttribute('data-step')))).toEqual(STEPS)
  expect(await day.locator('.showday-step .block__title').allInnerTexts()).toEqual(TITLES)
  await expect(day.locator('.block__done')).toHaveCount(0)
  await expect(page.getByRole('button', { name: D.start })).toBeVisible()
  await expect(page.getByText(D.intro)).toBeVisible()
  await expect(page.locator('.showday-try')).toHaveCount(0)
  await expectNoPlan(page)
  // Sounds and the grown-ups' button are still there.
  await expect(page.getByRole('button', { name: KID_COPY.nav.sounds })).toBeVisible()
  await expect(page.locator('.gate-hold')).toBeVisible()
  await checkScreen(page, 'kid', 'show day home')
})

test('all five steps in order with her track, each said first, nothing said over the music', async ({ page }) => {
  test.setTimeout(240_000)
  const save = setUpSave({ showInDays: 0 })
  save.showtime = { breaths: 1, walkOnSeconds: 3 }
  save.sound.audience = true
  await seedSave(page, save)
  await page.goto('./#/today')
  await holdGate(page)
  await loadTrack(page, TRACK_SECONDS)
  await tap(page.getByRole('button', { name: 'Back to practice' }))
  await expectRoute(page, '/today')
  await expect(page.locator('.showday')).toBeVisible()

  // 1. The warm-up: body and voice, the usual steps.
  await tap(page.getByRole('button', { name: D.start }))
  await expectRoute(page, '/showday/warmup')
  await expect(page.locator('.routine .routine-step')).toHaveCount(ROUTINES.warmup.steps.length)
  await expect.poll(() => words(page)).toContain(`Next: ${BLOCK_COPY.warmup.title}`)
  await checkScreen(page, 'kid', 'show day warm-up')
  await tap(page.getByRole('button', { name: KID_COPY.block.allDone }))
  await expect(page.locator('.routine-done')).toHaveText(D.warmupDone)
  await checkScreen(page, 'kid', 'show day warm-up done')

  // Back home in between: the warm-up is marked, and "Let's get ready" carries on from the next step.
  await tap(page.getByRole('button', { name: KID_COPY.nav.today }))
  await expectRoute(page, '/today')
  await expect(page.locator('.showday-step[data-step="warmup"] .block__done')).toHaveText(KID_COPY.today.doneMark)
  await expect(page.locator('.showday-step .block__done')).toHaveCount(1)
  await tap(page.getByRole('button', { name: D.start }))

  // 2. The marking run: half energy, the count-in, then her whole track from the top with the words.
  await expectRoute(page, '/showday/mark')
  await expect.poll(() => words(page), { timeout: 10_000 }).toContain(`Next: ${D.markTitle}`)
  await expect.poll(() => words(page), { timeout: 15_000 }).toContain(D.markHow)
  await expect(page.locator('.showtime-stage')).toBeVisible({ timeout: 20_000 })
  await expect.poll(async () => (await trackAudio(page))?.paused, { timeout: 10_000 }).toBe(false)
  expect((await trackAudio(page))!.time).toBeLessThan(2)
  await expect(page.locator('.mark-note')).toHaveText(KID_COPY.practice.energyHalf)
  await expect(page.locator('.progress')).toBeVisible()
  await expect(page.getByRole('button', { name: KID_COPY.showtime.stopHold })).toBeVisible()
  await checkScreen(page, 'kid', 'show day marking run')
  await expect(page.locator('.routine-done')).toHaveText(D.markDone, { timeout: 20_000 })
  const said = await words(page)
  const at = (t: string) => said.indexOf(t)
  expect(said.slice(at(D.markHow) + 1, at(D.markHow) + 5)).toEqual(COUNT_IN_WORDS)
  expect((await trackAudio(page))?.paused ?? true).toBe(true)

  // 3. The walk-on and bow, no song: Next goes straight on.
  await tap(page.getByRole('button', { name: KID_COPY.session.next }))
  await expectRoute(page, '/showday/walkon')
  await expect.poll(() => words(page), { timeout: 10_000 }).toContain(`Next: ${D.walkonTitle}`)
  const walk = await stepsUntilDone(page)
  expect(walk).toEqual(['walk', 'pose', 'endPose', 'bow', 'applause', 'walkOff'])
  await expect(page.locator('.routine-done')).toHaveText(D.walkonDone)
  expect((await trackAudio(page))?.paused ?? true).toBe(true)

  // 4. The breathing circle: in for 4 seconds, then out.
  await tap(page.getByRole('button', { name: KID_COPY.session.next }))
  await expectRoute(page, '/showday/breathe')
  await expect.poll(() => words(page), { timeout: 10_000 }).toContain(`Next: ${D.breatheTitle}`)
  await expect(page.locator('.breath-circle')).toHaveAttribute('data-phase', 'in', { timeout: 10_000 })
  await checkScreen(page, 'kid', 'show day breathing')
  await expect(page.locator('.breath-circle')).toHaveAttribute('data-phase', 'out', { timeout: 6000 })
  await expect(page.locator('.routine-done')).toHaveText(D.breatheDone, { timeout: 15_000 })

  // 5. "I'm excited", with the crowd if the audience is on.
  await tap(page.getByRole('button', { name: KID_COPY.session.next }))
  await expectRoute(page, '/showday/excited')
  await expect(page.locator('.routine-stage[data-step="excited"]')).toBeVisible({ timeout: 10_000 })
  await expect(page.locator('.routine-done')).toHaveText(D.excitedDone, { timeout: 15_000 })

  // All five: she's ready.
  await expect(page.locator('.showday-ready')).toHaveText(D.ready)
  await expect.poll(() => words(page)).toContain(D.ready)
  await checkScreen(page, 'kid', 'show day ready')

  // What she heard, in order, and never over her track.
  const all = await words(page)
  const order = [`Next: ${BLOCK_COPY.warmup.title}`, `Next: ${D.markTitle}`, D.markHow, `Next: ${D.walkonTitle}`, KID_COPY.showtime.walk, KID_COPY.showtime.bow, `Next: ${D.breatheTitle}`, KID_COPY.showtime.breatheIn, KID_COPY.showtime.excited, D.ready]
  const idx = order.map((t) => all.indexOf(t))
  expect(idx.every((i) => i >= 0), JSON.stringify(all)).toBe(true)
  expect([...idx].sort((a, b) => a - b)).toEqual(idx)
  expect(await nothingSpokenOverMedia(page)).toEqual([])
  // The applause at the bow, the crowd for "I'm excited", and nothing else.
  expect((await audience(page)).map((s) => s.name)).toEqual(['applause', 'crowd'])

  // Home shows every step done; her day keeps the marks.
  await tap(page.getByRole('button', { name: KID_COPY.nav.today }))
  await expectRoute(page, '/today')
  await expect(page.locator('.showday-step .block__done')).toHaveCount(5)
  await expect(page.locator('.showday .showday-ready')).toHaveText(D.ready)
  await checkScreen(page, 'kid', 'show day home, all done')
  const done = (await readSave(page)).days[today()]?.done ?? []
  expect(done.filter((id) => id.startsWith('showday:')).sort()).toEqual(STEPS.map((s) => `showday:${s}`).sort())
})

test('a grown-up can open it early to try it; home keeps the plan and nothing is marked', async ({ page }) => {
  test.setTimeout(90_000)
  const save = setUpSave({ showInDays: 10 })
  save.tour.seen = true
  save.showtime = { breaths: 1, walkOnSeconds: 3 }
  await seedSave(page, save)
  await page.goto('./#/today')
  await expect(page.locator('.block').first()).toBeVisible()
  await expect(page.locator('.showday')).toHaveCount(0)
  await holdGate(page)
  await tap(page.getByRole('button', { name: 'Try the Show day page' }))
  await expectRoute(page, '/showday')
  await expect(page.locator('.showday-try')).toHaveText(D.tryEarly)
  await expect(page.locator('.showday-step')).toHaveCount(5)
  await expectNoPlan(page)
  await checkScreen(page, 'kid', 'show day tried early')

  // Try the breathing circle on its own.
  await tap(page.locator('.showday-step[data-step="breathe"]').getByRole('button'))
  await expectRoute(page, '/showday/breathe')
  await tap(page.getByRole('button', { name: KID_COPY.today.start, exact: true }))
  await expect(page.locator('.breath-circle')).toHaveAttribute('data-phase', 'in', { timeout: 10_000 })
  await expect(page.locator('.routine-done')).toHaveText(D.breatheDone, { timeout: 20_000 })
  await checkScreen(page, 'kid', 'show day step tried early')

  // Back to the Show day page, then home: still the plan, and her days are untouched.
  await tap(page.getByRole('button', { name: D.title }))
  await expectRoute(page, '/showday')
  await expect(page.locator('.showday-step[data-step="breathe"] .block__done')).toHaveCount(0)
  await page.goto('./#/today')
  await expect(page.locator('.block').first()).toBeVisible()
  await expect(page.locator('.showday')).toHaveCount(0)
  const days = (await readSave(page)).days
  expect(Object.values(days).flatMap((d) => d.done).filter((id) => id.startsWith('showday:'))).toEqual([])
})

test('tapping Start while "Next: …" is said starts the step once, not twice', async ({ page }) => {
  test.setTimeout(60_000)
  const save = setUpSave({ showInDays: 0 })
  save.showtime = { breaths: 1, walkOnSeconds: 3 }
  save.days[today()] = { order: [], done: ['showday:warmup', 'showday:mark'] }
  await seedSave(page, save)
  await page.goto('./#/today')
  await tap(page.getByRole('button', { name: D.start }))
  await expectRoute(page, '/showday/walkon')
  // She doesn't wait for it to start by itself.
  await tap(page.getByRole('button', { name: KID_COPY.today.start, exact: true }))
  const counts: string[] = []
  const t0 = Date.now()
  while (Date.now() - t0 < 6000) {
    const c = await page.evaluate(() => document.querySelector('.walk-count')?.textContent ?? '')
    if (c && counts[counts.length - 1] !== c) counts.push(c)
    await page.waitForTimeout(100)
  }
  expect(counts).toEqual(['3', '2', '1'])
  expect((await words(page)).filter((w) => w === KID_COPY.showtime.walk)).toHaveLength(1)
})

test('"Next: Marking run" is said in full, not cut off as the step gets ready', async ({ page }) => {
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
  // No track and no video standing in: the step is ready at once, the quickest it can be.
  const save = setUpSave({ showInDays: 0, standIn: '' })
  save.days[today()] = { order: [], done: ['showday:warmup'] }
  await seedSave(page, save)
  await page.goto('./#/today')
  await tap(page.getByRole('button', { name: D.start }))
  await expectRoute(page, '/showday/mark')
  const cue = `Next: ${D.markTitle}`
  await expect.poll(async () => (await spoken(page)).filter((u) => u.clip).map((u) => u.text)).toContain(cue)
  await page.waitForTimeout(3000)
  expect(await page.evaluate(() => (window as unknown as { __clipStops: string[] }).__clipStops)).not.toContain(cue)
  await expect(page.getByText(KID_COPY.practice.needsTrack)).toBeVisible()
})

test('trying a step early is not her practice: no practice time is logged, unlike on the day', async ({ page }) => {
  test.setTimeout(90_000)
  const t = today()
  // Practise for a while on a step page, tapping now and then (the log counts every 5 seconds).
  const stay = async () => {
    for (let i = 0; i < 4; i++) {
      await page.waitForTimeout(3500)
      await page.locator('h1').dispatchEvent('pointerdown')
    }
  }
  const early = setUpSave({ showInDays: 10 })
  early.tour.seen = true
  await seedSave(page, early)
  await page.goto('./#/today')
  await holdGate(page)
  await tap(page.getByRole('button', { name: 'Try the Show day page' }))
  await tap(page.locator('.showday-step[data-step="warmup"]').getByRole('button'))
  await expectRoute(page, '/showday/warmup')
  await stay()
  expect((await readSave(page)).activity[t]?.seconds ?? 0).toBe(0)

  // On the show date the same page is her practice.
  const real = setUpSave({ showInDays: 0 })
  real.tour.seen = true
  await seedSave(page, real)
  await page.goto('./#/today')
  await tap(page.locator('.showday-step[data-step="warmup"]').getByRole('button'))
  await expectRoute(page, '/showday/warmup')
  await stay()
  expect((await readSave(page)).activity[t]?.seconds ?? 0).toBeGreaterThan(0)
})
