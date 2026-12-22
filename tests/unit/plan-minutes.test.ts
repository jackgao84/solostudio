/**
 * The plan's minutes, for every setting a grown-up can choose. The form takes any whole number from 15
 * to 240 minutes a day (it clamps what's typed; the arrows go in fives), so these checks go through all
 * of them, for both routine types, in every phase, with the weekly light day on each weekday, the day
 * before the show and show day. The other plan checks use a handful of settings, and missed two faults:
 *  - at 15 minutes a day, a light day (10 minutes) had 11 minutes of blocks and no practice in it;
 *  - at 175 to 184 minutes a day, a light day while learning (90 minutes) had 92 minutes of blocks.
 */
import { describe, expect, it } from 'vitest'
import { addDays } from '../../src/model/dates'
import { LISTEN_MIN, buildPlan, dayOk, isVoice, type BlockType, type PlanDay, type PlanInput } from '../../src/model/plan'
import type { RoutineType } from '../../src/storage/schema'

const FORM_MIN = 15
const FORM_MAX = 240
const START = '2031-05-05'
/** Long enough for a light day on every weekday in the learning phase; the later phases follow. */
const DAYS = 20
const PRACTICE: readonly BlockType[] = ['rap', 'dance', 'together', 'runthrough', 'family']

interface Case {
  routine: RoutineType
  normal: number
  day: PlanDay
}

function plan(over: Partial<PlanInput>): PlanDay[] {
  return buildPlan({
    startDate: START,
    showDate: addDays(START, DAYS),
    holidayStart: null,
    holidayEnd: null,
    schoolMinutes: 45,
    holidayMinutes: 120,
    lightWeekday: 0,
    sectionIds: ['intro', 'v1', 'chorus'],
    ...over,
  })
}

const cases: Case[] = []
for (const routine of ['rapDance', 'dance'] as const)
  for (let normal = FORM_MIN; normal <= FORM_MAX; normal++) {
    for (let lightWeekday = 0; lightWeekday < 7; lightWeekday++) for (const day of plan({ routine, schoolMinutes: normal, lightWeekday })) cases.push({ routine, normal, day })
    // The same number as the holiday minutes, with every day a holiday.
    for (const day of plan({ routine, holidayMinutes: normal, holidayStart: START })) cases.push({ routine, normal, day })
  }

const sum = (day: PlanDay, types?: readonly BlockType[]) => day.blocks.reduce((a, b) => a + (!types || types.includes(b.type) ? b.minutes : 0), 0)
const kind = (day: PlanDay) => (day.daysToShow === 1 ? 'the day before' : `${day.phase}${day.light ? ', light' : ''}`)
const show = ({ routine, normal, day }: Case) => `${routine}, ${normal} a day, ${kind(day)}, ${day.minutes} min: ${day.blocks.map((b) => `${b.drill ?? b.type}${b.minutes}`).join(' ')} = ${sum(day)}`
/** The days that break a rule, each kind of day once, so a failure says which. */
const wrong = (ok: (c: Case) => boolean, from: Case[] = cases) => [...new Set(from.filter((c) => !ok(c)).map(show))]

describe('the plan’s minutes, at every setting the form allows', () => {
  it('covers every phase, light days, the day before and show day, for both routine types', () => {
    for (const routine of ['rapDance', 'dance'] as const) {
      const kinds = new Set(cases.filter((c) => c.routine === routine).map((c) => kind(c.day)))
      expect([...kinds].sort()).toEqual(['learn', 'learn, light', 'showDay, light', 'showReady', 'showReady, light', 'the day before', 'together', 'together, light'])
    }
  })

  it('never plans more blocks than the day has minutes', () => {
    expect(wrong(({ day }) => sum(day) <= day.minutes)).toEqual([])
  })

  it('uses all of the day’s minutes', () => {
    expect(wrong(({ day }) => sum(day) === day.minutes)).toEqual([])
  })

  it('has practice in every day, not only the warm-up, water, listening and cool-down', () => {
    // The day before the show is one run and the walk-on (its own checks are in day-before.test.ts).
    expect(wrong(({ day }) => sum(day, PRACTICE) >= (day.daysToShow === 1 ? 1 : 3))).toEqual([])
  })

  it('starts with a warm-up and ends with a cool-down, two minutes or more each', () => {
    expect(wrong(({ day }) => day.blocks[0].type === 'warmup' && day.blocks[0].minutes >= 2 && day.blocks.at(-1)!.type === 'cooldown' && day.blocks.at(-1)!.minutes >= 2)).toEqual([])
  })

  it('has the listening run on light days and no others, 3 minutes or a little more', () => {
    expect(
      wrong(({ day }) => {
        const listen = day.blocks.filter((b) => b.type === 'listen')
        return day.light ? listen.length === 1 && listen[0].minutes >= 3 && listen[0].minutes <= LISTEN_MIN : listen.length === 0
      }),
    ).toEqual([])
  })

  it('keeps the voice limit and the water breaks', () => {
    expect(wrong(({ routine, day }) => dayOk(day.blocks, routine === 'dance' ? () => false : isVoice))).toEqual([])
  })

  it('gives the dance more time than the rap on every light day while learning', () => {
    const learning = cases.filter((c) => c.routine === 'rapDance' && c.day.phase === 'learn' && c.day.light)
    expect(learning.length).toBeGreaterThan(1000)
    expect(wrong(({ day }) => sum(day, ['dance']) > sum(day, ['rap']), learning)).toEqual([])
  })

  it('gives the dance more time than the rap on every ordinary learning day too', () => {
    const learning = cases.filter((c) => c.routine === 'rapDance' && c.day.phase === 'learn' && !c.day.light)
    expect(learning.length).toBeGreaterThan(1000)
    expect(wrong(({ day }) => sum(day, ['rap']) > 0 && sum(day, ['dance']) > sum(day, ['rap']), learning)).toEqual([])
  })

  it('from 30 minutes a day, has run-throughs (and both drills) in the middle phase, and run-throughs and family in the last days', () => {
    const later = cases.filter((c) => c.normal >= 30 && !c.day.light && (c.day.phase === 'together' || c.day.phase === 'showReady'))
    expect(later.length).toBeGreaterThan(1000)
    expect(
      wrong(({ routine, day }) => {
        const has = (t: BlockType) => day.blocks.some((b) => b.type === t)
        if (day.phase === 'showReady') return has('runthrough') && has('family')
        const drills = new Set(day.blocks.flatMap((b) => (b.drill ? [b.drill] : [])))
        return has('runthrough') && drills.size === (routine === 'dance' ? 0 : 2)
      }, later),
    ).toEqual([])
  })
})

describe('the shortest day (10 minutes: a light day at 15 minutes a day)', () => {
  const short = cases.filter((c) => c.day.minutes === 10 && c.day.daysToShow !== 1)
  /** What the practice is: the phase's main work. */
  const MAIN: Record<RoutineType, Record<PlanDay['phase'], BlockType>> = {
    rapDance: { learn: 'dance', together: 'together', showReady: 'runthrough', showDay: 'together' },
    dance: { learn: 'dance', together: 'dance', showReady: 'runthrough', showDay: 'dance' },
  }

  it('comes from the 15-minute setting only', () => {
    expect(new Set(short.map((c) => c.normal))).toEqual(new Set([15]))
    expect(new Set(short.map((c) => c.day.phase))).toEqual(new Set(['learn', 'together', 'showReady', 'showDay']))
  })

  it('is a short warm-up, one block of the phase’s main practice, the listening run and a short cool-down', () => {
    for (const c of short) {
      expect(c.day.blocks.map((b) => b.type), show(c)).toEqual(['warmup', MAIN[c.routine][c.day.phase], 'listen', 'cooldown'])
      expect(c.day.blocks.map((b) => b.minutes), show(c)).toEqual([2, 3, 3, 2])
    }
  })
})
