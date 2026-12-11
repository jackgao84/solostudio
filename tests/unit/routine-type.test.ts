/**
 * Routine type (version 1.6). A dance routine keeps the plan's phases, water breaks and day lengths,
 * with no voice work: no rap, no rap-and-dance blocks or drills, no rap or rap-and-dance ladders, no
 * voice lessons and no word quizzes. A rap-and-dance routine is exactly what it was before.
 */
import { describe, expect, it } from 'vitest'
import { buildPlan, dayOk, planInputFrom, waterGaps, WATER_MAX_GAP_MIN, type PlanInput } from '../../src/model/plan'
import { lessonPath, skillsDue } from '../../src/model/path'
import { ROUTINE_TYPE_NAMES, VOICE_LESSONS, laddersFor, lessonFits, usesVoice } from '../../src/model/routine-type'
import { sessionItems } from '../../src/model/session'
import { stageRigs } from '../../src/model/stage'
import { freeDay } from '../../src/model/today'
import { defaultSave, type SaveData } from '../../src/storage/schema'

const SECTIONS = ['intro', 'v1', 'pre', 'chorus', 'v2', 'break']

function input(over: Partial<PlanInput> = {}): PlanInput {
  return { startDate: '2031-03-03', showDate: '2031-04-12', holidayStart: '2031-03-29', holidayEnd: null, schoolMinutes: 45, holidayMinutes: 120, lightWeekday: 0, sectionIds: SECTIONS, ...over }
}

function danceSave(): SaveData {
  const d = defaultSave()
  d.routine = 'dance'
  d.show = { name: 'Showcase', date: '2031-04-12' }
  d.plan = { startDate: '2031-03-03', holidayStart: null, holidayEnd: null, schoolMinutes: 45, holidayMinutes: 120, lightWeekday: 0 }
  d.sections = SECTIONS.map((id, i) => ({ id, name: id, lines: [], track: { start: i * 10, end: i * 10 + 10 }, refs: {}, createdAt: '2031-01-01T00:00:00.000Z' }))
  return d
}

describe('the routine types', () => {
  it('names each one for the grown-ups and says which ladders it has', () => {
    expect(ROUTINE_TYPE_NAMES).toEqual({ rapDance: 'Rap and dance', dance: 'Dance only' })
    expect(laddersFor('rapDance')).toEqual(['rap', 'dance', 'together'])
    expect(laddersFor('dance')).toEqual(['dance'])
    expect(usesVoice('dance')).toBe(false)
    expect(VOICE_LESSONS.every((id) => !lessonFits('dance', id) && lessonFits('rapDance', id))).toBe(true)
  })
})

describe('a dance plan', () => {
  const variants: PlanInput[] = [input(), input({ schoolMinutes: 20 }), input({ schoolMinutes: 90, holidayMinutes: 150 }), input({ sectionIds: ['a'] }), input({ startDate: '2031-04-05' }), input({ lightWeekday: 3, holidayStart: null })]

  it('has no rap, no rap-and-dance blocks and no drills, on any day', () => {
    for (const v of variants) {
      for (const day of buildPlan({ ...v, routine: 'dance' })) {
        const types = new Set(day.blocks.map((b) => b.type))
        expect(types.has('rap'), day.date).toBe(false)
        expect(types.has('together'), day.date).toBe(false)
        expect(day.blocks.some((b) => b.drill)).toBe(false)
        expect(day.focus.rap).toEqual([])
      }
    }
  })

  it('keeps the day’s minutes and the water breaks', () => {
    for (const v of variants) {
      for (const day of buildPlan({ ...v, routine: 'dance' })) {
        expect(day.blocks.reduce((a, b) => a + b.minutes, 0), day.date).toBe(day.minutes)
        expect(waterGaps(day.blocks).every((g) => g <= WATER_MAX_GAP_MIN), day.date).toBe(true)
        expect(dayOk(day.blocks, () => false)).toBe(true)
      }
    }
  })

  it('learns dance first, then adds run-throughs, then performs for the family', () => {
    const days = buildPlan({ ...input(), routine: 'dance' })
    expect(days[0].phase).toBe('learn')
    expect(days[0].blocks.filter((b) => !['warmup', 'water', 'cooldown', 'listen'].includes(b.type)).every((b) => b.type === 'dance')).toBe(true)
    expect(days.filter((d) => d.phase === 'together').some((d) => d.blocks.some((b) => b.type === 'runthrough'))).toBe(true)
    expect(days.filter((d) => d.phase === 'showReady').some((d) => d.blocks.some((b) => b.type === 'family'))).toBe(true)
    // Every dance block knows which sections it works on.
    for (const d of days) for (const b of d.blocks) if (b.type === 'dance') expect(b.sectionIds.length, d.date).toBeGreaterThan(0)
  })

  it('leaves a rap-and-dance plan exactly as it was', () => {
    expect(buildPlan({ ...input(), routine: 'rapDance' })).toEqual(buildPlan(input()))
  })

  it('comes from the save', () => {
    expect(planInputFrom(danceSave())?.routine).toBe('dance')
  })
})

describe('a dance routine’s lessons', () => {
  it('has only Dance lessons, no voice lessons, and Showtime at the end', () => {
    const path = lessonPath(danceSave())
    expect(path.filter((i) => i.kind === 'section').every((i) => i.kind === 'section' && i.ladder === 'dance')).toBe(true)
    expect(path.filter((i) => i.kind === 'section')).toHaveLength(SECTIONS.length)
    const skills = path.flatMap((i) => (i.kind === 'skill' ? [i.id] : []))
    expect(skills).toEqual(['counting', 'learning-a-dance', 'marking', 'expressions', 'performing'])
    expect(path[path.length - 1]).toEqual({ kind: 'showtime' })
  })

  it('never asks for a voice lesson before a block', () => {
    const d = danceSave()
    expect(skillsDue(d, 'together')).not.toContain('breathing')
    expect(skillsDue(d, 'dance')).toEqual(['counting', 'learning-a-dance', 'marking'])
    for (const day of buildPlan(planInputFrom(d)!)) {
      const items = sessionItems(d, day, day.date)
      for (const it of items) if (it.kind === 'lesson') expect(VOICE_LESSONS).not.toContain(it.lessonId)
    }
  })

  it('a day with no dates set is dance lessons', () => {
    const d = danceSave()
    d.show = null
    d.plan = null
    const day = freeDay(d, '2031-03-03')
    expect(day.blocks.filter((b) => !['warmup', 'water', 'cooldown'].includes(b.type)).every((b) => b.type === 'dance')).toBe(true)
  })

  it('lights one rung a step on the dance ladder only', () => {
    const rigs = stageRigs(danceSave(), '2031-03-04').rigs
    expect(rigs[0].lights.every((l) => l.ladder === 'dance')).toBe(true)
    expect(rigs[0].lights).toHaveLength(5)
  })

  it('a rap-and-dance path is the same as before', () => {
    const d = danceSave()
    d.routine = 'rapDance'
    const { routine: _r, ...rest } = d
    expect(lessonPath(d)).toEqual(lessonPath(rest))
  })
})
