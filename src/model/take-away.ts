/**
 * The singer's voice out of a full song (version 1.16): when her karaoke track is from the same recording, the
 * song less the karaoke is the voice. Pure, so the checks can hold it against made-up songs.
 *
 * It lines the two files up to a part of a sample, turns each band of the karaoke up or down as it is in the
 * song, takes it away, and then takes off the echo most singers have on them. What matters as much is knowing
 * when it didn't work: another recording, a file with a bar cut out, a file that isn't a voice at all. So it
 * says, all the way through, how far the two files go the same way and how quiet it gets between phrases, and
 * a line counts only where both are good.
 */
import { convolve, fft, median, pow2, quantile, rms } from './dsp'
import { hearAll } from './pitch'
import { LOW_VOICE, tunesOf, type LineFound, type LineSpan } from './tune'

export const AWAY = {
  /** The song may be this far either side of where the guide's own line-up put it (seconds). */
  search: 1,
  /** The pitches the two are compared by (Hz). */
  low: 80,
  high: 6000,
  /** Pieces this long are looked for first, then shorter ones close by, to a part of a sample (seconds). */
  coarse: 5,
  fine: 3,
  close: 0.01,
  /** A place this many times clearer than the rest is believed. */
  sharp: 4,
  /** It works in pieces this long, each with some more either side (seconds). */
  piece: 20,
  pad: 2,
  /** About how long one look is (seconds), and how many bands it is cut into. */
  look: 0.07,
  bands: 22,
  /** How loud each band is in the song is worked out over this long either side (seconds), going over it twice. */
  slow: 1.5,
  rounds: 2,
  /** Where the song is this far (in power) from the karaoke, somebody is singing: that counts for little. */
  singing: 0.25,
  /** How loud all of it is, over this many looks either side. */
  quick: 2,
  /** What is left at less than this share of the karaoke there is only karaoke. */
  crumbs: 0.12,
}

/** When what is left can be trusted to be the voice. */
export const TRUST = {
  /** The two files go the same way at least this much in every half second of a line: by chance it is under 0.08, and under a loud voice nearly always over 0.2. */
  same: 0.1,
  /** At its quietest near a line (between phrases), no more than this is left of the song (dB). */
  left: -15,
  /** Near: this long either side (seconds), and the quietest share of it. */
  near: 10,
  quietest: 0.05,
  /** A voice on its own is nearly silent for at least this share of a song, unless it rings on in a big hall or something plays under it; a song with its music almost never is. */
  silent: 0.15,
  /** An echo this loud against the voice (about -7 dB) can't be taken off well enough: too many wrong notes stay, and none would look unsure. */
  echo: 0.42,
  /** Where only the voice is left, the karaoke still follows the song this closely: a program took the voice out of the song to make it. */
  remover: 0.52,
}

const mono = (x: readonly Float32Array[]): Float32Array => (x.length === 1 ? x[0] : x[0].map((v, i) => (v + x[1][i]) / 2))
/** The nearest power of two, for looks: the same length in seconds, or nearly, at 44.1 and at 48 thousand. */
const near2 = (n: number): number => 2 ** Math.round(Math.log2(n))

// ---- Where the song is against the karaoke -------------------------------------------------------

/** song[i + shift + slope * i] is karaoke[i], in samples. */
interface Lined {
  shift: number
  slope: number
}
interface Place {
  /** The middle of the piece, and how far on it is in the song (samples). */
  t: number
  lag: number
  /** How much it stands out from everywhere else. */
  sharp: number
}

/** How well `a` fits into `b` at each place. Every pitch counts the same, so no one loud note decides. */
function fits(a: Float32Array, b: Float32Array, rate: number): Float64Array {
  const n = pow2(b.length + 1)
  // Two real sounds go through one transform, one as each part.
  const re = new Float64Array(n)
  const im = new Float64Array(n)
  for (let i = 0; i < a.length; i++) re[i] = a[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / a.length))
  im.set(b)
  fft(re, im)
  const cr = new Float64Array(n)
  const ci = new Float64Array(n)
  for (let k = 0; k < n; k++) {
    const hz = (Math.min(k, n - k) * rate) / n
    if (hz < AWAY.low || hz > AWAY.high) continue
    const m = (n - k) % n
    const ar = re[k] + re[m]
    const ai = im[k] - im[m]
    const br = im[k] + im[m]
    const bi = re[m] - re[k]
    const r = br * ar + bi * ai
    const q = bi * ar - br * ai
    const size = Math.hypot(r, q) + 1e-12
    cr[k] = r / size
    ci[k] = q / size
  }
  fft(cr, ci, true)
  return cr.subarray(0, b.length - a.length + 1)
}

/** The best place, read between the samples. */
function best(c: Float64Array): { at: number; sharp: number } {
  let top = 0
  let sum = 0
  for (let i = 0; i < c.length; i++) {
    if (c[i] > c[top]) top = i
    sum += Math.abs(c[i])
  }
  const before = c[top - 1] ?? 0
  const after = c[top + 1] ?? 0
  const bend = before - 2 * c[top] + after
  const off = bend < 0 ? Math.max(-0.5, Math.min(0.5, (before - after) / (2 * bend))) : 0
  return { at: top + off, sharp: c[top] / (sum / c.length + 1e-12) }
}

/** Where each piece of the karaoke is in the song, looked for `close` samples either side of where it ought to be. */
function places(music: Float32Array, song: Float32Array, rate: number, piece: number, step: number, close: number, ought: (i: number) => number): Place[] {
  const w = Math.round(piece * rate)
  const out: Place[] = []
  for (let s = 0; s + w <= music.length; s += Math.round(step * rate)) {
    if (rms(music, s, s + w) < 1e-4) continue
    const from = s + Math.round(ought(s + w / 2)) - close
    const part = new Float32Array(w + 2 * close)
    for (let i = Math.max(0, -from); i < part.length && from + i < song.length; i++) part[i] = song[from + i]
    const p = best(fits(music.subarray(s, s + w), part, rate))
    out.push({ t: s + w / 2, lag: from - s + p.at, sharp: p.sharp })
  }
  return out
}

/** The straight line most places lie on: other places are a chorus that sounds the same, or a cut. */
function commonLine(points: readonly Place[], near: number): Lined {
  let most = { n: 0, off: 0, shift: 0, slope: 0 }
  for (let i = 0; i < points.length; i++)
    for (let j = i; j < points.length; j++) {
      const slope = i === j ? 0 : (points[j].lag - points[i].lag) / (points[j].t - points[i].t)
      if (Math.abs(slope) > 0.012) continue
      const shift = points[i].lag - slope * points[i].t
      const away = points.map((p) => Math.abs(p.lag - slope * p.t - shift)).filter((d) => d <= near)
      const off = away.reduce((a, d) => a + d, 0)
      if (away.length > most.n || (away.length === most.n && off < most.off)) most = { n: away.length, off, shift, slope }
    }
  return most
}

/** The line through the middle of them all. */
function middleLine(points: readonly Place[]): Lined {
  const clear = points.filter((p) => p.sharp > AWAY.sharp)
  const use = clear.length >= 3 ? clear : points
  if (!use.length) return { shift: 0, slope: 0 }
  const slopes = use.flatMap((p, i) => use.slice(i + 1).map((q) => (q.lag - p.lag) / (q.t - p.t)))
  const slope = slopes.length ? median(slopes) : 0
  return { slope, shift: median(use.map((p) => p.lag - slope * p.t)) }
}

/** `length` samples of x, each read at its own place, between the samples if need be. */
function readAt(x: Float32Array, place: (i: number) => number, length: number): Float32Array {
  const out = new Float32Array(length)
  const reach = 16
  for (let i = 0; i < length; i++) {
    const p = place(i)
    const whole = Math.floor(p)
    const f = p - whole
    if (whole < -reach || whole > x.length + reach) continue
    if (f < 1e-6) {
      out[i] = x[whole] ?? 0
      continue
    }
    const s = Math.sin(Math.PI * f) / Math.PI
    let sum = 0
    for (let k = Math.max(1 - reach, -whole); k <= reach && whole + k < x.length; k++) {
      const d = f - k
      sum += ((x[whole + k] * (k & 1 ? -s : s)) / d) * (0.5 + 0.5 * Math.cos((Math.PI * d) / reach))
    }
    out[i] = sum
  }
  return out
}

function lineUp(music: Float32Array, song: Float32Array, rate: number, offset: number): Lined {
  const step = Math.max(2.5, (music.length / rate - AWAY.coarse) / 24)
  const rough = commonLine(places(music, song, rate, AWAY.coarse, step, Math.round(AWAY.search * rate), () => offset * rate), 0.0002 * rate)
  const close = Math.round(AWAY.close * rate)
  const l = middleLine(places(music, song, rate, AWAY.fine, AWAY.fine / 2, close, (i) => rough.shift + rough.slope * i))
  if (Math.abs(l.slope) < 4e-4) return l
  // One file runs a little faster, and a piece smears: straighten the song, then look again.
  const straight = readAt(song, (i) => i + l.slope * i + l.shift, music.length)
  const more = middleLine(places(music, straight, rate, AWAY.fine, AWAY.fine / 2, close, () => 0))
  return { shift: l.shift + more.shift * (1 + l.slope), slope: l.slope + more.slope * (1 + l.slope) }
}

// ---- Taking it away ------------------------------------------------------------------------------

/** What a sound is made of, look by look: `bins` numbers for each. Look f has its middle at sample f * size / 4. */
interface Looks {
  re: Float32Array
  im: Float32Array
}

function looksAt(x: Float32Array, size: number, count: number): Looks {
  const bins = size / 2
  const re = new Float32Array(count * bins)
  const im = new Float32Array(count * bins)
  const a = new Float64Array(size)
  const b = new Float64Array(size)
  for (let f = 0; f < count; f++) {
    const s = ((f - 2) * size) / 4
    b.fill(0)
    for (let i = 0; i < size; i++) a[i] = (x[s + i] ?? 0) * Math.sin((Math.PI * (i + 0.5)) / size)
    fft(a, b)
    re.set(a.subarray(0, bins), f * bins)
    im.set(b.subarray(0, bins), f * bins)
  }
  return { re, im }
}

/** Sums over the looks `w` either side of each one. */
function around(x: Float64Array, w: number): Float64Array {
  const sum = new Float64Array(x.length + 1)
  for (let i = 0; i < x.length; i++) sum[i + 1] = sum[i] + x[i]
  return x.map((_, i) => sum[Math.min(x.length, i + w + 1)] - sum[Math.max(0, i - w)])
}

/** How loud a band (from bin `lo` to `hi`) of the karaoke usually is in the song: the middle of what each place says. */
function usualGain(s: Looks, m: Looks, lo: number, hi: number, count: number, bins: number): number {
  const said: number[] = []
  const width = hi - lo
  const step = Math.max(1, Math.floor((count * width) / 3000))
  for (let i = 0; i < count * width; i += step) {
    const k = Math.floor(i / width) * bins + lo + (i % width)
    const power = m.re[k] ** 2 + m.im[k] ** 2
    if (power > 1e-9) said.push((s.re[k] * m.re[k] + s.im[k] * m.im[k]) / power)
  }
  return said.length ? Math.max(0.01, median(said)) : 1
}

/** Turns one band of the karaoke up or down (and a little on or back) to what it is in the song around then. */
function matchBand(s: Looks, m: Looks, lo: number, hi: number, count: number, bins: number, slow: number): void {
  let gr = new Float64Array(count).fill(usualGain(s, m, lo, hi, count, bins))
  let gi = new Float64Array(count)
  for (let round = 0; round < AWAY.rounds; round++) {
    const along = new Float64Array(count)
    const across = new Float64Array(count)
    const power = new Float64Array(count)
    for (let f = 0; f < count; f++) {
      const near = AWAY.singing * (gr[f] ** 2 + gi[f] ** 2)
      for (let k = f * bins + lo; k < f * bins + hi; k++) {
        const [a, b, x, y] = [s.re[k], s.im[k], m.re[k], m.im[k]]
        const p = x * x + y * y
        if (!p) continue
        const left = (a - x * gr[f] + y * gi[f]) ** 2 + (b - x * gi[f] - y * gr[f]) ** 2
        const w = (near * p) / (near * p + left + 1e-15)
        along[f] += w * (a * x + b * y)
        across[f] += w * (b * x - a * y)
        power[f] += w * p
      }
    }
    const all = around(power, slow)
    gr = around(along, slow).map((v, f) => v / (all[f] + 1e-12))
    gi = around(across, slow).map((v, f) => v / (all[f] + 1e-12))
  }
  for (let f = 0; f < count; f++)
    for (let k = f * bins + lo; k < f * bins + hi; k++) {
      const [x, y] = [m.re[k], m.im[k]]
      m.re[k] = x * gr[f] - y * gi[f]
      m.im[k] = x * gi[f] + y * gr[f]
    }
}

interface Less {
  voice: Float32Array
  /** Samples from one look to the next. */
  hop: number
  /** For each look: how far the two go the same way, pitch by pitch (1 always, 0 by chance). */
  same: Float64Array
  /** Of the places that are nearly all voice: how many, and how far the karaoke goes the voice's way there, added up. */
  voiced: number
  follows: number
}

/** A piece of the song less the same piece of the karaoke, the two in step. */
function lessMusic(song: readonly Float32Array[], music: readonly Float32Array[], rate: number): Less {
  const n = music[0].length
  const size = near2(AWAY.look * rate)
  const bins = size / 2
  const count = Math.floor((n * 4) / size) + 4
  const S = song.map((c) => looksAt(c, size, count))
  const M = music.map((c) => looksAt(c, size, count))
  const first = Math.ceil((AWAY.low * size) / rate)
  const last = Math.min(bins, Math.floor((AWAY.high * size) / rate))
  const same = new Float64Array(count)
  const eachPlace = (each: (f: number, k: number, s: Looks, m: Looks) => void) => {
    S.forEach((s, c) => {
      for (let f = 0; f < count; f++) for (let k = f * bins + first; k < f * bins + last; k++) each(f, k, s, M[c])
    })
  }
  eachPlace((f, k, s, m) => {
    const loud = Math.hypot(s.re[k], s.im[k]) * Math.hypot(m.re[k], m.im[k])
    if (loud > 1e-9) same[f] += (s.re[k] * m.re[k] + s.im[k] * m.im[k]) / loud / S.length / (last - first)
  })
  const slow = Math.round((AWAY.slow * rate * 4) / size)
  for (let b = 0, lo = 0; b < AWAY.bands; b++) {
    const hi = Math.min(bins, Math.max(lo + 2, Math.round(4 * (bins / 4) ** ((b + 1) / AWAY.bands))))
    S.forEach((s, c) => matchBand(s, M[c], lo, hi, count, bins, slow))
    lo = hi
  }
  let voiced = 0
  let follows = 0
  eachPlace((_, k, s, m) => {
    const loud = Math.hypot(s.re[k], s.im[k])
    const soft = Math.hypot(m.re[k], m.im[k])
    if (loud < 3 * soft || soft < 1e-4) return
    voiced++
    follows += (s.re[k] * m.re[k] + s.im[k] * m.im[k]) / (loud * soft)
  })
  // Then all of it together, quickly: a finished song is squeezed as it gets loud, and the voice does the squeezing.
  const both = new Float64Array(count)
  const own = new Float64Array(count)
  eachPlace((f, k, s, m) => {
    const w = Math.sqrt(k - f * bins)
    both[f] += w * (s.re[k] * m.re[k] + s.im[k] * m.im[k])
    own[f] += w * (m.re[k] ** 2 + m.im[k] ** 2)
  })
  const [near, power] = [around(both, AWAY.quick), around(own, AWAY.quick)]
  const voice = new Float32Array(n)
  const re = new Float64Array(size)
  const im = new Float64Array(size)
  for (let f = 0; f < count; f++) {
    const g = power[f] > 1e-7 ? Math.max(0.2, Math.min(2, near[f] / power[f])) : 1
    re.fill(0)
    im.fill(0)
    for (let k = 1; k < bins; k++) {
      const i = f * bins + k
      let r = 0
      let q = 0
      let gone = 0
      S.forEach((s, c) => {
        r += (s.re[i] - g * M[c].re[i]) / S.length
        q += (s.im[i] - g * M[c].im[i]) / S.length
        gone += (g * g * (M[c].re[i] ** 2 + M[c].im[i] ** 2)) / S.length
      })
      const p = r * r + q * q
      const keep = p / (p + AWAY.crumbs ** 2 * gone + 1e-12)
      re[k] = r * keep
      im[k] = q * keep
      re[size - k] = re[k]
      im[size - k] = -im[k]
    }
    fft(re, im, true)
    const s = ((f - 2) * size) / 4
    for (let i = Math.max(0, -s); i < size && s + i < n; i++) voice[s + i] += (re[i] * Math.sin((Math.PI * (i + 0.5)) / size)) / 2
  }
  return { voice, hop: size / 4, same, voiced, follows }
}

/** Half a second: how finely it is said how well it went. */
export const PART = 0.5
/** And a quarter of one for what is left, so that a short rest between phrases shows. */
const QUARTER = 0.25

export interface Taken {
  /** The voice (one channel, on the karaoke's clock). */
  voice: Float32Array
  /** For each half second: how far the song and the karaoke go the same way (1 always, 0 by chance); NaN where the karaoke is silent. */
  same: Float32Array
  /** For each quarter second: what is left, in dB against the song; NaN where the song is silent. */
  left: Float32Array
  /** A program took the voice out of the song to make this karaoke: what is left is that program's guess at the voice. */
  remover: boolean
}

/**
 * The song less the karaoke. Both at one rate, one or two channels each; `offset` is how many seconds the song
 * runs behind the karaoke, as the guide's own line-up found it. About 15,000 samples a second is plenty.
 */
export function takeAway(song: readonly Float32Array[], music: readonly Float32Array[], rate: number, offset: number, onShare: (share: number) => void = () => undefined): Taken {
  // One channel against two: both as one.
  const sides = Math.min(song.length, music.length, 2)
  const S = sides === 1 ? [mono(song)] : song
  const M = sides === 1 ? [mono(music)] : music
  const n = M[0].length
  const lined = lineUp(mono(M), mono(S), rate, offset)
  onShare(0.2)
  const voice = new Float32Array(n)
  const quarter = Math.round(QUARTER * rate)
  const same = new Float32Array(Math.floor(n / quarter / 2))
  const left = new Float32Array(Math.floor(n / quarter))
  const piece = Math.round(AWAY.piece / QUARTER) * quarter
  const pad = Math.round(AWAY.pad * rate)
  let voiced = 0
  let follows = 0
  for (let s = 0; s < n; s += piece) {
    const from = Math.max(0, s - pad)
    const to = Math.min(n, s + piece + pad)
    const there = S.map((c) => readAt(c, (i) => from + i + lined.shift + lined.slope * (from + i), to - from))
    const here = M.map((c) => c.subarray(from, to))
    const x = lessMusic(there, here, rate)
    voiced += x.voiced
    follows += x.follows
    voice.set(x.voice.subarray(s - from, Math.min(to - from, s - from + piece)), s)
    const [was, played] = [mono(there), mono(here)]
    for (let i = s; i + quarter <= Math.min(n, s + piece); i += quarter) {
      const a = i - from
      const loud = rms(was, a, a + quarter)
      left[i / quarter] = loud > 3e-4 ? 20 * Math.log10(rms(x.voice, a, a + quarter) / loud + 1e-6) : NaN
      const half = i / quarter / 2
      if (half % 1 || half >= same.length) continue
      const part = x.same.subarray(Math.ceil(a / x.hop), Math.ceil((a + 2 * quarter) / x.hop))
      same[half] = rms(played, a, a + 2 * quarter) > 3e-4 ? part.reduce((t, v) => t + v, 0) / part.length : NaN
    }
    onShare(0.2 + (0.8 * Math.min(n, s + piece)) / n)
  }
  return { voice, same, left, remover: voiced > 0 && follows / voiced > TRUST.remover }
}

/** Whether what is left during a line can be trusted to be the voice. */
export function trusted(t: Pick<Taken, 'same' | 'left'>, from: number, to: number): boolean {
  const during = t.same.subarray(Math.max(0, Math.floor(from / PART)), Math.ceil(to / PART)).filter((v) => !Number.isNaN(v))
  if (during.length < (to - from) / PART / 2 || during.some((v) => v < TRUST.same)) return false
  const near = t.left.subarray(Math.max(0, Math.floor((from - TRUST.near) / QUARTER)), Math.ceil((to + TRUST.near) / QUARTER)).filter((v) => !Number.isNaN(v))
  return near.length > 0 && quantile(near, TRUST.quietest) <= TRUST.left
}

// ---- A voice on its own --------------------------------------------------------------------------

/** The share of a sound that is nearly silent, against its own loud parts: at least TRUST.silent for a dry voice on its own, almost none for a song. */
export function nearlySilent(voice: Float32Array, rate: number): number {
  const w = Math.round(0.05 * rate)
  const loud = Float64Array.from({ length: Math.floor(voice.length / w) }, (_, i) => rms(voice, i * w, (i + 1) * w))
  const top = quantile(loud, 0.9)
  return top > 0 ? loud.filter((v) => v < top * 0.05).length / loud.length : 1
}

export const ECHO = {
  /** Looks this long (seconds), averaged over the whole song. */
  look: 8,
  /** An echo comes back after this long (seconds): sooner is only the room. */
  from: 0.16,
  to: 1.5,
  /** Softer than this share of the voice isn't worth taking off, and it must stand this far out of the rest. */
  least: 0.12,
  clear: 6,
  /** What belongs to it: within this long of it (seconds), this far out of the rest, and the same for its repeats. */
  near: 0.002,
  noise: 5,
  repeats: 3,
  /** The longest it is followed (seconds). */
  long: 4,
}

/** How strongly a voice repeats itself after each delay, in samples. Notes come and go, an echo is always there, so it stands out of the average. */
function repeats(x: Float32Array, rate: number, w: number): Float64Array {
  const sum = new Float64Array(w)
  const re = new Float64Array(w)
  const im = new Float64Array(w)
  let looks = 0
  for (let s = 0; s === 0 || s + w / 2 < x.length; s += w / 2) {
    const part = x.subarray(s, s + w)
    if (rms(part) < 3e-4) continue
    re.fill(0)
    im.fill(0)
    part.forEach((v, i) => (re[i] = v * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / w))))
    fft(re, im)
    for (let i = 0; i < w; i++) sum[i] += Math.log(re[i] ** 2 + im[i] ** 2 + 1e-12)
    looks++
  }
  if (!looks) return sum
  const hears = (i: number) => {
    const hz = (Math.min(i, w - i) * rate) / w
    return hz > 100 && hz < 5000
  }
  const inside = sum.filter((_, i) => hears(i))
  const middle = inside.reduce((a, v) => a + v, 0) / inside.length
  const ripple = sum.map((v, i) => (hears(i) ? ((v - middle) / looks) * (w / inside.length) : 0))
  im.fill(0)
  fft(ripple, im, true)
  return ripple
}

/** A voice without the echo put on it (the same again a beat later, softer), how late that was (seconds) and how loud against the voice. With no clear echo, the voice as it was, and 0. */
export function withoutEcho(voice: Float32Array, rate: number): { voice: Float32Array; echo: number; loud: number } {
  const w = near2(ECHO.look * rate)
  const c = repeats(voice, rate, w)
  const [from, to] = [Math.round(ECHO.from * rate), Math.round(ECHO.to * rate)]
  const noise = median(c.subarray(from, to).map(Math.abs)) / 0.67
  const clear = Math.max(ECHO.least, ECHO.clear * noise)
  const near = Math.round(ECHO.near * rate)
  const re = new Float64Array(w)
  const im = new Float64Array(w)
  let echo = 0
  for (let i = from; i < to; i++) {
    if (!(c[i] >= clear)) continue
    if (!echo || c[i] > c[echo]) echo = i
    for (let k = 1; k <= ECHO.repeats; k++) for (let j = k * i - near; j <= k * i + near && j < w / 4; j++) if (Math.abs(c[j]) > ECHO.noise * noise) re[j] = -c[j]
  }
  if (!echo) return { voice, echo: 0, loud: 0 }
  const loud = c[echo]
  // The filter that puts the echo on, turned upside down.
  fft(re, im)
  for (let i = 0; i < w; i++) {
    const g = Math.exp(re[i])
    const turn = im[i]
    re[i] = g * Math.cos(turn)
    im[i] = g * Math.sin(turn)
  }
  fft(re, im, true)
  return { voice: convolve(voice, Float32Array.from(re.subarray(0, Math.round(ECHO.long * rate)))), echo: echo / rate, loud }
}

// ---- The tunes of a whole song -------------------------------------------------------------------

export type Found =
  | {
      kind: 'found'
      lines: Record<string, LineFound>
      /**
       * Why few of the lines have a tune, or none: the karaoke was made by a program that takes the voice out of a
       * song, which leaves a rougher voice; or the voice has a loud echo on it, and no line is offered at all.
       */
      rough: 'remover' | 'echo' | null
    }
  | { kind: 'notSame' | 'notVoice' | 'failed' }

/** The tunes in a voice with its echo off. */
function fromVoice(x: { voice: Float32Array; loud: number }, rate: number, lines: readonly LineSpan[], remover = false, clear = lines): Found {
  const heard = hearAll(x.voice, rate, LOW_VOICE)
  const hop = Math.round(rate / 100) / rate
  const echo = x.loud >= TRUST.echo
  return { kind: 'found', lines: tunesOf(heard, hop, lines, (l) => !echo && clear.includes(l)), rough: echo ? 'echo' : remover ? 'remover' : null }
}

/** The tunes in a file with only the voice on it, on her track's clock. */
export function tunesInVoice(file: readonly Float32Array[], rate: number, lines: readonly LineSpan[], onShare: (share: number) => void = () => undefined): Found {
  // The echo first: it fills the silences that tell a voice from a song.
  const x = withoutEcho(mono(file), rate)
  if (nearlySilent(x.voice, rate) < TRUST.silent) return { kind: 'notVoice' }
  onShare(0.6)
  return fromVoice(x, rate, lines)
}

/** The tunes in a full song, with her karaoke track from the same recording. `offset` as for takeAway. */
export function tunesInMix(
  song: readonly Float32Array[],
  music: readonly Float32Array[],
  rate: number,
  offset: number,
  lines: readonly LineSpan[],
  onShare: (share: number) => void = () => undefined,
): Found {
  const t = takeAway(song, music, rate, offset, (share) => onShare(share * 0.8))
  const clear = lines.filter((l) => trusted(t, l.from, l.to))
  if (!clear.some((l) => !l.edge)) return { kind: 'notSame' }
  const x = withoutEcho(t.voice, rate)
  onShare(0.9)
  return fromVoice(x, rate, lines, t.remover, clear)
}
