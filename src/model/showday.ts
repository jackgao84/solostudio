/**
 * Show day (version 1.5). On the show date home is a calm Show day page in place of the plan: no new
 * learning and no ladder steps, just five steps to get ready, in this order:
 *   a body and voice warm-up (the usual warm-up) → one marking run of the whole routine with her
 *   track (half energy) → the Showtime walk-on and bow with no song → the breathing circle →
 *   "I'm excited".
 * Each step she finishes is kept with the day (`showday:<step>` in its done list), so home shows it
 * done and "Let's get ready" carries on from the next one. A grown-up can open the page early to try
 * it; nothing is kept then.
 */
import { BLOCK_COPY } from '../content/blocks'
import { KID_COPY } from '../content/kid'
import type { SaveData, ShowtimeSettings } from '../storage/schema'
import { fill } from '../ui/dom'
import { daysBetween } from './dates'
import { bowRoutine, showtimeRoutine, walkOnRoutine, type RoutineStep } from './routine'

export type ShowDayStep = 'warmup' | 'mark' | 'walkon' | 'breathe' | 'excited'

export const SHOW_DAY_STEPS: readonly ShowDayStep[] = ['warmup', 'mark', 'walkon', 'breathe', 'excited']

const D = KID_COPY.showDay

/** What home is today: the plan, the Show day page, or (after the show) the look back. */
export type HomeMode = 'plan' | 'showDay' | 'afterShow'

export function isShowDay(save: Pick<SaveData, 'show'>, today: string): boolean {
  return !!save.show && save.show.date === today
}

export function homeMode(save: Pick<SaveData, 'show'>, today: string): HomeMode {
  if (!save.show) return 'plan'
  if (today === save.show.date) return 'showDay'
  return today > save.show.date ? 'afterShow' : 'plan'
}

/** How long home looks back after a show (version 1.17). */
export const LOOK_BACK_DAYS = 3

/** The few days after a show, when home is the look back; after them it is ordinary practice, next show or not. */
export function lookingBack(save: Pick<SaveData, 'show'>, today: string): boolean {
  return !!save.show && today > save.show.date && daysBetween(save.show.date, today) <= LOOK_BACK_DAYS
}

export function isShowDayStep(s: string | undefined): s is ShowDayStep {
  return !!s && (SHOW_DAY_STEPS as readonly string[]).includes(s)
}

/** The mark kept in the day's done list when she finishes a step. */
export function showDayDoneId(step: ShowDayStep): string {
  return `showday:${step}`
}

/** The steps she has done on this day, in order. */
export function showDayDone(save: Pick<SaveData, 'days'>, date: string): ShowDayStep[] {
  const done = save.days[date]?.done ?? []
  return SHOW_DAY_STEPS.filter((s) => done.includes(showDayDoneId(s)))
}

/** The next step not done: after `after` in order (then from the top), or the first. Null when all are done. */
export function nextShowDayStep(done: readonly ShowDayStep[], after?: ShowDayStep): ShowDayStep | null {
  const from = after ? SHOW_DAY_STEPS.indexOf(after) + 1 : 0
  const order = [...SHOW_DAY_STEPS.slice(from), ...SHOW_DAY_STEPS.slice(0, from)]
  return order.find((s) => s !== after && !done.includes(s)) ?? null
}

/** The Showtime walk-on and bow, with no song in between. */
export function walkOnAndBow(st: ShowtimeSettings): RoutineStep[] {
  return [...walkOnRoutine(st), ...bowRoutine()]
}

/** The timed routine steps a Show day step runs (none for the warm-up and the marking run). */
export function showDayRoutine(step: ShowDayStep, st: ShowtimeSettings): RoutineStep[] {
  if (step === 'walkon') return walkOnAndBow(st)
  if (step === 'breathe' || step === 'excited') return showtimeRoutine(st).filter((s) => s.id === step)
  return []
}

export function showDayTitle(step: ShowDayStep): string {
  return { warmup: BLOCK_COPY.warmup.title, mark: D.markTitle, walkon: D.walkonTitle, breathe: D.breatheTitle, excited: D.excitedTitle }[step]
}

export function showDayHow(step: ShowDayStep): string {
  return { warmup: BLOCK_COPY.warmup.how, mark: D.markHow, walkon: D.walkonHow, breathe: D.breatheHow, excited: D.excitedHow }[step]
}

/** What she sees when a step is done. */
export function showDayDoneLine(step: ShowDayStep): string {
  return { warmup: D.warmupDone, mark: D.markDone, walkon: D.walkonDone, breathe: D.breatheDone, excited: D.excitedDone }[step]
}

/** What is said before a step ("Next: Marking run"); "I'm excited" says its own words. */
export function showDayCue(step: ShowDayStep): string | null {
  return step === 'excited' ? null : fill(KID_COPY.cues.nextBlock, { block: showDayTitle(step) })
}

/** Every line Show day says out loud that the rest of the app doesn't (recorded by `npm run voice`). */
export function showDayLines(): string[] {
  return [...SHOW_DAY_STEPS.map(showDayCue).filter((c): c is string => !!c), D.markHow, D.ready]
}

/**
 * A Show day step page on any day but the show date: a grown-up trying it early (or later). It keeps
 * nothing, not even practice time in her log.
 */
export function showDayTryOut(hash: string, save: Pick<SaveData, 'show'>, today: string): boolean {
  return /^#\/showday\/[^?/]+/.test(hash) && !isShowDay(save, today)
}
