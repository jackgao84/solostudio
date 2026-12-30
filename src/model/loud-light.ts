/**
 * The loudness light while she records (version 1.20): bars that show the iPad hears her, against the room as it was
 * just before, and when to ask her to come closer. It is about the microphone, never about how she sings. With the
 * music on the speaker the microphone hears that too, so the light is only a rough guide. Pure: samples in, bars out.
 */
import { dbOf, quantile, rms } from './dsp'

export const BARS = 8
/** The bars go from this far over the room to this far (dB). */
const FIRST = 6
const FULL = 30
/** A loudness goes up at once and comes down this fast (dB a second), so the light doesn't flicker. */
const DOWN = 30
/** What a room can be: a silent one would light the bars for a whisper, a very loud one never (dB). */
const STILL = -70
const NOISY = -35
/** When nothing was heard of the room first (dB). */
const USUAL = -60
/** Words that stay this near to the room, for this long, hardly reach the microphone (dB, seconds). */
const NEAR = 12
const LONG = 5
/** She is asked for this long (seconds). */
const ASK = 5

export interface LoudLight {
  /** The room by itself, before the music. */
  quiet(samples: Float32Array): void
  /** While she sings. `words`: there are words to sing at this moment. */
  push(samples: Float32Array, words: boolean): void
  /** How many bars are lit, 0 to BARS. */
  bars(): number
  /** Time to ask her to come closer: for a few seconds, and only once in a go. */
  far(): boolean
}

export function loudLight(rate: number): LoudLight {
  const before: number[] = []
  let room: number | null = null
  let level = -120
  let faint = 0
  let asked = false
  let ask = 0
  const its = () => (room ??= before.length ? Math.min(NOISY, Math.max(STILL, quantile(before, 0.2))) : USUAL)
  return {
    quiet: (x) => {
      before.push(dbOf(rms(x)))
      room = null
    },
    push: (x, words) => {
      const seconds = x.length / rate
      const now = dbOf(rms(x))
      level = Math.max(now, level - DOWN * seconds)
      ask = Math.max(0, ask - seconds)
      if (now > its() + NEAR) faint = 0
      else if (words) faint += seconds
      if (faint < LONG || asked) return
      asked = true
      ask = ASK
    },
    bars: () => Math.min(BARS, Math.max(0, Math.round(((level - its() - FIRST) / (FULL - FIRST)) * BARS))),
    far: () => ask > 0,
  }
}
