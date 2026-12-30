/**
 * Her voice, recorded by itself while she practises (version 1.20): on which steps, and which go she is offered when
 * she pauses. Nothing is kept unless she saves it.
 */
import type { SaveData } from '../storage/schema'
import { routineIn, usesVoice } from './routine-type'

/** The rungs where the voice is hers: not listening, and not while she dances. */
const HERS: readonly string[] = ['rap-say', 'rap-fade', 'rap-memory-75', 'rap-memory-100']

export const recordsVoice = (d: Pick<SaveData, 'settings' | 'routine'>, stepId: string): boolean =>
  HERS.includes(stepId) && usesVoice(routineIn(d)) && d.settings.practiceVoice !== false

/** A go only just begun is less than this: half of it, or five seconds of a long one. */
const SHARE = 0.5
const ENOUGH = 5
/** With nothing before it, this much of one is still something to hear (seconds). */
const SOME = 1

/** When she pauses: the go she is on (`now`, with the seconds of music in it), or the one before when it had only just begun. `long`: how long a whole go is. */
export function toOffer<T>(now: { go: T; seconds: number } | null, before: T | null, long: number): T | null {
  if (now && now.seconds >= Math.min(ENOUGH, long * SHARE)) return now.go
  if (before) return before
  return now && now.seconds >= SOME ? now.go : null
}
