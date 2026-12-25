/**
 * Which note a voice is on, as it is sung (version 1.16). Pure, so the checks can hold it against made-up
 * voices whose notes are known.
 *
 * It compares each short stretch of sound with itself a moment later (YIN): the shortest delay at which it
 * repeats is the note. It says nothing (hz 0) when the sound is too quiet, too breathy or doesn't repeat:
 * a blank is always better than a guess. The room's own noise is learnt as it goes.
 */
import { slower } from './dsp'

export const PITCH = {
  /** The notes looked for, in Hz. A child sings about 200 to 700; a grown-up trying it with her may go an octave lower. */
  low: 100,
  high: 1000,
  /** Seconds compared with themselves, and how often. */
  win: 0.025,
  hop: 0.01,
  /** The first repeat better than this is the note. */
  dip: 0.15,
  /** Less clear than this (0 to 1) shows nothing. */
  clear: 0.75,
  /** At least this many dB over the quietest the room has been, and never below `quiet`. */
  above: 8,
  quiet: -62,
  /** A shorter repeat wins if it is nearly as good as the best one: this stops slips an octave down. */
  near: 0.12,
  /** A child hardly ever sings under this (Hz). Down there a repeat must be this much better than any above it, or it is a slip down from her own note. */
  deep: 150,
  deeper: 0.2,
  /** Breath and hiss sit above this. */
  cut: 1800,
  /** A lone odd reading among this many is dropped. */
  middle: 3,
}
export type PitchTuning = typeof PITCH

export interface Heard {
  /** Seconds since the sound began, at the moment this reading is about. */
  at: number
  /** The note in Hz, or 0 when it can't tell. */
  hz: number
  /** How loud it is, in dB (0 is the loudest there is). */
  level: number
}

export interface PitchTracker {
  /** Seconds between readings. */
  hop: number
  push: (samples: Float32Array) => Heard[]
}

/** The repeat in x at `at`, in samples, and how clear it is. `d` is room to work in; from `deep` on, a repeat has more to prove. */
function repeat(x: Float32Array, at: number, win: number, min: number, max: number, o: { dip: number; near: number; deeper: number }, deep: number, d: Float32Array): { period: number; clear: number } {
  let run = 0
  d[0] = 1
  for (let t = 1; t <= max; t++) {
    let s = 0
    for (let i = at, e = at + win; i < e; i++) {
      const q = x[i] - x[i + t]
      s += q * q
    }
    run += s
    d[t] = run > 0 ? (s * t) / run : 1
  }
  let low = min
  let end = Math.min(max, deep)
  for (let t = min; t < end; t++) if (d[t] < d[low]) low = t
  // Still going down where the deep ones begin: that is the side of a deep one, not a repeat of its own.
  const usual = low === end - 1 && d[end] < d[low] ? 1 : d[low]
  for (let t = end; t < max; t++)
    if (d[t] < d[low] && d[t] < usual - o.deeper) {
      low = t
      end = max
    }
  const bar = Math.max(o.dip, d[low] + o.near)
  let best = low
  for (let t = min; t < end; t++)
    if (d[t] < bar) {
      while (t + 1 < end && d[t + 1] < d[t]) t++
      best = t
      break
    }
  // Between samples: the bottom of the curve through the three nearest.
  const a = d[best - 1]
  const b = d[best]
  const c = d[best + 1]
  const den = a - 2 * b + c
  const off = den > 1e-9 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / den)) : 0
  return { period: best + off, clear: 1 - Math.max(0, b - (den > 1e-9 ? ((a - c) * off) / 4 : 0)) }
}

export function pitchTracker(sampleRate: number, tuning: Partial<PitchTuning> = {}): PitchTracker {
  const o = { ...PITCH, ...tuning }
  const down = slower(sampleRate, 16000, o.cut)
  const rate = down.rate
  const win = Math.round(o.win * rate)
  const min = Math.max(2, Math.floor(rate / o.high))
  const max = Math.ceil(rate / o.low) + 1
  const deep = Math.ceil(rate / o.deep) + 1
  const long = win + max + 1
  const hop = Math.round(o.hop * rate)
  const d = new Float32Array(max + 2)
  let buf = new Float32Array(long * 4)
  let have = 0
  /** Samples already let go of. */
  let gone = 0
  let room = -45
  const recent: number[] = []
  return {
    hop: hop / rate,
    push(samples) {
      const y = down.push(samples)
      if (have + y.length > buf.length) {
        const more = new Float32Array((have + y.length) * 2)
        more.set(buf.subarray(0, have))
        buf = more
      }
      buf.set(y, have)
      have += y.length
      const out: Heard[] = []
      let at = 0
      for (; at + long <= have; at += hop) {
        let e = 0
        for (let i = at; i < at + long; i++) e += buf[i] * buf[i]
        const level = 10 * Math.log10(e / long + 1e-12)
        // The room: down quickly to anything quieter, up half a dB a second.
        room = level < room ? room + (level - room) * 0.2 : Math.min(room + 0.005, -35)
        const r = level > o.quiet ? repeat(buf, at, win, min, max, o, deep, d) : null
        const hz = r ? rate / r.period : 0
        const good = !!r && r.clear >= o.clear && level > room + o.above && hz <= o.high && hz >= o.low
        recent.push(good ? hz : 0)
        if (recent.length > o.middle) recent.shift()
        const heard = recent.filter((q) => q > 0).sort((a, b) => a - b)
        const shown = good && heard.length * 2 > o.middle ? heard[(heard.length - 1) >> 1] : 0
        out.push({ at: (gone + at + (win + (r ? r.period : max / 2)) / 2) / rate - down.delay, hz: shown, level })
      }
      if (at > 0) {
        buf.copyWithin(0, at, have)
        have -= at
        gone += at
      }
      return out
    },
  }
}

/** Everything heard in a whole recording. */
export function hearAll(samples: Float32Array, rate: number, tuning: Partial<PitchTuning> = {}): Heard[] {
  const t = pitchTracker(rate, tuning)
  const out: Heard[] = []
  const step = Math.round(rate / 10)
  for (let i = 0; i < samples.length; i += step) out.push(...t.push(samples.subarray(i, i + step)))
  return out
}

/** How far a note is from the wanted one in hundredths of a semitone, in whichever octave it was sung: -600 to 600. */
export function centsOff(hz: number, semitone: number): number {
  const c = (((69 + 12 * Math.log2(hz / 440) - semitone) * 100) % 1200 + 1200) % 1200
  return c > 600 ? c - 1200 : c
}
