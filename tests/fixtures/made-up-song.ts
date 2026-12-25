/**
 * Whole made-up songs for the checks: a guide singer whose every note is known, the full song with her in it, and
 * karaoke tracks of it made in different ways. The songs are invented, and nobody real sings. Everything comes
 * out at 16,000 samples a second, as the app's own worker hears it.
 */
import { fft, slower } from '../../src/model/dsp'
import type { LineSpan } from '../../src/model/tune'
import { backing, KIDS, perform, rng, speak, SR, voice, type SungNote, type TuneNote as Wanted, type Voice } from './made-up-singer'

export const RATE = 16000

export interface Song {
  /** The voice on its own. */
  voice: Float32Array
  /** The full song, both sides, starting `offset` seconds after the karaoke does. */
  mix: Float32Array[]
  /** The karaoke from the same recording. */
  music: Float32Array[]
  offset: number
  /** The voice in the full song and the music under it, before they were mixed (for making other karaoke tracks). */
  parts: { voice: Float32Array; music: Float32Array[] }
  lines: LineSpan[]
  /** What was really sung in each line, in the song's seconds: [start, length, semitone]. */
  truth: Record<string, [number, number, number][]>
}

const slow = (x: Float32Array): Float32Array => slower(SR, RATE).push(x)

/** The louder it gets, the more it is squeezed, as a finished song is. */
const finished = (sides: readonly Float32Array[], gain = 1): Float32Array[] => sides.map((x) => x.map((v) => Math.tanh(v * gain * 1.2) / 1.2))

/** Later by part of a sample too, and a little faster if asked: another file of the same recording. */
export function later(x: Float32Array, seconds: number, faster = 1): Float32Array {
  const out = new Float32Array(Math.round(x.length / faster + seconds * RATE))
  for (let i = 0; i < out.length; i++) {
    const p = (i - seconds * RATE) * faster
    const whole = Math.floor(p)
    const f = p - whole
    for (let k = -11; k <= 12; k++) {
      const d = f - k
      const v = x[whole + k]
      if (v) out[i] += v * (Math.abs(d) < 1e-9 ? 1 : (Math.sin(Math.PI * d) / (Math.PI * d)) * (0.5 + 0.5 * Math.cos((Math.PI * d) / 12.5)))
    }
  }
  return out
}

/** The same again a while later, softer: what most singers have on their voice. */
export function withEcho(x: Float32Array, delay: number, level: number): Float32Array {
  const out = x.slice()
  const d = Math.round(delay * RATE)
  for (let i = d; i < out.length; i++) out[i] += level * out[i - d]
  return out
}

/** The backing on its own, both sides. For another recording of the same song, another `seed` and a `root` a hair away: no two bands are in tune to the last bit. */
export function madeUpMusic(seed: number, seconds: number, root: number, bpm: number): Float32Array[] {
  const [a, b] = [backing(seconds, rng(seed), { bpm, root }), backing(seconds, rng(seed + 50), { bpm, root })].map(slow)
  return [a.map((v, i) => 0.5 * v + 0.2 * b[i]), b.map((v, i) => 0.5 * v + 0.2 * a[i])]
}

/**
 * A song of a few lines, each a handful of notes and a breath. `out` is how far the singer's tuning is from a
 * piano's, in semitones; `rapped` are the numbers of lines that are rapped.
 */
export function madeUpSong(seed: number, { lines = 6, bpm = 100, root = 55, out = 0, rapped = [] as number[], singer = {} as Partial<Voice> } = {}): Song {
  const r = rng(seed)
  const beat = 60 / bpm
  const scale = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16]
  const wanted: Wanted[] = []
  const spans: LineSpan[] = []
  const truth: Song['truth'] = {}
  const talk: SungNote[] = []
  let t = 1 + 4 * beat
  let step = 4
  for (let n = 0; n < lines; n++) {
    const id = `l${n}`
    const from = t
    const mine: Wanted[] = []
    while (t < from + 6 * beat) {
      step = Math.max(0, Math.min(9, step + (step > 7 ? -2 : step < 2 ? 2 : r.pick([-2, -1, 1, 2]))))
      const dur = r.pick([0.75, 1, 1, 1.5]) * beat
      mine.push({ t, dur, target: root + scale[step] })
      t += dur
    }
    t = from + 8 * beat
    if (rapped.includes(n)) talk.push(...speak(r, { from, to: t - beat / 2, rate: 5 }))
    else wanted.push(...mine)
    truth[id] = mine.map((x) => [x.t, x.dur, x.target])
    // Tapped by a person: a little off.
    spans.push({ id, from: from + r.range(-0.08, 0.1), to: 0 })
  }
  spans.forEach((l, i) => (l.to = spans[i + 1]?.from ?? t))
  const seconds = t + 1
  const guide: Voice = { ...KIDS[0], detune: 8, ...singer }
  const sung = perform(wanted, guide, r, { wrong: 0, lateMs: 12 }).map((n) => ({ ...n, m0: n.m0 + out, m1: n.m1 + out, level: Math.max(-7, n.level) }))
  const alone = slow(voice([...sung, ...talk].sort((a, b) => a.t - b.t), guide, r, seconds).pcm)
  const under = madeUpMusic(seed + 1, seconds, root, bpm)
  const loud = alone.map((v) => v * 1.6)
  const offset = 0.23417
  return {
    voice: alone,
    mix: finished(under.map((x) => x.map((v, i) => v + loud[i]))).map((x) => later(x, offset)),
    music: finished(under, 1.2),
    offset,
    parts: { voice: loud, music: under },
    lines: spans,
    truth,
  }
}

/** A karaoke made by a program that takes the voice out of the finished song: wherever the voice is stronger, the music goes with it. */
export function voiceTakenOut(song: Song): Float32Array[] {
  const size = 1024
  const look = Float64Array.from({ length: size }, (_, i) => Math.sin((Math.PI * (i + 0.5)) / size))
  return song.parts.music.map((under) => {
    const full = finished([under.map((v, i) => v + song.parts.voice[i])])[0]
    const out = new Float32Array(full.length)
    for (let s = 0; s + size <= full.length; s += size / 4) {
      const [f, v, m] = [full, song.parts.voice, under].map((x) => {
        const re = Float64Array.from({ length: size }, (_, i) => x[s + i] * look[i])
        const im = new Float64Array(size)
        fft(re, im)
        return { re, im }
      })
      for (let k = 0; k < size; k++) {
        const [a, b] = [v.re[k] ** 2 + v.im[k] ** 2, m.re[k] ** 2 + m.im[k] ** 2]
        const keep = Math.max(0.1, Math.sqrt(b / (a + b + 1e-12)))
        f.re[k] *= keep
        f.im[k] *= keep
      }
      fft(f.re, f.im, true)
      for (let i = 0; i < size; i++) out[s + i] += (f.re[i] * look[i]) / 2
    }
    return out
  })
}
