/**
 * Lining up two recordings of the same song by their sound (version 1.14): a video of her dancing with
 * her track playing in the room, and her track itself or her teacher's demo. Pure number crunching, the
 * same answer every time.
 *
 * How it listens: 50 times a second, in 20 bands from low to high, it notes how much louder each band
 * just got. A room, a phone's microphone and a voice on top change how loud things are, but the hits
 * still come at the same moments. Each band is levelled against its own neighbourhood, and the shorter
 * recording is slid along the longer one to where the most hits land together. It also tries the
 * slower practice speeds. When no place stands out it says so, and a tap lines it up instead.
 */
import { decimate, fft, makeFft } from './beat'

/** Steps a second. */
export const PRINT_FPS = 50
const BANDS = 20
const LOW_HZ = 90
const HIGH_HZ = 5000
/** Each band is levelled over about this long (seconds). */
const LEVEL_S = 1.5
/** A shorter recording than this can't be placed. */
export const MIN_CLIP_S = 4
/** At least this much of the shorter one must lie on the other (seconds, and as a share of it). */
const MIN_OVERLAP_S = 4
/** Less music than this is only sure when its section is known: a few bars sound like other bars. */
const SURE_FROM_S = 10
/** The song's first and last bars draw false places: this near either end, it takes a little more. */
const EDGE_S = 2.5
const SURE_AT_EDGE_S = 12
/** How far the best place must stand out from chance, and from the next best place. */
export const SURE_ABOVE = 10
const SURE_MARGIN = 1.15
/** Two places closer than this are the same place (seconds). */
const SAME_PLACE_S = 0.3
/** Quieter than this (RMS) is silence. */
const SILENCE = 1e-4
/** How far the shared beat is flattened: 0 not at all, 1 fully. */
const FLATTEN = 0.65
/** The speeds she practises at. */
export const PRACTICE_SPEEDS = [1, 0.75, 0.5] as const

export interface SoundPrint {
  /** Seconds. */
  length: number
  frames: number
  /** `BANDS` rows of `frames`, each levelled. */
  bands: Float32Array[]
  /** Nothing to hear in it. */
  silent: boolean
}

/** What the sound is like, 50 times a second. */
export function soundPrint(samples: Float32Array, sampleRate: number): SoundPrint {
  const { data, rate } = decimate(samples, sampleRate)
  const length = samples.length / sampleRate
  const frames = Math.floor(length * PRINT_FPS)
  const size = 2 ** Math.round(Math.log2(rate * 0.046))
  const half = size / 2
  const plan = makeFft(size)
  const win = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size))
  const binHz = rate / size
  const top = Math.min(HIGH_HZ, rate / 2 - binHz)
  const bandOf = new Int32Array(half).fill(-1)
  for (let k = 1; k < half; k++) {
    const hz = k * binHz
    if (hz >= LOW_HZ && hz < top) bandOf[k] = Math.min(BANDS - 1, Math.floor((BANDS * Math.log(hz / LOW_HZ)) / Math.log(top / LOW_HZ)))
  }
  const energy = Array.from({ length: BANDS }, () => new Float32Array(frames))
  const re = new Float64Array(size)
  const im = new Float64Array(size)
  for (let f = 0; f < frames; f++) {
    const start = Math.round((f * rate) / PRINT_FPS) - half
    for (let i = 0; i < size; i++) {
      const j = start + i
      re[i] = j >= 0 && j < data.length ? data[j] * win[i] : 0
      im[i] = 0
    }
    fft(plan, re, im)
    for (let k = 1; k < half; k++) if (bandOf[k] >= 0) energy[bandOf[k]][f] += re[k] * re[k] + im[k] * im[k]
  }
  let loud = 0
  for (let i = 0; i < data.length; i++) loud += data[i] * data[i]
  return { length, frames, bands: energy.map(rises), silent: !(Math.sqrt(loud / Math.max(1, data.length)) > SILENCE) }
}

/** How much louder a band just got, levelled so that quiet and loud passages count alike. */
function rises(e: Float32Array): Float32Array {
  const n = e.length
  let mean = 0
  for (let i = 0; i < n; i++) mean += e[i] / Math.max(1, n)
  const floor = mean * 0.02 + 1e-12
  const log = Float32Array.from(e, (v) => Math.log(v + floor))
  const up = new Float32Array(n)
  for (let i = 2; i < n; i++) up[i] = Math.max(0, log[i] - (log[i - 1] + log[i - 2]) / 2)
  // Take away the running mean and divide by the running spread.
  const r = Math.round((LEVEL_S * PRINT_FPS) / 2)
  const sum = new Float64Array(n + 1)
  const sq = new Float64Array(n + 1)
  for (let i = 0; i < n; i++) {
    sum[i + 1] = sum[i] + up[i]
    sq[i + 1] = sq[i] + up[i] * up[i]
  }
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - r)
    const b = Math.min(n, i + r + 1)
    const m = (sum[b] - sum[a]) / (b - a)
    const v = (sq[b] - sq[a]) / (b - a) - m * m
    out[i] = Math.min(4, (up[i] - m) / Math.sqrt(Math.max(0, v) + 0.0025))
  }
  return out
}

/** A print of the same music played at `speed` (0.5: twice as long), as if it had been at full speed. */
function atFullSpeed(p: SoundPrint, speed: number): SoundPrint {
  if (speed === 1) return p
  const frames = Math.floor(p.frames * speed)
  const bands = p.bands.map((b) => {
    const out = new Float32Array(frames)
    for (let i = 0; i < frames; i++) {
      // The strongest moment in the stretch this step covers, so a hit is never stepped over.
      const from = Math.floor(i / speed)
      const to = Math.max(from + 1, Math.floor((i + 1) / speed))
      let v = -Infinity
      for (let j = from; j < to && j < b.length; j++) v = Math.max(v, b[j])
      out[i] = Number.isFinite(v) ? v : 0
    }
    return out
  })
  return { length: p.length * speed, frames, bands, silent: p.silent }
}

/** How well `clip` fits `song` at every shift: out[i] is clip step 0 on song step i − clip.frames. */
function slide(song: SoundPrint, clip: SoundPrint): { score: Float64Array; zero: number } {
  let n = 1
  while (n < song.frames + clip.frames) n <<= 1
  const plan = makeFft(n)
  const total = new Float64Array(n)
  for (let b = 0; b < BANDS; b++) {
    const s = song.bands[b]
    const c = clip.bands[b]
    // Two real signals in one transform: song in the real part, clip (at the far end, reversed) in the other.
    const re = new Float64Array(n)
    const im = new Float64Array(n)
    for (let i = 0; i < song.frames; i++) re[i] = s[i]
    for (let i = 0; i < clip.frames; i++) im[clip.frames - 1 - i] = c[i]
    fft(plan, re, im)
    // Song × clip from the packed transform, then back (a forward transform of the conjugate).
    const pr = new Float64Array(n)
    const pi = new Float64Array(n)
    for (let k = 0; k < n; k++) {
      const m = (n - k) % n
      const ar = (re[k] + re[m]) / 2
      const ai = (im[k] - im[m]) / 2
      const br = (im[k] + im[m]) / 2
      const bi = (re[m] - re[k]) / 2
      pr[k] = ar * br - ai * bi
      pi[k] = -(ar * bi + ai * br)
    }
    // The beat that every bar shares is strong at a few rates; flatten those, so what differs decides.
    for (let k = 0; k < n; k++) {
      const w = (Math.hypot(pr[k], pi[k]) + 1e-9) ** -FLATTEN
      pr[k] *= w
      pi[k] *= w
    }
    fft(plan, pr, pi)
    for (let k = 0; k < n; k++) total[k] += pr[k]
  }
  // Not divided by the overlap: a place where only part of the clip lies on the song has to earn it.
  const zero = clip.frames - 1
  const score = total.slice(0, song.frames + clip.frames - 1)
  return { score, zero }
}

export interface Place {
  /** The song's time (seconds) at the clip's own time 0: below 0 when the clip starts before the music. */
  at: number
  /** The speed the music was playing at in the clip. */
  speed: number
  /** The place stands out clearly; otherwise it is only the best of a poor lot. */
  sure: boolean
  /** How far it stands out from chance. */
  strength: number
}

export interface PlaceOptions {
  speeds?: readonly number[]
  /** Only look where the clip covers part of this stretch of the song (the section it is of). */
  within?: { start: number; end: number } | null
}

/** Where `clip` sits on `song`, or null when either is too short or silent. */
export function placeBySound(song: SoundPrint, clip: SoundPrint, opts: PlaceOptions = {}): Place | null {
  if (song.silent || clip.silent) return null
  let best: (Place & { score: number }) | null = null
  for (const speed of opts.speeds ?? PRACTICE_SPEEDS) {
    const c = atFullSpeed(clip, speed)
    if (c.length < MIN_CLIP_S * Math.min(1, speed) || song.length < MIN_CLIP_S) continue
    const { score, zero } = slide(song, c)
    // Talking first, or running on after the song, is fine: what lies on the song has to earn it (see slide).
    const need = Math.min(MIN_OVERLAP_S, c.length, song.length) * PRINT_FPS - 1
    const ok = (k: number): boolean => {
      const shift = k - zero
      const from = Math.max(0, shift)
      const to = Math.min(song.frames, shift + c.frames)
      if (to - from < need) return false
      if (!opts.within) return true
      const a = Math.max(from / PRINT_FPS, opts.within.start)
      const b = Math.min(to / PRINT_FPS, opts.within.end)
      return b - a >= 0.5 * Math.min(c.length, opts.within.end - opts.within.start)
    }
    // Chance: how the score spreads over every shift.
    let sum = 0
    let sq = 0
    let m = 0
    let top = -1
    for (let k = 0; k < score.length; k++) {
      const shift = k - zero
      if (Math.min(song.frames, shift + c.frames) - Math.max(0, shift) < need) continue
      sum += score[k]
      sq += score[k] * score[k]
      m++
      if (ok(k) && (top < 0 || score[k] > score[top])) top = k
    }
    if (top < 0 || m < 10) continue
    const mean = sum / m
    const spread = Math.sqrt(Math.max(1e-12, sq / m - mean * mean))
    let second = -Infinity
    const near = SAME_PLACE_S * PRINT_FPS
    for (let k = 0; k < score.length; k++) if (Math.abs(k - top) > near && ok(k) && score[k] > second) second = score[k]
    const strength = (score[top] - mean) / spread
    const margin = second > mean ? (score[top] - mean) / (second - mean) : Infinity
    // Between two steps: where a curve through the three best meets its top.
    const [l, t, r] = [score[top - 1] ?? 0, score[top], score[top + 1] ?? 0]
    const bend = l - 2 * t + r
    const part = bend < 0 ? Math.max(-0.5, Math.min(0.5, (l - r) / (2 * bend))) : 0
    const edge = Math.abs(top - zero) < EDGE_S * PRINT_FPS || Math.abs(top - zero + c.frames - song.frames) < EDGE_S * PRINT_FPS
    const found = { at: (top - zero + part) / PRINT_FPS, speed, strength, sure: strength >= SURE_ABOVE && margin >= SURE_MARGIN && (!!opts.within || c.length >= (edge ? SURE_AT_EDGE_S : SURE_FROM_S) - 0.05), score: score[top], margin }
    if (!best || Number(found.sure) - Number(best.sure) > 0 || (found.sure === best.sure && found.strength > best.strength)) best = found
  }
  return best
}
