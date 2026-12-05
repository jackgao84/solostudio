/**
 * The day after the show (version 1.5). From the day after the show date, home shows a short
 * celebration of what she did to get there: the days she practised in the run-up (the grown-ups'
 * week rule: a minute or more, a ticked step, a finished block or a note), the parts she learned (every
 * lesson of a section, or her own part at every speed) and her stage lights (every rung and every
 * part speed she ticked). It asks for one thing that went well and one to work on, once per show, and
 * offers a grown-up the next show date, which restarts the plan and keeps her parts and her lights.
 * Nothing here scores or grades the performance.
 */
import { describe, expect, it } from 'vitest'
import { KID_COPY } from '../../src/content/kid'
import { celebrationLines, showCelebration, showReflection } from '../../src/model/aftershow'
import { addDays } from '../../src/model/dates'
import { LADDERS, LADDER_IDS } from '../../src/model/ladders'
import { homeMode } from '../../src/model/showday'
import { resetForNewShow } from '../../src/model/shows'
import { weekSummary } from '../../src/model/week'
import { KEYS } from '../../src/storage/keys'
import { defaultSave, emptyActivity, emptyProgress, type MyPart, type SaveData, type Section } from '../../src/storage/schema'
import { MemoryStorage, loadSave } from '../../src/storage/store'
import { fill } from '../../src/ui/dom'

const SHOW = '2031-04-12'
const START = '2031-03-03'
const A = KID_COPY.afterShow
const steps = (l: (typeof LADDER_IDS)[number]) => LADDERS[l].map((s) => s.id)
const rungs = LADDER_IDS.reduce((n, l) => n + steps(l).length, 0)

function section(id: string, name: string, start: number): Section {
  return { id, name, lines: [], track: { start, end: start + 6 }, refs: {}, createdAt: '2031-01-01T00:00:00.000Z' }
}

function part(id: string, source: string, done: MyPart['done']): MyPart {
  return { id, name: `Part ${id}`, source, from: 1, to: 4, done, createdAt: '2031-03-07T10:00:00.000Z' }
}

/** Two sections: Verse 1 learned all the way, the Chorus with rap and dance done and two rungs of together. */
function base(): SaveData {
  const d = defaultSave()
  d.setup.complete = true
  d.show = { name: 'Showcase', date: SHOW }
  d.plan = { startDate: START, holidayStart: null, holidayEnd: null, schoolMinutes: 45, holidayMinutes: 120, lightWeekday: 0 }
  d.sections = [section('v1', 'Verse 1', 2), section('ch', 'Chorus', 10)]
  const learned = emptyProgress()
  for (const l of LADDER_IDS) learned[l].done = steps(l)
  const chorus = emptyProgress()
  chorus.rap.done = steps('rap')
  chorus.dance.done = steps('dance')
  chorus.together.done = steps('together').slice(0, 2)
  d.progress = { v1: learned, ch: chorus }
  return d
}

const local = (date: string, hour = 10) => {
  const [y, m, day] = date.split('-').map(Number)
  return new Date(y, m - 1, day, hour).toISOString()
}

describe('home after the show', () => {
  it('is the celebration from the day after the show date', () => {
    const d = base()
    expect(homeMode(d, addDays(SHOW, -1))).toBe('plan')
    expect(homeMode(d, SHOW)).toBe('showDay')
    expect(homeMode(d, addDays(SHOW, 1))).toBe('afterShow')
    expect(homeMode(d, addDays(SHOW, 40))).toBe('afterShow')
  })
})

describe('the celebration: what she did to get there', () => {
  it('counts each day she practised in the run-up once, by the grown-ups’ week rule', () => {
    const d = base()
    d.practisedDays = ['2031-03-03', '2031-01-10']
    d.activity = {
      '2031-03-01': { ...emptyActivity(), seconds: 3600 },
      '2031-03-04': { ...emptyActivity(), seconds: 1800 },
      '2031-03-05': { ...emptyActivity(), seconds: 30, shaky: ['v1'] },
      '2031-03-06': { ...emptyActivity(), ticks: [{ section: 'v1', step: 'rap-say' }] },
      '2031-04-13': { ...emptyActivity(), seconds: 3600 },
    }
    d.days = {
      '2031-03-04': { order: [], done: ['2031-03-04-0-warmup'] },
      '2031-03-07': { order: [], done: ['2031-03-07-0-warmup'] },
      '2031-03-09': { order: ['x'], done: [] },
      [SHOW]: { order: [], done: ['showday:warmup'] },
    }
    d.reflections = [{ id: 'r1', at: local('2031-03-08'), kind: 'showtime', target: 'run', wentWell: 'a', workOn: 'b' }]
    // 03-03 (kept from the log), 03-04, 03-06, 03-07, 03-08 and show day: not before the plan, not after the show.
    expect(showCelebration(d).daysPractised).toBe(6)
  })

  it('counts a part once she has learned it: every lesson of a section, or her own part at every speed', () => {
    const d = base()
    expect(showCelebration(d).partsLearned).toBe(1)
    d.parts = [part('a', 'ref-mirrored', [0.5, 0.75, 1]), part('b', 'track', [1, 0.5, 0.75]), part('c', 'ref-mirrored', [0.5, 0.75])]
    expect(showCelebration(d).partsLearned).toBe(3)
    // A section that has gone doesn't count, whatever its old ticks.
    d.sections = d.sections.filter((s) => s.id !== 'v1')
    expect(showCelebration(d).partsLearned).toBe(2)
  })

  it('counts her stage lights: every rung she ticked, and every speed she ticked a part at', () => {
    const d = base()
    const chorus = steps('rap').length + steps('dance').length + 2
    expect(showCelebration(d).lights).toBe(rungs + chorus)
    d.parts = [part('a', 'ref-mirrored', [0.5, 0.75, 1]), part('b', 'track', [0.5])]
    expect(showCelebration(d).lights).toBe(rungs + chorus + 4)
    // Only real rungs of sections she still has.
    d.progress.ch.rap.done = [...d.progress.ch.rap.done, 'not-a-step']
    d.progress.gone = { ...emptyProgress(), rap: { ...emptyProgress().rap, done: steps('rap') } }
    expect(showCelebration(d).lights).toBe(rungs + chorus + 4)
  })

  it('shows only what she did: a line for each count above zero, one in the singular', () => {
    expect(celebrationLines({ daysPractised: 23, partsLearned: 4, lights: 31 })).toEqual([fill(A.days, { n: 23 }), fill(A.parts, { n: 4 }), fill(A.lights, { n: 31 })])
    expect(celebrationLines({ daysPractised: 1, partsLearned: 0, lights: 1 })).toEqual([A.dayOne, A.lightOne])
    expect(celebrationLines({ daysPractised: 0, partsLearned: 1, lights: 0 })).toEqual([A.partOne])
    expect(celebrationLines({ daysPractised: 0, partsLearned: 0, lights: 0 })).toEqual([])
  })

  it('never scores or grades the show: counts of what she did, never "out of", a percent or a rating', () => {
    expect(Object.keys(showCelebration(base())).sort()).toEqual(['daysPractised', 'lights', 'partsLearned'])
    const words = [...Object.values(A), ...celebrationLines({ daysPractised: 9, partsLearned: 9, lights: 9 })]
    for (const w of words) expect(w, w).not.toMatch(/\bout of\b|\bof\s+\d|\/|%|\bscor|\bgrad|\brat(e|ing)\b|\bstars?\b|\bmarks?\b|\bpoints?\b|\bperfect|\bbest\b|\bmistakes?\b|\bwrong\b/i)
  })
})

describe('her thoughts after the show', () => {
  it('are asked for once per show, and kept as that show’s note', () => {
    const d = base()
    expect(showReflection(d)).toBeNull()
    d.reflections.push({ id: 'old', at: local('2030-12-02'), kind: 'show', target: '2030-12-01', wentWell: 'a', workOn: 'b' })
    d.reflections.push({ id: 'st', at: local(SHOW, 20), kind: 'showtime', target: 'run', wentWell: 'a', workOn: 'b' })
    expect(showReflection(d)).toBeNull()
    const mine = { id: 'mine', at: local(addDays(SHOW, 1)), kind: 'show' as const, target: SHOW, wentWell: 'I smiled', workOn: 'Breathing' }
    d.reflections.push(mine)
    expect(showReflection(d)).toEqual(mine)
    // The next show asks again.
    expect(showReflection(resetForNewShow(d, { name: 'Talent show', date: '2031-05-20' }, addDays(SHOW, 2)))).toBeNull()
  })

  it('are not practice: a day with only her note about the show is not a practised day', () => {
    const d = base()
    const day = addDays(SHOW, 1)
    d.reflections = [{ id: 'mine', at: local(day), kind: 'show', target: SHOW, wentWell: 'I smiled', workOn: 'Breathing' }]
    const w = weekSummary(d, day)
    expect(w.daysPractised).toBe(0)
    expect(w.days.find((x) => x.date === day)?.practised).toBe(false)
    // A grown-up sets the next show the same day: the next run-up starts with nothing practised yet.
    const next = resetForNewShow(d, { name: 'Talent show', date: addDays(day, 30) }, day)
    expect(showCelebration(next).daysPractised).toBe(0)
    // Notes after practising still count, as before.
    d.reflections.push({ id: 'st', at: local(day, 18), kind: 'showtime', target: 'run', wentWell: 'a', workOn: 'b' })
    expect(weekSummary(d, day).daysPractised).toBe(1)
  })

  it('come through the save and show in the grown-ups’ week', () => {
    const d = base()
    const at = local(addDays(SHOW, 1))
    d.reflections = [{ id: 'mine', at, kind: 'show', target: SHOW, wentWell: 'I smiled', workOn: 'Breathing' }]
    const s = new MemoryStorage()
    s.setItem(KEYS.save, JSON.stringify(d))
    const back = loadSave(s).data
    expect(back.reflections).toEqual(d.reflections)
    expect(weekSummary(back, addDays(SHOW, 2)).notes).toEqual([{ date: addDays(SHOW, 1), kind: 'show', wentWell: 'I smiled', workOn: 'Breathing' }])
  })
})

describe('the next show', () => {
  it('restarts the plan from today, keeps her parts and her lights, and home is her plan again', () => {
    const d = base()
    d.parts = [part('a', 'ref-mirrored', [0.5, 0.75, 1])]
    d.activity = { '2031-03-04': { ...emptyActivity(), seconds: 1800 } }
    d.lessons.done = ['counting']
    const before = showCelebration(d)
    const today = addDays(SHOW, 3)
    const next = resetForNewShow(d, { name: 'Talent show', date: addDays(today, 30) }, today)
    expect(homeMode(next, today)).toBe('plan')
    expect(next.pastShows).toEqual([{ name: 'Showcase', date: SHOW }])
    expect(next.plan?.startDate).toBe(today)
    expect(next.sections).toEqual(d.sections)
    expect(next.progress).toEqual(d.progress)
    expect(next.parts).toEqual(d.parts)
    expect(next.lessons).toEqual(d.lessons)
    expect(showCelebration(next).lights).toBe(before.lights)
    expect(showCelebration(next).partsLearned).toBe(before.partsLearned)
    // The next celebration counts the days of the next run-up.
    expect(showCelebration(next).daysPractised).toBe(0)
  })

  it('has its words ready for her and a grown-up', () => {
    expect(A.title).toBeTruthy()
    expect(A.nextShowHold).toMatch(/grown-ups/i)
    expect(A.nextShowHold).toMatch(/hold/i)
  })
})
