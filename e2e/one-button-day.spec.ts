/**
 * One button for the day (version 1.13), on an iPad. She opens the app and taps one thing:
 *  - home is her songs (1.17), the big button, the countdown, today's steps and More; everything else waits behind More;
 *  - the button says what comes first and about how long; part way through the day it is "Carry on",
 *    says what comes next, and opens exactly where she left;
 *  - once today is done it says so where the button was, and the rest is there without asking;
 *  - a check that today's practice already covers isn't listed a second time.
 */
import type { Page } from '@playwright/test'
import { KID_COPY } from '../src/content/kid'
import { LADDER_COPY } from '../src/content/ladders'
import { addDays } from '../src/model/dates'
import { LADDERS } from '../src/model/ladders'
import { planDay, planInputFrom, type PlanDay } from '../src/model/plan'
import { sessionItems } from '../src/model/session'
import { emptyProgress, type LadderId, type SaveData } from '../src/storage/schema'
import { checkScreen, expect, expectRoute, readSave, seedSave, setUpSave, tap, test, today } from './helpers'

const T = KID_COPY.today
const ELSEWHERE = [KID_COPY.room.open, KID_COPY.nav.showtime, KID_COPY.nav.sections, KID_COPY.nav.lessons, KID_COPY.nav.moves, KID_COPY.nav.clips, KID_COPY.nav.sounds, T.changeOrder, KID_COPY.home.pathAll]

const planFor = (save: SaveData): PlanDay => planDay(planInputFrom(save)!, today())!
const start = (page: Page) => page.locator('.today__start').getByRole('button')
const visibleButtons = (page: Page) => page.locator('[data-screen="today"] button:visible')

function ordinaryDay(showInDays = 30): SaveData {
  const save = setUpSave({ showInDays })
  save.tour.seen = true
  return save
}

async function home(page: Page, save: SaveData): Promise<void> {
  await seedSave(page, save)
  await page.goto('./#/today')
  await expect(page.locator('.block').first()).toBeVisible()
}

test('home is her songs, today’s big button with Sing and record beside it, today’s steps and More', async ({ page }) => {
  const save = ordinaryDay()
  const day = planFor(save)
  await home(page, save)
  await expect(start(page)).toHaveCount(1)
  await expect(start(page)).toHaveAccessibleName(T.startPractice)
  await expect(start(page)).toContainText('First: Warm-up')
  await expect(start(page)).toContainText(`about ${day.minutes} minutes`)
  // Start, the steps, More and the grown-ups' hold; since 1.17 the parts of her song and Add a song; since 1.20 Sing and record. Nothing else.
  await expect(visibleButtons(page)).toHaveCount(day.blocks.length + 3 + save.sections.length + 2)
  for (const name of ELSEWHERE) await expect(page.getByRole('button', { name, exact: true }), name).toBeHidden()
  // The two are as wide as the page, today's practice is the bigger one, and everything is on screen without scrolling.
  const box = (await start(page).boundingBox())!
  const sing = (await page.getByRole('button', { name: KID_COPY.sing.singAndRecord, exact: true }).boundingBox())!
  const view = page.viewportSize()!
  expect(sing.x + sing.width - box.x).toBeGreaterThan(view.width * 0.85)
  expect(box.width).toBeGreaterThan(sing.width * 1.2)
  for (const b of await visibleButtons(page).all()) {
    const at = (await b.boundingBox())!
    expect(at.y + at.height).toBeLessThanOrEqual(view.height)
  }
  await checkScreen(page, 'kid', 'one button for the day')
})

test('More opens everything else, and is folded again after she practises', async ({ page }) => {
  await home(page, ordinaryDay())
  const more = page.getByRole('button', { name: T.more, exact: true })
  await expect(more).toHaveAttribute('aria-expanded', 'false')
  await tap(more)
  for (const name of ELSEWHERE) await expect(page.getByRole('button', { name, exact: true }), name).toBeVisible()
  await expect(page.locator('.lesson-path')).toBeVisible()
  await expect(page.locator('.home-more')).toBeInViewport()
  await checkScreen(page, 'kid', 'home with More open')

  // Open while she looks around; one tap folds it.
  await tap(page.getByRole('button', { name: KID_COPY.nav.moves, exact: true }))
  await expectRoute(page, '/moves')
  await tap(page.getByRole('button', { name: 'Today', exact: true }))
  await expect(page.locator('.lesson-path')).toBeVisible()
  await tap(page.getByRole('button', { name: T.less, exact: true }))
  await expect(page.locator('.lesson-path')).toBeHidden()

  await tap(page.getByRole('button', { name: T.more, exact: true }))
  await tap(start(page))
  await expectRoute(page, /^\/block\//)
  await tap(page.getByRole('button', { name: 'Today', exact: true }))
  await expectRoute(page, '/today')
  await expect(page.locator('.lesson-path')).toBeHidden()
})

test('part way through the day: Carry on, what comes next, and how long is left', async ({ page }) => {
  const save = ordinaryDay()
  const day = planFor(save)
  const done = day.blocks.slice(0, 3)
  save.days[today()] = { order: [], done: done.map((b) => b.id) }
  const next = sessionItems(save, day, today())[0]
  await home(page, save)
  await expect(start(page)).toHaveAccessibleName(T.carryOn)
  await expect(start(page)).toContainText('Next: Dance, Verse 1')
  await expect(start(page)).toContainText(`about ${day.blocks.slice(3).reduce((n, b) => n + b.minutes, 0)} minutes left`)
  await expect(page.locator('.block.is-next')).toHaveCount(1)
  await expect(page.locator('.block.is-next')).toHaveAttribute('data-block-id', next.blockId)
  await checkScreen(page, 'kid', 'part way through the day')
  await tap(start(page))
  if (next.kind !== 'practice') throw new Error('the fourth step of an ordinary day is practice')
  await expectRoute(page, `/practice/${next.sectionId}/${next.stepId}`)
})

test('leaving in the middle of a step: Carry on opens the section she was on', async ({ page }) => {
  // A day with a step of two sections, that step first in line.
  const found = Array.from({ length: 26 }, (_, i) => i + 4).flatMap((n) => {
    const save = ordinaryDay(n)
    const day = planFor(save)
    const items = sessionItems(save, day, today())
    const i = items.findIndex((x, k) => x.kind === 'practice' && items[k + 1]?.kind === 'practice' && items[k + 1].blockId === x.blockId)
    if (i < 0) return []
    const at = day.blocks.findIndex((b) => b.id === items[i].blockId)
    save.days[today()] = { order: [], done: day.blocks.slice(0, at).map((b) => b.id) }
    return [{ save, second: items[i + 1] }]
  })[0]
  expect(found, 'a day with two sections in one step').toBeTruthy()
  const { save, second } = found
  if (second.kind !== 'practice') return
  await home(page, save)
  await tap(start(page))
  await tap(page.getByRole('button', { name: 'Next', exact: true }))
  await expectRoute(page, `/practice/${second.sectionId}/${second.stepId}`)
  await tap(page.getByRole('button', { name: 'Today', exact: true }))
  await expectRoute(page, '/today')
  await expect(start(page)).toHaveAccessibleName(T.carryOn)
  await tap(start(page))
  await expectRoute(page, `/practice/${second.sectionId}/${second.stepId}`)
})

test('today is done: it says so where the button was, and the rest is open', async ({ page }) => {
  const save = ordinaryDay()
  const day = planFor(save)
  save.days[today()] = { order: [], done: day.blocks.map((b) => b.id) }
  await home(page, save)
  await expect(page.locator('.today__start')).toContainText(T.allDone)
  await expect(page.locator('.today__start')).toContainText(T.allDoneRest)
  await expect(start(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: T.changeOrder })).toHaveCount(0)
  await expect(page.getByRole('button', { name: T.more, exact: true })).toHaveCount(0)
  for (const name of [KID_COPY.room.open, KID_COPY.nav.showtime, KID_COPY.nav.moves]) await expect(page.getByRole('button', { name, exact: true }), name).toBeVisible()
  await checkScreen(page, 'kid', 'today is done')
})

test('a check today’s practice covers isn’t asked for twice; one it doesn’t cover still shows', async ({ page }) => {
  const save = ordinaryDay()
  // In the first phase today has a rap step and no step with everything together.
  expect(planFor(save).blocks.map((b) => b.type)).toContain('rap')
  expect(planFor(save).blocks.map((b) => b.type)).not.toContain('together')
  const due = { step: 1, due: today(), shaky: false }
  const finished = (ladder: LadderId) => ({ done: LADDERS[ladder].map((s) => s.id), fade: 0, finishedAt: addDays(today(), -3), review: due })
  save.progress['sec-1'] = { ...emptyProgress(), rap: finished('rap') }
  await home(page, save)
  expect(sessionItems(save, planFor(save), today())).toContainEqual(expect.objectContaining({ sectionId: 'sec-1', check: true }))
  await expect(page.locator('.checks')).toHaveCount(0)
  expect((await readSave(page)).progress['sec-1'].rap.review).toEqual(due)

  save.progress['sec-1'] = { ...emptyProgress(), rap: finished('rap'), together: finished('together') }
  await home(page, save)
  await expect(page.locator('.checks').getByRole('button')).toHaveCount(1)
  await expect(page.locator('.checks').getByRole('button')).toHaveText(`Verse 1: ${LADDER_COPY.together.name}`)
  await checkScreen(page, 'kid', 'a check that is due')
})

test('moving a step changes what the big button says', async ({ page }) => {
  const save = ordinaryDay(8)
  const day = planFor(save)
  save.days[today()] = { order: [], done: [day.blocks[0].id] }
  await home(page, save)
  const line = () => page.locator('.start-line').innerText()
  const before = await line()
  await tap(page.getByRole('button', { name: T.more, exact: true }))
  await tap(page.getByRole('button', { name: T.changeOrder, exact: true }))
  const second = day.blocks[1]
  await tap(page.locator(`.block[data-block-id="${second.id}"]`).getByRole('button', { name: T.moveDown }))
  await expect.poll(line).not.toBe(before)
  const nextId = await page.locator('.block.is-next').getAttribute('data-block-id')
  await tap(start(page))
  const block = day.blocks.find((b) => b.id === nextId)!
  await expectRoute(page, block.drill ? `/drill/${block.drill}` : block.sectionIds.length ? new RegExp(`^/practice/${block.sectionIds[0]}/`) : `/block/${block.id}`)
})

test('when a step’s time is up in today’s practice, it names the button that is there', async ({ page }) => {
  await page.clock.install()
  await home(page, ordinaryDay())
  await tap(start(page))
  await expectRoute(page, /^\/block\//)
  await page.clock.runFor(5 * 60_000 + 3000)
  await expect(page.getByText(KID_COPY.block.timeUpNext)).toBeVisible()
  await expect(page.getByText(KID_COPY.block.timeUp)).toBeHidden()
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeVisible()
})
