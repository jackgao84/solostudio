/**
 * Routine type (version 1.6): what a child practises. 'rapDance' is the routine Solo Studio was built
 * for (her lines and her moves). 'dance' leaves the voice work out: no rap ladder, no rap-and-dance
 * ladder or drills, no voice lessons and no missing-words or build-the-line quizzes, so the plan, the
 * lessons and the stage are only about moves and run-throughs. The voice rule (never more than 20
 * minutes of voice in a row) has nothing to count for a dance routine; water breaks stay the same.
 */
import type { LadderId, RoutineType, SkillLessonId } from '../storage/schema'
import { LADDER_IDS } from './ladders'

/** The grown-ups' words for each routine type. */
export const ROUTINE_TYPE_NAMES: Record<RoutineType, string> = {
  rapDance: 'Rap and dance',
  dance: 'Dance only',
}

/** The grown-ups' line about each routine type. */
export const ROUTINE_TYPE_ABOUT: Record<RoutineType, string> = {
  rapDance: 'Rap lines and dance moves, then both together: the routine Solo Studio started with.',
  dance: 'Dance moves and run-throughs only. No rap or voice lessons, no line drills and no word quizzes.',
}

/** The routine a save is on (saves from before version 1.6 are rap and dance). */
export const routineIn = (save: { routine?: RoutineType } | null | undefined): RoutineType => save?.routine ?? 'rapDance'

/** Does this routine use her voice (lines, rap, breathing)? */
export const usesVoice = (r: RoutineType): boolean => r !== 'dance'

/** The ladders each section has on this routine. */
export function laddersFor(r: RoutineType): readonly LadderId[] {
  return r === 'dance' ? ['dance'] : LADDER_IDS
}

/** The skill lessons that are only about voice: a dance routine leaves them out. */
export const VOICE_LESSONS: readonly SkillLessonId[] = ['voice-warm-up', 'rap-basics', 'breathing']

export const lessonFits = (r: RoutineType, id: SkillLessonId): boolean => usesVoice(r) || !VOICE_LESSONS.includes(id)
