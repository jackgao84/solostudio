/**
 * The day before the show (version 1.5) stays light: one full run and the walk-on, then rest.
 * The day is a warm-up, one run-through (the whole show once, in Showtime), the walk-on on its own
 * (no music), then rest: the listening run and the cool-down. Nothing new to learn, no drills, no
 * performing for family, never more than 25 minutes. Every other day of the plan is as before.
 * In the guided session the walk-on is an item of its own ("Next: Walk-on"), on its block's page.
 */
import { describe, expect, it } from 'vitest'
import { speechPlan } from '../../src/audio/speech-plan'
import { BLOCK_COPY } from '../../src/content/blocks'
import { KID_COPY } from '../../src/content/kid'
import { narrationLines } from '../../src/content/narration'
import { addDays } from '../../src/model/dates'
import { DAY_BEFORE_MAX_MIN, LISTEN_MIN, PINNED_TYPES, buildPlan, dayOk, planDay, planInputFrom, type PlanInput } from '../../src/model/plan'
import { cueFor, routeFor, sessionItems } from '../../src/model/session'
import { SKILL_LESSON_IDS, defaultSave } from '../../src/storage/schema'
import { fill } from '../../src/ui/dom'

function variety(): PlanInput[] {
  const out: PlanInput[] = []
  for (const days of [1, 2, 3, 6, 12, 40])
    for (const [school, holiday] of [
      [15, 15],
      [20, 30],
      [30, 60],
      [45, 120],
      [40, 90],
      [60, 150],
      [180, 240],
    ])
      for (const light of [0, 3])
        for (const n of [0, 1, 4, 9])
          for (const holidayStart of [null, '2031-05-05']) {
            const startDate = '2031-05-05'
            out.push({
              startDate,
              showDate: addDays(startDate, days),
              holidayStart,
              holidayEnd: null,
              schoolMinutes: school,
              holidayMinutes: holiday,
              lightWeekday: light,
              sectionIds: Array.from({ length: n }, (_, i) => `s${i}`),
            })
          }
  return out
}

const dayBefore = variety().map((i) => ({ input: i, day: buildPlan(i).find((d) => d.daysToShow === 1)! }))

describe('the day before the show', () => {
  it('is one full run and the walk-on, then rest: warm-up, run-through, walk-on, listening run, cool-down', () => {
    expect(dayBefore.length).toBeGreaterThan(300)
    for (const { day } of dayBefore) expect(day.blocks.map((b) => b.type), `${day.date} ${day.minutes} min`).toEqual(['warmup', 'runthrough', 'walkon', 'listen', 'cooldown'])
  })

  it('stays light: never more than 25 minutes, and less than a normal day', () => {
    expect(DAY_BEFORE_MAX_MIN).toBe(25)
    for (const { input, day } of dayBefore) {
      const normal = day.holiday ? input.holidayMinutes : input.schoolMinutes
      expect(day.light).toBe(true)
      expect(day.minutes).toBeLessThanOrEqual(DAY_BEFORE_MAX_MIN)
      expect(day.minutes, `${normal} min normally`).toBeLessThan(normal)
      expect(day.blocks.reduce((a, b) => a + b.minutes, 0)).toBe(day.minutes)
      expect(dayOk(day.blocks)).toBe(true)
    }
  })

  it('gives the run time for the whole song once, and the walk-on, listening run and cool-down a few minutes each', () => {
    for (const { day } of dayBefore) {
      const of = (t: string) => day.blocks.find((b) => b.type === t)!
      expect(of('runthrough').minutes, `${day.minutes} min`).toBeGreaterThanOrEqual(day.minutes >= 15 ? 4 : 1)
      expect(of('walkon').minutes).toBeGreaterThanOrEqual(2)
      expect(of('walkon').minutes).toBeLessThanOrEqual(3)
      expect(of('listen').minutes).toBeGreaterThanOrEqual(3)
      expect(of('listen').minutes).toBeLessThanOrEqual(LISTEN_MIN)
      expect(of('cooldown').minutes).toBeGreaterThanOrEqual(2)
    }
    const school45 = dayBefore.find(({ input, day }) => input.schoolMinutes === 45 && !day.holiday)!.day
    expect(school45.blocks.map((b) => b.minutes)).toEqual([5, 9, 3, 4, 4])
  })

  it('has the walk-on as a block of its own: no voice, no headset, and she can move it', () => {
    for (const { day } of dayBefore) {
      const walk = day.blocks.find((b) => b.type === 'walkon')!
      expect(walk.headset).toBe(false)
      expect(walk.sectionIds).toEqual([])
      expect(walk.id).toBe(`${day.date}-2-walkon`)
    }
    expect(PINNED_TYPES).not.toContain('walkon')
    expect(BLOCK_COPY.walkon.title).toBe('Walk-on')
    expect(BLOCK_COPY.walkon.how).toMatch(/opening pose/i)
    expect(BLOCK_COPY.walkon.how).toMatch(/no music/i)
  })

  it('leaves every other day as it was: only the day before has a walk-on', () => {
    for (const i of variety()) for (const d of buildPlan(i)) if (d.daysToShow !== 1) expect(d.blocks.some((b) => b.type === 'walkon'), d.date).toBe(false)
  })
})

describe('the day before in the guided session and on home', () => {
  const TODAY = '2031-03-03'
  const d = defaultSave()
  d.setup.complete = true
  d.show = { name: 'Showcase', date: addDays(TODAY, 1) }
  d.plan = { startDate: TODAY, holidayStart: null, holidayEnd: null, schoolMinutes: 45, holidayMinutes: 120, lightWeekday: 4 }
  d.lessons.done = [...SKILL_LESSON_IDS]
  const day = planDay(planInputFrom(d)!, TODAY)!

  it('walks warm-up, the run, the walk-on, the listening run and the cool-down', () => {
    const items = sessionItems(d, day, TODAY)
    expect(items.map((i) => i.kind)).toEqual(['routine', 'showtime', 'walkon', 'listen', 'routine'])
    const walk = items[2]
    expect(cueFor(walk, d)).toBe(fill(KID_COPY.cues.nextBlock, { block: BLOCK_COPY.walkon.title }))
    expect(routeFor(walk)).toBe(`/block/${encodeURIComponent(walk.blockId)}?session=1`)
  })

  it('gives a lesson she still needs before the walk-on, even when she has moved it before the run', () => {
    const late = structuredClone(d)
    late.lessons.done = SKILL_LESSON_IDS.filter((id) => id !== 'performing')
    const walk = day.blocks.find((b) => b.type === 'walkon')!.id
    const run = day.blocks.find((b) => b.type === 'runthrough')!.id
    // In the plan's order the lesson comes before the run, as before.
    expect(sessionItems(late, day, TODAY).map((i) => (i.kind === 'lesson' ? i.lessonId : i.kind))).toEqual(['routine', 'performing', 'showtime', 'walkon', 'listen', 'routine'])
    // She moved the walk-on above the run: the lesson comes first, once.
    late.days[TODAY] = { order: day.blocks.map((b) => b.id).map((id) => (id === walk ? run : id === run ? walk : id)), done: [] }
    const items = sessionItems(late, day, TODAY)
    expect(items.map((i) => (i.kind === 'lesson' ? i.lessonId : i.kind))).toEqual(['routine', 'performing', 'walkon', 'showtime', 'listen', 'routine'])
    expect(items[1]).toEqual({ kind: 'lesson', blockId: 'lesson:performing', lessonId: 'performing', before: walk })
  })

  it('says "Next: Walk-on" in the coach’s voice', () => {
    const cue = fill(KID_COPY.cues.nextBlock, { block: BLOCK_COPY.walkon.title })
    expect(narrationLines().map((l) => l.text)).toContain(cue)
    const plan = speechPlan(cue)
    expect(plan.length === 1 && plan[0].kind === 'clip').toBe(true)
  })

  it('tells her on home what the day is for', () => {
    expect(KID_COPY.today.dayBefore).toMatch(/tomorrow/i)
    expect(KID_COPY.today.dayBefore).toMatch(/one full run/i)
    expect(KID_COPY.today.dayBefore).toMatch(/walk-on/i)
    expect(KID_COPY.today.dayBefore).toMatch(/rest/i)
  })
})
