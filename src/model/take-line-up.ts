/**
 * Her track inside her recording (version 1.16): where it is, and taking it back out. When the iPad's own
 * speaker plays while she sings, the microphone hears the music too, a little late. The app has the very same
 * music as a file, so it can find how late to a thousandth of a second, and work out how the speaker and the
 * room changed it. With headphones there is nothing to find, and it says so (`sharp` stays low): a guess is
 * never passed off as found. Pure: samples in, samples out.
 */
import { fft, slower } from './dsp'

export const LINE_UP = {
  /** The latest it can be placed, in seconds. */
  longest: 0.6,
  /** It looks this far too (seconds): a television can be seconds late, and one beat is so like the next that an earlier one would be taken for it. */
  beyond: 3.5,
  /** How far an answer that late must stand out: the pieces are longer, and so is what chance gives (20 with a few plucked notes, 70 and more when it is there). */
  farSharp: 35,
  /**
   * Heard only when the best answer stands out this many times over the usual one. Nothing to hear gives 4 to 6, and up to 9 when
   * she claps along or the track is little more than clicks; music 40 dB under her still gives over 30.
   */
  sharp: 10,
  /** With less sound than this to go by (seconds) it must stand out further: chance needs only one lucky moment. */
  enough: 8,
  /** Standing out this far, the music is certainly there, even when it can't be told where (it moves, or it loops). */
  certain: 16,
  /** The recording is asked in this many parts too. Those that stand out this far may differ by this much, in seconds; more, and no one answer fits. */
  parts: 4,
  partSharp: 8,
  agree: 0.005,
  /** One part alone may not make up more than this share of the answer: a clap that lands on a drum by chance does. */
  alone: 0.7,
  /** A second answer this far away (seconds) and nearly as strong (its share of the first) leaves it open which is right: a track that loops. */
  apart: 0.03,
  rival: 0.5,
  /** The sound is brought down to about this rate, and compared in this band (Hz). */
  rate: 16000,
  low: 200,
  high: 7500,
  /** Where either sound is this far under its own strongest note (dB) there is nothing in it to compare. */
  nothing: -90,
  /** Compared this many samples at a time (about 2 s, or 8 s when looking far); each piece starts half way through the last. */
  piece: 32768,
  farPiece: 131072,
}

export const TAKE_OUT = {
  /** Seconds of sound looked at together, and how many of those in a row the room rings on for (a quarter of it apart). */
  window: 0.085,
  rings: 5,
  /** The room is worked out again this often, in seconds: she moves about, and speakers change their mind. */
  every: 12,
  /** Each go trusts the moments she is quiet more than the last one did. */
  goes: 3,
  /** Nothing is taken out above this (Hz). Cymbals reach far up: stopping at 12000 left a tenth of a bright track in. */
  top: 20000,
  /** Looks this long before the found moment too, in seconds. */
  early: 0.002,
  /** Where the music has less than about this share of its usual strength for a whole stretch there is little to learn from, and little is done. */
  faint: 0.003,
}

export interface LinedUp {
  /** How late the music is in the recording, in seconds: past LINE_UP.longest only when it isn't sure. */
  delay: number
  /** How far that answer stands out: below LINE_UP.sharp it means nothing. */
  sharp: number
  /** The microphone heard the music. */
  there: boolean
  /** And there is one answer, the same all through the recording. */
  sure: boolean
}

/** Two real sounds through one FFT: `re` and `im` go in as sounds, and `part` reads out both at one frequency. */
function part(re: Float64Array, im: Float64Array, k: number, out: Float64Array): void {
  const j = (re.length - k) % re.length
  out[0] = (re[k] + re[j]) / 2
  out[1] = (im[k] - im[j]) / 2
  out[2] = (im[k] + im[j]) / 2
  out[3] = (re[j] - re[k]) / 2
}

type Sums = { re: Float64Array; im: Float64Array }

/** The strongest answer in one set of cross-spectra, between these two samples: which, how strong, how far it stands out, the next best one's share of it, and all of them. */
function strongest(sums: Sums, least: number, most: number, apart: number): { at: number; top: number; sharp: number; next: number; all: Float64Array } {
  const re = sums.re.slice()
  fft(re, sums.im.slice(), true)
  // Either way up: some speakers push where others pull.
  const size = (i: number) => Math.abs(re[i] ?? 0)
  let at = least
  let all = 0
  for (let i = least; i <= most; i++) {
    all += re[i] * re[i]
    if (size(i) > size(at)) at = i
  }
  let next = 0
  for (let i = least; i <= most; i++) if (Math.abs(i - at) > apart) next = Math.max(next, size(i))
  const usual = Math.sqrt(all / (most - least + 1)) || 1
  // Between samples: the top of the curve through the three nearest.
  const [a, b, c] = [size(at - 1), size(at), size(at + 1)]
  const bend = a - 2 * b + c
  return { at: at + (bend < 0 ? Math.max(-0.5, Math.min(0.5, (a - c) / (2 * bend))) : 0), top: b, sharp: b / usual, next: next / (b || 1), all: re }
}

/** Both sounds are cut out of longer ones: without this, the two cuts would be found to match each other. */
function softEnds(x: Float32Array, rate: number): Float32Array {
  const edge = rate * 0.1
  return x.map((v, i) => v * Math.min(1, i / edge, (x.length - 1 - i) / edge))
}

/**
 * Two sounds held against each other, `n` samples at a time, with their loudness taken away: her voice is different each
 * time, the delay is always the same. Everything in one part of the recording is added up; `parts` of them.
 */
function compared(music: Float32Array, mic: Float32Array, rate: number, n: number, parts: number): Sums[] {
  const size = n * 2
  const window = Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / n))
  const sums = Array.from({ length: parts }, (): Sums => ({ re: new Float64Array(size), im: new Float64Array(size) }))
  const from = Math.max(1, Math.ceil((LINE_UP.low * size) / rate))
  const to = Math.floor((Math.min(LINE_UP.high, rate * 0.4) * size) / rate)
  const re = new Float64Array(size)
  const im = new Float64Array(size)
  const p = new Float64Array(4)
  const last = Math.min(music.length, mic.length)
  for (let s = 0; s < Math.max(1, last - n / 4); s += n / 2) {
    re.fill(0)
    im.fill(0)
    let a = 0
    let b = 0
    for (let i = 0; i < n; i++) {
      re[i] = (music[s + i] || 0) * window[i]
      im[i] = (mic[s + i] || 0) * window[i]
      a += re[i] * re[i]
      b += im[i] * im[i]
    }
    // Nothing playing, or nothing heard: nothing to compare.
    if (a < 1e-6 || b < 1e-9) continue
    fft(re, im)
    let [topMusic, topMic] = [0, 0]
    for (let k = from; k <= to; k++) {
      part(re, im, k, p)
      topMusic = Math.max(topMusic, p[0] * p[0] + p[1] * p[1])
      topMic = Math.max(topMic, p[2] * p[2] + p[3] * p[3])
    }
    const least = 10 ** (LINE_UP.nothing / 10)
    const sum = sums[Math.min(parts - 1, Math.floor(((s + n / 2) / last) * parts))]
    for (let k = from; k <= to; k++) {
      part(re, im, k, p)
      if (p[0] * p[0] + p[1] * p[1] < topMusic * least || p[2] * p[2] + p[3] * p[3] < topMic * least) continue
      const x = p[2] * p[0] + p[3] * p[1]
      const y = p[3] * p[0] - p[2] * p[1]
      const g = Math.hypot(x, y) + 1e-12
      sum.re[k] += x / g
      sum.im[k] += y / g
      sum.re[size - k] += x / g
      sum.im[size - k] -= y / g
    }
  }
  return sums
}

/** How late the track is in her recording, from the little of it the microphone heard. Both start at the moment the music was sent to the speaker. */
export function heardDelay(track: Float32Array, take: Float32Array, rate: number): LinedUp {
  const down = slower(rate, LINE_UP.rate)
  const music = softEnds(down.push(track), down.rate)
  const mic = softEnds(slower(rate, LINE_UP.rate).push(take), down.rate)
  const most = Math.round(LINE_UP.longest * down.rate)
  const apart = LINE_UP.apart * down.rate
  const parts = compared(music, mic, down.rate, LINE_UP.piece, LINE_UP.parts)
  const whole: Sums = { re: new Float64Array(LINE_UP.piece * 2), im: new Float64Array(LINE_UP.piece * 2) }
  for (const one of parts)
    for (let k = 0; k < whole.re.length; k++) {
      whole.re[k] += one.re[k]
      whole.im[k] += one.im[k]
    }
  const best = strongest(whole, 0, most, apart)
  const [long] = compared(music, mic, down.rate, LINE_UP.farPiece, 1)
  const far = strongest(long, most, Math.round(LINE_UP.beyond * down.rate), apart)
  if (far.sharp >= LINE_UP.farSharp && far.top > strongest(long, 0, most, apart).top) return { delay: far.at / down.rate, sharp: far.sharp, there: true, sure: false }
  const each = parts.map((one) => strongest(one, 0, most, apart))
  const same = each.every((h) => h.sharp < LINE_UP.partSharp || Math.abs(h.at - best.at) <= LINE_UP.agree * down.rate)
  const at = Math.round(best.at)
  const together = each.every((h) => h.all[at] / (best.all[at] || 1) < LINE_UP.alone)
  const needed = LINE_UP.sharp * Math.sqrt(Math.max(1, (LINE_UP.enough * down.rate) / Math.min(music.length, mic.length)))
  const sure = best.sharp >= needed && best.next < LINE_UP.rival && same && together
  return { delay: best.at / down.rate, sharp: best.sharp, there: sure || best.sharp >= LINE_UP.certain, sure }
}

/** What the microphone heard of the music in one stretch: for each frequency, a few complex numbers, one for each ring of the room. */
type Room = { re: Float64Array; im: Float64Array }

/**
 * Takes the track back out of her recording. For each frequency it works out what the speaker and the room did to
 * the music, counting most the moments she is quiet, and takes that away. `start` is the second in the take at which
 * the track's first sample is heard. Gives what is left, and what it took out.
 */
export function takeTrackOut(take: Float32Array, track: Float32Array, rate: number, start: number): { left: Float32Array; music: Float32Array } {
  let size = 256
  while (size < rate * TAKE_OUT.window) size *= 2
  const hop = size / 4
  const n = take.length
  const frames = Math.ceil(n / hop) + 3
  const bins = Math.min(size / 2, Math.round((TAKE_OUT.top * size) / rate))
  const rings = TAKE_OUT.rings
  const window = Float64Array.from({ length: size }, (_, i) => Math.sin((Math.PI * (i + 0.5)) / size))
  const shift = Math.round((start - TAKE_OUT.early) * rate)
  const re = new Float64Array(size)
  const im = new Float64Array(size)
  const p = new Float64Array(4)
  /** Both sounds at frame f, as spectra. */
  const load = (f: number) => {
    const s = (f - 3) * hop
    for (let i = 0; i < size; i++) {
      re[i] = (take[s + i] || 0) * window[i]
      im[i] = (track[s + i - shift] || 0) * window[i]
    }
    fft(re, im)
  }

  const stretches = Math.max(1, Math.round((frames * hop) / rate / TAKE_OUT.every))
  const long = Math.ceil(frames / stretches)
  const room: Room[] = []
  /** The usual strength of the music at each frequency, over the whole take. */
  const usual = new Float64Array(bins)
  for (let f = 0; f < frames; f += 8) {
    load(f)
    for (let k = 2; k < bins; k++) {
      part(re, im, k, p)
      usual[k] += (p[2] * p[2] + p[3] * p[3]) / Math.ceil(frames / 8)
    }
  }
  // One stretch at a time, so a long take needs no more room than a short one. `rings - 1` more at the front.
  const rows = long + rings - 1
  const [xr, xi, yr, yi] = [0, 1, 2, 3].map(() => new Float32Array(rows * bins))
  for (let q = 0; q < stretches; q++) {
    for (let f = 0; f < rows; f++) {
      const real = q * long + f - (rings - 1)
      if (real < 0 || real >= frames) {
        for (const a of [xr, xi, yr, yi]) a.fill(0, f * bins, (f + 1) * bins)
        continue
      }
      load(real)
      for (let k = 2; k < bins; k++) {
        part(re, im, k, p)
        yr[f * bins + k] = p[0]
        yi[f * bins + k] = p[1]
        xr[f * bins + k] = p[2]
        xi[f * bins + k] = p[3]
      }
    }
    room.push(workOut(xr, xi, yr, yi, bins, rows, usual))
  }

  // Take it away, going smoothly from one stretch's room to the next.
  const left = Float32Array.from(take)
  const music = new Float32Array(n)
  const past = Array.from({ length: rings }, () => ({ re: new Float64Array(bins), im: new Float64Array(bins) }))
  for (let f = 0; f < frames; f++) {
    load(f)
    const now = past[f % rings]
    for (let k = 2; k < bins; k++) {
      part(re, im, k, p)
      now.re[k] = p[2]
      now.im[k] = p[3]
    }
    const where = Math.max(0, Math.min(stretches - 1, (f + 0.5) / long - 0.5))
    const a = room[Math.floor(where)]
    const b = room[Math.min(stretches - 1, Math.floor(where) + 1)]
    const u = where - Math.floor(where)
    re.fill(0)
    im.fill(0)
    for (let r = 0; r < rings && r <= f; r++) {
      const x = past[(f - r) % rings]
      for (let k = 2; k < bins; k++) {
        const i = k * rings + r
        const hr = a.re[i] * (1 - u) + b.re[i] * u
        const hi = a.im[i] * (1 - u) + b.im[i] * u
        re[k] += hr * x.re[k] - hi * x.im[k]
        im[k] += hr * x.im[k] + hi * x.re[k]
      }
    }
    for (let k = 2; k < bins; k++) {
      re[size - k] = re[k]
      im[size - k] = -im[k]
    }
    fft(re, im, true)
    const s = (f - 3) * hop
    for (let i = Math.max(0, -s); i < size && s + i < n; i++) music[s + i] += (re[i] * window[i]) / 2
  }
  for (let i = 0; i < n; i++) left[i] -= music[i]
  return { left, music }
}

/** The room in one stretch, by weighted least squares: a frame counts for less the more of her there is in it. */
function workOut(xr: Float32Array, xi: Float32Array, yr: Float32Array, yi: Float32Array, bins: number, rows: number, usual: Float64Array): Room {
  const L = TAKE_OUT.rings
  const out: Room = { re: new Float64Array(bins * L), im: new Float64Array(bins * L) }
  const ar = new Float64Array(L * L)
  const ai = new Float64Array(L * L)
  const br = new Float64Array(L)
  const bi = new Float64Array(L)
  const er = new Float64Array(rows)
  const ei = new Float64Array(rows)
  for (let k = 2; k < bins; k++) {
    let energy = 0
    let played = 0
    for (let f = L - 1; f < rows; f++) {
      er[f] = yr[f * bins + k]
      ei[f] = yi[f * bins + k]
      energy += er[f] ** 2 + ei[f] ** 2
      played += (xr[f * bins + k] ** 2 + xi[f * bins + k] ** 2) / rows
    }
    const least = (energy / rows) * 1e-4 + 1e-12
    for (let go = 0; go < TAKE_OUT.goes; go++) {
      ar.fill(0)
      ai.fill(0)
      br.fill(0)
      bi.fill(0)
      for (let f = L - 1; f < rows; f++) {
        const w = 1 / (er[f] ** 2 + ei[f] ** 2 + least)
        for (let a = 0; a < L; a++) {
          const cr = xr[(f - a) * bins + k] * w
          const ci = -xi[(f - a) * bins + k] * w
          br[a] += cr * yr[f * bins + k] - ci * yi[f * bins + k]
          bi[a] += cr * yi[f * bins + k] + ci * yr[f * bins + k]
          for (let b = a; b < L; b++) {
            const dr = xr[(f - b) * bins + k]
            const di = xi[(f - b) * bins + k]
            ar[a * L + b] += cr * dr - ci * di
            ai[a * L + b] += cr * di + ci * dr
          }
        }
      }
      for (let a = 0; a < L; a++) {
        for (let b = 0; b < a; b++) {
          ar[a * L + b] = ar[b * L + a]
          ai[a * L + b] = -ai[b * L + a]
        }
        ar[a * L + a] = ar[a * L + a] * 1.001 + 1e-9
      }
      solve(ar, ai, br, bi, L)
      for (let f = L - 1; f < rows; f++) {
        let r = 0
        let i = 0
        for (let a = 0; a < L; a++) {
          const cr = xr[(f - a) * bins + k]
          const ci = xi[(f - a) * bins + k]
          r += br[a] * cr - bi[a] * ci
          i += br[a] * ci + bi[a] * cr
        }
        er[f] = yr[f * bins + k] - r
        ei[f] = yi[f * bins + k] - i
      }
    }
    const share = played / (played + usual[k] * TAKE_OUT.faint + 1e-12)
    for (let a = 0; a < L; a++) {
      out.re[k * L + a] = br[a] * share
      out.im[k * L + a] = bi[a] * share
    }
  }
  return out
}

/** Solves a small set of complex equations in place: the answer is left in `br`, `bi`. */
function solve(ar: Float64Array, ai: Float64Array, br: Float64Array, bi: Float64Array, n: number): void {
  for (let a = 0; a < n; a++) {
    const d = ar[a * n + a] ** 2 + ai[a * n + a] ** 2
    for (let c = a + 1; c < n; c++) {
      const mr = (ar[c * n + a] * ar[a * n + a] + ai[c * n + a] * ai[a * n + a]) / d
      const mi = (ai[c * n + a] * ar[a * n + a] - ar[c * n + a] * ai[a * n + a]) / d
      for (let b = a; b < n; b++) {
        const r = ar[a * n + b]
        const i = ai[a * n + b]
        ar[c * n + b] -= mr * r - mi * i
        ai[c * n + b] -= mr * i + mi * r
      }
      br[c] -= mr * br[a] - mi * bi[a]
      bi[c] -= mr * bi[a] + mi * br[a]
    }
  }
  for (let a = n - 1; a >= 0; a--) {
    let r = br[a]
    let i = bi[a]
    for (let b = a + 1; b < n; b++) {
      r -= ar[a * n + b] * br[b] - ai[a * n + b] * bi[b]
      i -= ar[a * n + b] * bi[b] + ai[a * n + b] * br[b]
    }
    const d = ar[a * n + a] ** 2 + ai[a * n + a] ** 2
    br[a] = (r * ar[a * n + a] + i * ai[a * n + a]) / d
    bi[a] = (i * ar[a * n + a] - r * ai[a * n + a]) / d
  }
}
