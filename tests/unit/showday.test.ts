/**
 * Show day (version 1.5). On the show date home becomes a calm Show day page in place of the plan:
 * no new learning, no ladder steps. Five steps, in this order: a body and voice warm-up, one marking
 * run of the whole routine with her track, the Showtime walk-on and bow without the song, the
 * breathing circle, and "I'm excited". It all works offline, and a grown-up can open it early to try
 * it (the page then says so, and nothing is marked in her days).
 *
 * New lines she hears are recorded in the coach's voice like every other cue.
 */
import { describe, expect, it } from 'vitest'
import { busyRoute } from '../../src/app/sw-register'
import { speechPlan } from '../../src/audio/speech-plan'
import { BLOCK_COPY } from '../../src/content/blocks'
import { KID_COPY } from '../../src/content/kid'
import { narrationLines } from '../../src/content/narration'
import { ROUTINES } from '../../src/content/routines'
import { addDays } from '../../src/model/dates'
import { bowRoutine, showtimeRoutine, walkOnRoutine } from '../../src/model/routine'
import {
  SHOW_DAY_STEPS,
  homeMode,
  isShowDay,
  nextShowDayStep,
  showDayCue,
  showDayDone,
  showDayDoneId,
  showDayLines,
  showDayRoutine,
  showDayTitle,
  showDayTryOut,
  walkOnAndBow,
} from '../../src/model/showday'
import { defaultSave, type SaveData } from '../../src/storage/schema'
import { fill } from '../../src/ui/dom'

const SHOW = '2031-04-12'
const D = KID_COPY.showDay

function saveFor(show: string | null = SHOW): SaveData {
  const d = defaultSave()
  d.show = show ? { name: 'Showcase', date: show } : null
  d.showtime = { breaths: 2, walkOnSeconds: 5 }
  return d
}

/** A cue that plays as one recorded clip. */
function oneClip(text: string): boolean {
  const plan = speechPlan(text)
  return plan.length === 1 && plan[0].kind === 'clip'
}

describe('the Show day steps', () => {
  it('are the warm-up, a marking run, the walk-on and bow, the breathing circle and "I’m excited", in that order', () => {
    expect(SHOW_DAY_STEPS).toEqual(['warmup', 'mark', 'walkon', 'breathe', 'excited'])
    expect(SHOW_DAY_STEPS.map(showDayTitle)).toEqual([BLOCK_COPY.warmup.title, D.markTitle, D.walkonTitle, D.breatheTitle, D.excitedTitle])
    expect(D.markTitle).toBe('Marking run')
    expect(D.walkonTitle).toBe('Walk-on and bow')
    expect(D.breatheTitle).toBe('Breathing circle')
    expect(D.excitedTitle).toMatch(/I’m excited/)
  })

  it('warm up the body and the voice with the usual warm-up', () => {
    const steps = ROUTINES.warmup.steps.join(' ')
    expect(steps).toMatch(/shoulders|march|neck/i)
    expect(steps).toMatch(/hum|lip trills|voice/i)
  })

  it('walk on and bow exactly as in Showtime, with no song in between', () => {
    const st = saveFor().showtime
    const steps = walkOnAndBow(st)
    expect(steps.map((s) => s.id)).toEqual(['walk', 'pose', 'endPose', 'bow', 'applause', 'walkOff'])
    expect(steps).toEqual([...walkOnRoutine(st), ...bowRoutine()])
    expect(steps.some((s) => s.id === 'track')).toBe(false)
    expect(steps[0].seconds).toBe(5)
  })

  it('breathe and say "I’m excited" exactly as backstage in Showtime', () => {
    const st = saveFor().showtime
    const show = showtimeRoutine(st)
    expect(showDayRoutine('breathe', st)).toEqual([show.find((s) => s.id === 'breathe')])
    expect(showDayRoutine('excited', st)).toEqual([show.find((s) => s.id === 'excited')])
    expect(showDayRoutine('walkon', st)).toEqual(walkOnAndBow(st))
    expect(showDayRoutine('breathe', st)[0].seconds).toBe(20)
    expect(showDayRoutine('warmup', st)).toEqual([])
    expect(showDayRoutine('mark', st)).toEqual([])
  })
})

describe('when home is the Show day page', () => {
  it('only on the show date; the plan before it', () => {
    expect(isShowDay(saveFor(), SHOW)).toBe(true)
    expect(isShowDay(saveFor(), addDays(SHOW, -1))).toBe(false)
    expect(isShowDay(saveFor(), addDays(SHOW, 1))).toBe(false)
    expect(isShowDay(saveFor(null), SHOW)).toBe(false)
    expect(homeMode(saveFor(), addDays(SHOW, -30))).toBe('plan')
    expect(homeMode(saveFor(), addDays(SHOW, -1))).toBe('plan')
    expect(homeMode(saveFor(), SHOW)).toBe('showDay')
    expect(homeMode(saveFor(), addDays(SHOW, 1))).toBe('afterShow')
    expect(homeMode(saveFor(null), SHOW)).toBe('plan')
  })
})

describe('what she has done on Show day', () => {
  it('is kept with the day, one mark per step, and the next step is the first one not done', () => {
    const d = saveFor()
    expect(showDayDone(d, SHOW)).toEqual([])
    expect(nextShowDayStep(showDayDone(d, SHOW))).toBe('warmup')
    d.days[SHOW] = { order: [], done: [showDayDoneId('mark'), showDayDoneId('warmup'), 'something-else'] }
    expect(showDayDoneId('warmup')).toBe('showday:warmup')
    expect(showDayDone(d, SHOW)).toEqual(['warmup', 'mark'])
    expect(nextShowDayStep(showDayDone(d, SHOW))).toBe('walkon')
    // After a step, Next goes on to the next one she hasn't done, in order.
    expect(nextShowDayStep(['warmup', 'mark', 'breathe'], 'walkon')).toBe('excited')
    expect(nextShowDayStep(['warmup', 'mark', 'walkon', 'breathe'], 'breathe')).toBe('excited')
    expect(nextShowDayStep(['warmup', 'mark', 'walkon', 'breathe', 'excited'])).toBeNull()
    expect(nextShowDayStep(['mark', 'walkon', 'breathe', 'excited'], 'excited')).toBe('warmup')
    // Another day's marks don't count.
    expect(showDayDone(d, addDays(SHOW, -1))).toEqual([])
  })
})

describe('what she hears on Show day', () => {
  it('says what is next before each step, as in the guided session', () => {
    expect(showDayCue('warmup')).toBe(fill(KID_COPY.cues.nextBlock, { block: BLOCK_COPY.warmup.title }))
    expect(showDayCue('mark')).toBe(fill(KID_COPY.cues.nextBlock, { block: D.markTitle }))
    expect(showDayCue('walkon')).toBe(fill(KID_COPY.cues.nextBlock, { block: D.walkonTitle }))
    expect(showDayCue('breathe')).toBe(fill(KID_COPY.cues.nextBlock, { block: D.breatheTitle }))
    // "I'm excited" says its own words, as in Showtime.
    expect(showDayCue('excited')).toBeNull()
  })

  it('marks at half energy and ends with "you’re ready"', () => {
    expect(D.markHow).toBe(KID_COPY.block.showDayHow)
    expect(D.markHow).toMatch(/half energy/i)
    expect(D.ready).toMatch(/ready/i)
  })

  it('every line is recorded in the coach’s voice', () => {
    const lines = showDayLines()
    expect(lines).toEqual(expect.arrayContaining([showDayCue('warmup'), showDayCue('mark'), showDayCue('walkon'), showDayCue('breathe'), D.markHow, D.ready]))
    const narrated = new Set(narrationLines().map((l) => l.text))
    expect(lines.filter((t) => !narrated.has(t))).toEqual([])
    expect(lines.filter((t) => !oneClip(t))).toEqual([])
  })
})

describe('updates on Show day', () => {
  it('never reload a step she is doing; the Show day page itself is like home', () => {
    for (const hash of ['#/showday/warmup', '#/showday/mark?go=1', '#/showday/walkon', '#/showday/breathe', '#/showday/excited?go=1']) expect(busyRoute(hash), hash).toBe(true)
    for (const hash of ['#/showday', '#/showday?x=1', '#/today']) expect(busyRoute(hash), hash).toBe(false)
  })
})

describe('a grown-up trying Show day early', () => {
  it('is not her practice: a step page opened on any day but the show date logs no practice time', () => {
    const d = saveFor()
    for (const hash of ['#/showday/warmup', '#/showday/mark?go=1', '#/showday/breathe']) {
      expect(showDayTryOut(hash, d, addDays(SHOW, -3)), hash).toBe(true)
      expect(showDayTryOut(hash, d, addDays(SHOW, 2)), hash).toBe(true)
      expect(showDayTryOut(hash, saveFor(null), SHOW), hash).toBe(true)
      // On the day itself it is hers.
      expect(showDayTryOut(hash, d, SHOW), hash).toBe(false)
    }
    // Only the step pages: everything else is as before.
    for (const hash of ['#/showday', '#/today', '#/practice/v1/rap', '#/block/x?session=1', '#/showtime']) expect(showDayTryOut(hash, d, addDays(SHOW, -3)), hash).toBe(false)
  })
})
