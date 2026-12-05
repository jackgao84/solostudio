/**
 * The day after the show (version 1.5). Home shows a short celebration of what she did to get there
 * (days practised, parts learned, stage lights), asks for one thing that went well and one to work
 * on (once per show), and offers a grown-up the next show date behind a press-and-hold: that restarts
 * the plan and keeps her parts and her lights. Nothing scores or grades the show.
 */
import { GATE_HOLD_MS } from '../src/app/gate'
import { KID_COPY } from '../src/content/kid'
import { WENT_WELL } from '../src/content/reflect'
import { addDays } from '../src/model/dates'
import { LADDERS, LADDER_IDS } from '../src/model/ladders'
import { emptyActivity, emptyProgress, type SaveData } from '../src/storage/schema'
import { fill } from '../src/ui/dom'
import { checkScreen, expect, expectRoute, holdGate, press, readSave, seedSave, setUpSave, tap, test, today, typeInto } from './helpers'

const A = KID_COPY.afterShow
const steps = (l: (typeof LADDER_IDS)[number]) => LADDERS[l].map((s) => s.id)

/**
 * The show was yesterday. She practised on 4 days of the run-up (a session, ticked steps, a finished
 * block and Show day itself), learned all of her first section and one part of her own, and ticked the
 * rap of her second section.
 */
function afterShowSave(): SaveData {
  const t = today()
  const save = setUpSave()
  save.tour.seen = true
  save.show = { name: 'Showcase', date: addDays(t, -1) }
  save.plan!.startDate = addDays(t, -20)
  const learned = emptyProgress()
  for (const l of LADDER_IDS) learned[l].done = steps(l)
  const rap = emptyProgress()
  rap.rap.done = steps('rap')
  save.progress = { 'sec-1': learned, 'sec-2': rap }
  save.parts = [{ id: 'part-a', name: 'Spin', source: 'ref-mirrored', from: 12, to: 15, done: [0.5, 0.75, 1], createdAt: new Date(2030, 0, 5).toISOString() }]
  save.activity = {
    [addDays(t, -25)]: { ...emptyActivity(), seconds: 3600 },
    [addDays(t, -10)]: { ...emptyActivity(), seconds: 1200 },
    [addDays(t, -5)]: { ...emptyActivity(), ticks: [{ section: 'sec-2', step: steps('rap')[0] }] },
  }
  save.days = {
    [addDays(t, -3)]: { order: [], done: [`${addDays(t, -3)}-0-warmup`] },
    [addDays(t, -1)]: { order: [], done: ['showday:warmup'] },
  }
  return save
}

const LIGHTS = LADDER_IDS.reduce((n, l) => n + steps(l).length, 0) + steps('rap').length + 3

test('the day after the show: a short celebration, then one thing that went well and one to work on', async ({ page }) => {
  const save = afterShowSave()
  await seedSave(page, save)
  await page.goto('./#/today')
  const card = page.locator('.after-show')
  await expect(card.getByRole('heading', { name: A.title })).toBeVisible()
  await expect(card.locator('.after-show__lines li')).toHaveText([fill(A.days, { n: 4 }), fill(A.parts, { n: 2 }), fill(A.lights, { n: LIGHTS })])
  await expect(card).not.toContainText(/score|grade|out of|%|stars?\b|rating|perfect|mistake/i)
  // No plan, no Show day, no countdown: the show has happened.
  await expect(page.locator('.show-over')).toBeVisible()
  for (const sel of ['.block', '.showday', '.dday', '.countdown', '.checks']) await expect(page.locator(sel), sel).toHaveCount(0)
  await expect(page.locator('.next-show-hold')).toContainText(A.nextShowHold)
  await checkScreen(page, 'kid', 'the day after the show')

  // One thing that went well, then one to work on.
  const reflect = page.locator('.reflect')
  await expect(reflect.getByRole('heading', { name: KID_COPY.reflect.wentWellTitle })).toBeVisible()
  await tap(reflect.getByRole('radio', { name: WENT_WELL[0] }))
  await tap(reflect.getByRole('button', { name: KID_COPY.reflect.next }))
  await expect(reflect.getByRole('heading', { name: KID_COPY.reflect.workOnTitle })).toBeVisible()
  await typeInto(reflect.locator('[name="ownWords"]'), 'Placeholder thing to work on')
  await tap(reflect.getByRole('button', { name: KID_COPY.reflect.save }))
  await expect(reflect.locator('.reflect-saved')).toBeVisible()
  await expect(reflect.getByText(KID_COPY.reflect.braveNote)).toBeVisible()
  await expect(reflect.getByRole('link', { name: KID_COPY.reflect.upAnyway })).toBeVisible()
  await checkScreen(page, 'kid', 'the day after the show, saved')
  const notes = (await readSave(page)).reflections.filter((r) => r.kind === 'show')
  expect(notes).toEqual([expect.objectContaining({ kind: 'show', target: save.show!.date, wentWell: WENT_WELL[0], workOn: 'Placeholder thing to work on' })])

  // Asked once for this show; the celebration stays.
  await page.reload()
  await expect(page.locator('.after-show')).toBeVisible()
  await expect(page.locator('.reflect')).toHaveCount(0)

  // A grown-up sees it in her week.
  await holdGate(page)
  await tap(page.getByRole('button', { name: 'Her week' }))
  await expect(page.locator('[data-screen="grownups-week"]')).toContainText(`The show: went well: ${WENT_WELL[0]}`)
})

test('a grown-up sets the next show from home: the plan starts again, her parts and lights stay', async ({ page }) => {
  test.setTimeout(60_000)
  const save = afterShowSave()
  await seedSave(page, save)
  await page.goto('./#/today')
  await expect(page.locator('.after-show')).toBeVisible()
  const lamps = await page.locator('.path-lamps .is-on').count()
  expect(lamps).toBeGreaterThan(0)

  // A tap is not enough: it takes a grown-up's press and hold.
  const hold = page.locator('.next-show-hold')
  await tap(hold)
  await page.waitForTimeout(600)
  await expectRoute(page, '/today')
  await press(hold, GATE_HOLD_MS + 400)
  await expectRoute(page, '/grownups/next-show')
  await checkScreen(page, 'grownup', 'the next show')

  // A date before today is refused, and nothing changes.
  const form = page.locator('form.reset-form')
  await form.locator('[name="newShowDate"]').fill(addDays(today(), -1))
  await tap(form.getByRole('button', { name: 'Reset the plan for this show' }))
  await tap(form.getByRole('button', { name: 'Yes, reset it' }))
  await expect(form.locator('.import-error')).toBeVisible()
  expect((await readSave(page)).show).toEqual(save.show)

  await typeInto(form.locator('[name="newShowName"]'), 'Talent show')
  await form.locator('[name="newShowDate"]').fill(addDays(today(), 20))
  await tap(form.getByRole('button', { name: 'Reset the plan for this show' }))
  await tap(form.getByRole('button', { name: 'Yes, reset it' }))
  await expect(form.locator('.saved-note')).toBeVisible()
  const after = await readSave(page)
  expect(after.show).toEqual({ name: 'Talent show', date: addDays(today(), 20) })
  expect(after.pastShows).toEqual([save.show])
  expect(after.plan?.startDate).toBe(today())
  expect(after.sections).toEqual(save.sections)
  expect(after.progress).toEqual(save.progress)
  expect(after.parts).toEqual(save.parts)
  expect(after.lessons).toEqual(save.lessons)

  // Back on home: her plan for the next show, with every light still on.
  await tap(page.getByRole('button', { name: 'Back to practice' }))
  await expectRoute(page, '/today')
  await expect(page.locator('.countdown')).toContainText('20')
  await expect(page.locator('.after-show')).toHaveCount(0)
  await expect(page.locator('.block').first()).toBeVisible()
  expect(await page.locator('.path-lamps .is-on').count()).toBe(lamps)
})
