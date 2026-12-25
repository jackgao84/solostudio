/**
 * Made-up lines sung back with no music, for the checks of what the app says about her singing (never a real
 * person, song or tune). Two kinds of made-up voice: the one in made-up-singer.ts, and a second one built in
 * another way (puffs of air through a mouth's hollows). Every line comes with what was really sung, so what the
 * app says can be held against it.
 */
import type { TuneNote } from '../../src/storage/schema'
import { biquad, convolve, filter, median, rms } from '../../src/model/dsp'
import { centsOff, hearAll, type Heard } from '../../src/model/pitch'
import { KIDS, SR, breaths, hz, perform, rng, roomIR, roomNoise, speak, voice, type Rng, type SungNote } from './made-up-singer'

const SCALE = [0, 2, 4, 5, 7, 9, 11]

/** One line of an invented song: over a quarter of its notes are the same as the one before, and it may have a short rest. */
export function madeUpLine(r: Rng, count = 5 + Math.floor(r() * 8)): TuneNote[] {
  const beat = 60 / r.range(85, 130)
  const root = r.pick([57, 59, 60, 62])
  const note = (d: number) => root + 12 * Math.floor(d / 7) + SCALE[d % 7]
  const out: TuneNote[] = []
  let d = 4 + Math.floor(r() * 5)
  let t = 0
  for (let i = 0; i < count; i++) {
    const long = (i === count - 1 ? r.pick([1.5, 2]) : r.pick([0.5, 0.5, 0.5, 0.5, 1, 1, 1, 1.5])) * beat
    if (i) d = Math.max(0, Math.min(12, d + (r() < 0.28 ? 0 : r.pick([-3, -2, -1, -1, -1, 1, 1, 1, 2, 2, 4]))))
    if (i && r() < 0.08) t += 0.5 * beat
    out.push([t, long, note(d)])
    t += long
  }
  return out
}

export interface How {
  /** Which voice: 0 to 3 are the first kind's four, 'other' is the second kind. */
  voice: 0 | 1 | 2 | 3 | 'other'
  /** The share of notes sung well off (a semitone to three). */
  wrong?: number
  /** How unevenly she hits the rest, against that voice's usual (1). */
  uneven?: number
  /** Seconds she waits before she starts. */
  late?: number
  /** How much slower (over 1) or faster she sings than the tune. */
  slow?: number
  /** She stops for this many seconds somewhere inside. */
  pause?: number
  /** One note is held much too long. */
  held?: boolean
  /** One note is left out; the gap closes, or stays. */
  leftOut?: 'closed' | 'open'
  /** Semitones the whole line sits away from the tune. */
  key?: number
  /** She sings this other tune instead. */
  instead?: readonly TuneNote[]
  /** These notes (by number) are this many semitones off, and no others but by `wrong`. */
  off?: Record<number, number>
  /** A closed mouth: a hum instead of words. */
  hum?: boolean
}

export interface Take {
  notes: readonly TuneNote[]
  heard: Heard[]
  /** For every note of the tune: when it was sung and how far off it was (hundredths of a semitone, any octave); null: left out. */
  truth: ({ from: number; to: number; off: number } | null)[]
}

/** Four rooms, a little echo in each. */
const rooms = [1, 2, 3, 4].map((seed) => roomIR(rng(seed), { delay: 0.0015, tail: 0.25, len: 0.2 }))

/** What the app hears: a voice at an ordinary loudness, in a room with its own noise, through the app's own ears. */
function heardIn(pcm: Float32Array, rate: number, f0: Float32Array, seed: number): Heard[] {
  let power = 0
  let count = 0
  for (let i = 0; i < pcm.length; i++) {
    if (!(f0[Math.floor((i * 1000) / rate)] > 0)) continue
    power += pcm[i] * pcm[i]
    count++
  }
  const loud = 0.1 / Math.sqrt(power / Math.max(1, count) || 1)
  const wet = convolve(pcm, rooms[seed % 4])
  const noise = roomNoise(wet.length, rng(seed + 6), 0.0008)
  for (let i = 0; i < wet.length; i++) wet[i] = wet[i] * loud + noise[i]
  return hearAll(wet, rate)
}

/** A child sings a line back: the tune has stopped, there is half a second of quiet, then she sings as `how` says. */
export function singBack(notes: readonly TuneNote[], seed: number, how: How): Take {
  const r = rng(seed)
  const src = how.instead ?? notes
  const kid = how.voice === 'other' ? { ...KIDS[0], detune: 25 } : KIDS[how.voice]
  const sung = perform(src.map(([t, dur, target]) => ({ t, dur, target })), { ...kid, detune: kid.detune * (how.uneven ?? 1) }, r, { wrong: how.wrong ?? 0, lateMs: 45 })
  const slow = how.slow ?? 1
  const pick = () => Math.floor(r() * src.length)
  const [pauseAt, heldAt, outAt] = [1 + Math.floor(r() * (src.length - 1)), pick(), pick()]
  let add = 0.5 + (how.late ?? 0)
  const perf: (SungNote & { i: number })[] = []
  sung.forEach((p, i) => {
    if (how.pause && i === pauseAt) add += how.pause
    if (how.leftOut && i === outAt) {
      if (how.leftOut === 'closed') add -= src[i][1] * slow
      return
    }
    const by = (how.key ?? 0) + (how.off?.[i] ?? 0)
    const more = how.held && i === heldAt ? src[i][1] * slow * r.range(0.5, 1) : 0
    perf.push({ ...p, i, t: p.t * slow + add, dur: Math.max(0.1, p.dur * slow) + more, m0: p.m0 + by, m1: p.m1 + by, ...(how.hum ? { cons: 'n', vowel: 'n' } : {}) })
    add += more
  })
  const seconds = Math.max(1, ...perf.map((p) => p.t + p.dur)) + 1.7
  const other = how.voice === 'other'
  const rate = other ? 24000 : SR
  const made = other ? secondVoice(perf, seconds, rate, seed + 1) : voice(perf, kid, rng(seed + 1), seconds)
  const f0 = (t: number) => made.f0[Math.round(t * 1000)] ?? 0
  const heard = heardIn(made.pcm, rate, made.f0, seed)
  const truth = notes.map((n, i) => {
    const p = how.instead ? undefined : perf.find((x) => x.i === i)
    if (!p) return null
    const f: number[] = []
    for (let t = p.t + p.dur * 0.3; t < p.t + p.dur * 0.85; t += 0.002) if (f0(t) > 0) f.push(f0(t))
    return f.length > 10 ? { from: p.t, to: p.t + p.dur, off: centsOff(median(f), n[2]) } : null
  })
  return { notes, heard, truth }
}

/** Talking (or rapping, when quick) for as long as a line might take. */
export function talking(seed: number, seconds: number, how: { rate?: number; spread?: number; slide?: number; voice?: number } = {}): Heard[] {
  const r = rng(seed)
  const kid = KIDS[how.voice ?? seed % 4]
  const v = voice(speak(r, { from: 0.7, to: seconds, rate: how.rate ?? 4.2, mean: r.range(230, 320), spread: how.spread, slide: how.slide }), kid, rng(seed + 1), seconds + 1)
  return heardIn(v.pcm, SR, v.f0, seed)
}

/** Humming to herself: one long note that wanders a little, or a few long ones that belong to no tune. */
export function humming(seed: number, seconds: number, notes = 1): Heard[] {
  const r = rng(seed)
  const each = (seconds - 0.7) / notes
  let m = r.range(57, 70)
  const perf: SungNote[] = Array.from({ length: notes }, (_, i) => {
    if (i) m += r.pick([-4, -3, -2.5, -1.5, 1.5, 2.5, 3, 4])
    return { t: 0.7 + i * each, dur: each * 0.96, target: NaN, m0: m, m1: m + r.gauss() * 0.4, cons: 'n', vowel: 'n', legato: i > 0, scoop: 60, scoopT: 0.1, vib: 0, vibRate: 5, fall: 0, level: -3, rough: 0 }
  })
  const v = voice(perf, KIDS[seed % 4], rng(seed + 1), seconds + 1)
  return heardIn(v.pcm, SR, v.f0, seed)
}

/** Nobody sings: a room with its hum and a few bumps, and a child breathing. */
export function onlyTheRoom(seed: number, seconds: number): Heard[] {
  const r = rng(seed)
  const x = roomNoise(Math.round(seconds * SR), r, 0.0025, 3)
  breaths(x, [0.8, 2.6, 4.4], r, 0.12)
  return hearAll(x, SR)
}

// The hollows of a child's mouth for a few vowels (Hz).
const HOLLOWS: Record<string, number[]> = { a: [1030, 1370, 3170], i: [370, 3200, 3730], u: [430, 1170, 3260], e: [690, 2610, 3570], o: [600, 1060, 3180], y: [850, 1590, 3360], n: [380, 1400, 2900] }

/** The second kind of voice: puffs of air, softened, through three hollows that move from vowel to vowel. Its notes wander on their own. */
function secondVoice(perf: readonly SungNote[], seconds: number, rate: number, seed: number): { pcm: Float32Array; f0: Float32Array } {
  const r = rng(seed)
  const n = Math.round(seconds * rate)
  const air = new Float32Array(n)
  const hiss = new Float32Array(n)
  const f0 = new Float32Array(Math.round(seconds * 1000) + 2)
  const shape = HOLLOWS.a.map(() => new Float32Array(n))
  let was = HOLLOWS.a
  let phase = 0
  let uneven = 0
  let wander = 0
  for (const p of perf) {
    const from = Math.round(p.t * rate)
    const long = Math.round(p.dur * rate)
    const own = 10 ** (p.level / 40)
    const now = HOLLOWS[p.vowel]
    const nose = p.cons === 'n'
    if (p.cons === 's' || p.cons === 't' || p.cons === 'k') {
      const len = Math.round((p.cons === 's' ? 0.1 : 0.03) * rate)
      for (let i = 0; i < len; i++) if (from - len + i >= 0) hiss[from - len + i] += (r() * 2 - 1) * own * Math.min(1, i / 300, (len - i) / 300)
    }
    const slide = r() < 0.6 ? -r.range(20, 140) : r.range(0, 40)
    const settle = r.range(0.05, 0.09)
    const sway = p.dur > 0.5 ? 35 * r.range(0.5, 1.5) : 0
    const swaying = r.range(5, 6.3)
    for (let k = 0; k < long && from + k < n; k++) {
      if (from + k < 0) continue
      const t = k / rate
      if (k % 48 === 0) wander += -wander * 0.0016 + r.gauss() * 0.8
      const cents = slide * Math.exp(-t / settle) + sway * Math.min(1, Math.max(0, (t - 0.25) / 0.2)) * Math.sin(2 * Math.PI * swaying * t) + wander
      const f = hz(p.m0 + (p.m1 - p.m0) * (k / long)) * 2 ** (cents / 1200)
      f0[Math.floor(((from + k) * 1000) / rate)] = f
      phase += (f * (1 + uneven)) / rate
      if (phase >= 1) {
        phase -= 1
        uneven = r.gauss() * 0.004
      }
      const u = phase / 0.62
      const level = own * Math.min(1, k / ((nose ? 0.09 : 0.03) * rate)) * Math.min(1, (long - k) / (0.05 * rate)) * (1 - 0.25 * (k / long))
      air[from + k] = ((u < 1 ? 2 * u - 3 * u * u : 0) + (r() * 2 - 1) * 0.08) * level
      const m = Math.min(1, t / (nose ? 0.08 : 0.05))
      for (let q = 0; q < 3; q++) shape[q][from + k] = (nose && t < 0.05 ? HOLLOWS.n[q] : was[q]) * (1 - m) + now[q] * m
    }
    was = now
  }
  let y: Float32Array = filter(air, [biquad('low', rate, 2600, 0.5)])
  ;[110, 140, 220].forEach((wide, q) => {
    y = through(y, shape[q], wide, rate)
  })
  const size = rms(y) || 1
  const s = filter(hiss, [biquad('high', rate, 3500, 0.7)])
  const pcm = Float32Array.from(y, (v, i) => v / size + s[i] * 0.6)
  return { pcm, f0 }
}

/** Sound through one hollow whose pitch moves. */
function through(x: Float32Array, at: Float32Array, wide: number, rate: number): Float32Array {
  const out = new Float32Array(x.length)
  const keep = Math.exp((-Math.PI * wide) / rate)
  let [a, b, y1, y2] = [0, 0, 0, 0]
  const c = -keep * keep
  for (let i = 0; i < x.length; i++) {
    if (i % 64 === 0) {
      b = 2 * keep * Math.cos((2 * Math.PI * (at[i] || 1000)) / rate)
      a = 1 - b - c
    }
    const y = a * x[i] + b * y1 + c * y2
    y2 = y1
    y1 = y
    out[i] = y
  }
  return out
}
