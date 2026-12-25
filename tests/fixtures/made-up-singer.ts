/**
 * Made-up singing for the checks (never a real person, song or tune): a child-range voice with scoops, vibrato,
 * breath, consonants, uneven loudness and wrong notes, talking and rapping too, and a backing track, a speaker
 * and a room. Every note is known, so what the app says can be held against what was really sung.
 */
export interface Rng {
  (): number
  range: (a: number, b: number) => number
  pick: <T>(xs: readonly T[]) => T
  gauss: () => number
}
export function rng(seed: number): Rng {
  let a = seed >>> 0
  const f = (() => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }) as Rng
  f.range = (a, b) => a + (b - a) * f()
  f.pick = (arr) => arr[Math.floor(f() * arr.length)]
  f.gauss = () => Math.sqrt(-2 * Math.log(1 - f())) * Math.cos(2 * Math.PI * f())
  return f
}
export const hz = (m: number) => 440 * 2 ** ((m - 69) / 12)
export const midi = (f: number) => 69 + 12 * Math.log2(f / 440)
export const db = (x: number) => 10 ** (x / 20)
export const SR = 48000

// Adult-female-like vowels (F1 F2 F3 F4), scaled up per child.
const VOW: Record<string, number[]> = { a: [850, 1300, 2800, 3800], e: [560, 2100, 2850, 3900], i: [330, 2700, 3200, 4000], o: [520, 950, 2700, 3700], u: [370, 950, 2650, 3600], y: [600, 1500, 2700, 3700], n: [280, 1300, 2500, 3500] }
const BW = [90, 110, 170, 250]

export interface Voice {
  name: string
  scale: number
  breath: number
  jitter: number
  tilt: number
  vib: number
  vibDepth: number
  rough: number
  detune: number
}
export interface TuneNote {
  t: number
  dur: number
  target: number
}
export interface SungNote extends TuneNote {
  m0: number
  m1: number
  wrong?: boolean
  cons: string
  vowel: string
  legato: boolean
  scoop: number
  scoopT: number
  vib: number
  vibRate: number
  fall: number
  level: number
  rough: number
}

export const KIDS: Voice[] = [
  { name: 'clear', scale: 1.22, breath: 0.03, jitter: 0.003, tilt: -12, vib: 0.3, vibDepth: 35, rough: 0.05, detune: 20 },
  { name: 'breathy', scale: 1.28, breath: 0.16, jitter: 0.006, tilt: -15, vib: 0.1, vibDepth: 25, rough: 0.1, detune: 35 },
  { name: 'belt', scale: 1.2, breath: 0.04, jitter: 0.004, tilt: -8, vib: 0.5, vibDepth: 60, rough: 0.25, detune: 30 },
  { name: 'shaky', scale: 1.33, breath: 0.09, jitter: 0.012, tilt: -12, vib: 0.2, vibDepth: 80, rough: 0.35, detune: 50 },
]

/** An invented tune: a random walk on a scale, 220–700 Hz. Times in seconds. */
export function tune(r: Rng, { bars = 16, bpm = 104, root = 57, start = 1 } = {}): TuneNote[] {
  const scale = [0, 2, 4, 5, 7, 9, 11]
  const notes: TuneNote[] = []
  const deg = (d: number) => root + 12 * Math.floor(d / 7) + scale[((d % 7) + 7) % 7]
  let d = 7
  const beat = 60 / bpm
  let t = start
  const end = start + bars * 4 * beat
  while (t < end - beat) {
    const len = r.pick([0.5, 0.5, 0.5, 1, 1, 1, 1.5, 2, 3]) * beat
    if (r() < 0.1) { t += r.pick([0.5, 1]) * beat; continue }
    d = Math.max(0, Math.min(18, d + r.pick([-4, -2, -2, -1, -1, 0, 1, 1, 2, 2, 3, 5])))
    if (hz(deg(d)) > 700) d -= 4
    notes.push({ t, dur: len, target: deg(d) })
    t += len
  }
  return notes
}

/** How a real-ish child would sing it: detune, scoops, wrong notes, consonants, vibrato, uneven loudness. */
export function perform(notes: readonly TuneNote[], kid: Voice, r: Rng, { wrong = 0.15, lateMs = 60 } = {}): SungNote[] {
  return notes.map((n, i) => {
    const isWrong = r() < wrong
    const off = isWrong ? r.pick([-3, -2, -1.5, -1, 1, 1.5, 2, 3]) : (r.gauss() * kid.detune) / 100
    const late = Math.max(-0.04, r.gauss() * (lateMs / 1000))
    const gap = r() < 0.55 ? 0.02 : 0.08
    const legato = i > 0 && r() < 0.3
    const cons = legato ? r.pick(['', 'n', 'n']) : r.pick(['s', 't', 'k', 'n', 'n', 'h', 'b', ''])
    return {
      t: n.t + late, dur: Math.max(0.11, n.dur - gap - late), target: n.target, m0: n.target + off, m1: n.target + off, wrong: isWrong,
      cons, vowel: r.pick(['a', 'e', 'i', 'o', 'u', 'y']), legato,
      scoop: r() < 0.55 ? r.range(50, 300) : 0, scoopT: r.range(0.05, 0.16),
      vib: n.dur > 0.5 && r() < kid.vib * 1.5 ? kid.vibDepth * r.range(0.5, 1.2) : 0, vibRate: r.range(4.5, 6.5),
      fall: r() < 0.25 ? r.range(50, 250) : 0,
      level: r.range(-14, 0), rough: r() < 0.3 ? kid.rough : 0,
    }
  })
}

/** Talk or rap: short syllables whose pitch never settles. rate = syllables a second. */
export function speak(r: Rng, { from = 1, to = 30, rate = 4.5, mean = 270, spread = 3.2, slide = 3.5, pauseEvery = 9 } = {}): SungNote[] {
  const out: SungNote[] = []
  let t = from
  let i = 0
  const base = midi(mean)
  while (t < to - 0.4) {
    const len = r.range(0.7, 1.35) / rate
    const cons = r.pick(['s', 't', 'k', 'n', 'h', 'b', 'b', 't', ''])
    const c = base + r.gauss() * spread * 0.6 - ((i % pauseEvery) / pauseEvery) * spread
    const s = r.gauss() * slide * 0.7
    out.push({ t, dur: len * 0.92, target: NaN, m0: c - s / 2, m1: c + s / 2, cons, vowel: r.pick(['a', 'e', 'i', 'o', 'u', 'y']), legato: false, scoop: 0, scoopT: 0.05, vib: 0, vibRate: 5, fall: 0, level: r.range(-12, 0), rough: r() < 0.2 ? 0.25 : 0 })
    t += len
    if (++i % pauseEvery === 0) t += r.range(0.25, 0.7)
  }
  return out
}

const res = (f: number, fc: number, bw: number) => {
  const x = f * f - fc * fc
  return (fc * fc) / Math.sqrt(x * x + bw * bw * f * f)
}

/** Sing the performed notes. Returns the sound and, every millisecond, the true pitch (0 = no voice), the wanted note and the note's number. */
export function voice(perf: readonly SungNote[], kid: Voice, r: Rng, seconds: number): { pcm: Float32Array<ArrayBuffer>; f0: Float32Array; target: Float32Array; idx: Int32Array; seconds: number } {
  const N = Math.round(seconds * SR)
  const out = new Float32Array(N)
  const ms = Math.round(seconds * 1000) + 2
  const f0 = new Float32Array(ms)
  const amp = new Float32Array(ms)
  const asp = new Float32Array(ms)
  const fric = new Float32Array(ms)
  const rough = new Float32Array(ms)
  const vow: string[] = new Array<string>(ms).fill('a')
  const target = new Float32Array(ms).fill(NaN)
  const idx = new Int32Array(ms).fill(-1)
  let drift = 0
  for (let ni = 0; ni < perf.length; ni++) {
    const n = perf[ni]
    let t = Math.round(n.t * 1000)
    const end = Math.min(ms - 1, Math.round((n.t + n.dur) * 1000))
    const g = db(n.level)
    const put = (len: number, fn: (k: number, x: number) => void) => { for (let i = 0; i < len && t < end; i++, t++) if (t >= 0) fn(t, i / len) }
    const prev = ni > 0 ? perf[ni - 1] : null
    const nasalF = hz(n.m0 - n.scoop / 100)
    for (let k = Math.max(0, t); k < end; k++) { target[k] = n.target; idx[k] = ni }
    if (n.cons === 's') put(80, (k, x) => { fric[k] = 0.35 * g * Math.sin(Math.PI * x) })
    else if (n.cons === 't' || n.cons === 'k') { put(45, () => {}); put(12, (k) => { fric[k] = 0.5 * g }); put(28, (k, x) => { asp[k] = 0.25 * g * (1 - x) }) }
    else if (n.cons === 'b') put(35, () => {})
    else if (n.cons === 'h') put(60, (k, x) => { asp[k] = 0.3 * g * Math.sin(Math.PI * Math.min(1, x + 0.2)) })
    else if (n.cons === 'n') put(65, (k) => { f0[k] = nasalF; amp[k] = 0.5 * g; vow[k] = 'n' })
    const v0 = t
    const len = Math.max(1, end - v0)
    for (; t < end; t++) {
      if (t < 0) continue
      const s = (t - v0) / 1000
      const x = (t - v0) / len
      drift = 0.995 * drift + 0.035 * r.gauss() * kid.jitter * 100 // wanders 10–40 cents
      let m = n.m0 + (n.m1 - n.m0) * x
      const from = n.legato && prev && !n.cons ? prev.m1 - n.m0 : -n.scoop / 100
      if (s < n.scoopT) m += from * (0.5 + 0.5 * Math.cos((Math.PI * s) / n.scoopT))
      if (n.vib && s > 0.25) m += (n.vib / 100) * Math.min(1, (s - 0.25) / 0.2) * Math.sin(2 * Math.PI * n.vibRate * s)
      if (n.fall && len - (t - v0) < 90) m -= (n.fall / 100) * (1 - (len - (t - v0)) / 90)
      f0[t] = hz(m + drift / 1.0)
      const att = Math.min(1, (t - v0 + 1) / (n.legato ? 10 : 25))
      const rel = Math.min(1, (end - t) / 40)
      amp[t] = g * att * rel * (1 - 0.35 * x)
      vow[t] = n.vowel
      asp[t] += kid.breath * amp[t] * (1 + rel < 1.6 ? 1.5 : 1)
      rough[t] = n.rough
    }
  }
  // Voice: a sum of harmonics with exact pitch, shaped by a source slope and moving formants.
  const H = 48
  const g0 = new Float32Array(H + 1)
  const g1 = new Float32Array(H + 1)
  const ph = Array.from({ length: H + 1 }, () => r() * 6.28)
  const F = VOW.a.map((x) => x * kid.scale)
  let phase = 0
  let jit = 0
  let shim = 1
  const per = SR / 1000
  let noiseLp = 0
  const bp1 = [0, 0]
  const bp2 = [0, 0]
  let hp = 0, hpx = 0
  for (let k = 0; k < ms - 1; k++) {
    const V = VOW[vow[k]]
    for (let j = 0; j < 4; j++) F[j] += (V[j] * kid.scale - F[j]) * 0.05
    const f = f0[k]
    const f2 = f0[k + 1] || f
    const on = f > 0
    const nh = on ? Math.min(H, Math.floor(9000 / f)) : 0
    for (let h = 1; h <= H; h++) {
      g0[h] = g1[h]
      if (h <= nh) {
        const fh = f * h
        g1[h] = amp[k] * h ** (kid.tilt / 6.02) * (res(fh, F[0], BW[0]) + 0.0) * res(fh, F[1], BW[1]) ** 0.8 * res(fh, F[2], BW[2]) ** 0.5 * 0.12
        // a soft ceiling so one harmonic landing on a formant doesn't ring for ever
        g1[h] = g1[h] / (1 + g1[h] / (amp[k] * 0.9 + 1e-9))
      } else g1[h] = 0
    }
    if (on) { jit = 0.7 * jit + r.gauss() * kid.jitter * 0.7; shim = 0.9 * shim + 0.1 * (1 + r.gauss() * 0.25) }
    const w1 = (2 * Math.PI * 1.0) / SR
    // noise filters for breath: two resonances
    const c1 = 2 * 0.985 * Math.cos((2 * Math.PI * F[1]) / SR), c2 = 2 * 0.98 * Math.cos((2 * Math.PI * F[2]) / SR)
    for (let i = 0; i < per; i++) {
      const at = k * per + i
      if (at >= N) break
      let s = 0
      const u = i / per
      if (on || g0[1] > 0) {
        phase += w1 * ((f || 300) + (f2 - f) * u * (on ? 1 : 0)) * (1 + jit)
        for (let h = 1; h <= H; h++) {
          const a = g0[h] + (g1[h] - g0[h]) * u
          if (a > 1e-6) s += a * Math.sin(h * phase + ph[h])
        }
        s *= shim * (1 + rough[k] * Math.cos(phase / 2))
      }
      const w = r() * 2 - 1
      if (asp[k] > 0) {
        const y1 = w * 0.03 + c1 * bp1[0] - 0.985 * 0.985 * bp1[1]; bp1[1] = bp1[0]; bp1[0] = y1
        const y2 = w * 0.03 + c2 * bp2[0] - 0.98 * 0.98 * bp2[1]; bp2[1] = bp2[0]; bp2[0] = y2
        noiseLp = 0.7 * noiseLp + 0.3 * w
        s += asp[k] * (y1 * 1.2 + y2 + noiseLp * 0.5) * (on ? 0.7 + 0.5 * Math.cos(phase) : 1)
      }
      hp = 0.6 * (hp + w - hpx); hpx = w
      if (fric[k] > 0) s += fric[k] * hp * 0.8
      out[at] = s
    }
  }
  return { pcm: out, f0, target, idx, seconds }
}

/** In-breaths: noise shaped like air, at the given times. */
export function breaths(out: Float32Array, times: readonly number[], r: Rng, level = 0.05): void {
  for (const t0 of times) {
    const n = Math.round(r.range(0.25, 0.5) * SR)
    const at = Math.round(t0 * SR)
    let a = 0, b = 0
    for (let i = 0; i < n && at + i < out.length; i++) {
      const w = r() * 2 - 1
      a = 0.75 * a + 0.25 * w; b = 0.97 * b + 0.03 * w
      out[at + i] += (a - b) * level * 6 * Math.sin((Math.PI * i) / n)
    }
  }
}

/** The room on its own: soft hiss, a fan's hum, and the odd bump. */
export function roomNoise(N: number, r: Rng, level = 0.0016, bumps = 0): Float32Array<ArrayBuffer> {
  const out = new Float32Array(N)
  let p = 0
  for (let i = 0; i < N; i++) {
    const w = r() * 2 - 1
    p = 0.985 * p + 0.015 * w
    out[i] = level * (w * 0.6 + p * 9 + 0.8 * Math.sin((2 * Math.PI * 100 * i) / SR) + 0.4 * Math.sin((2 * Math.PI * 200 * i) / SR + 1))
  }
  for (let b = 0; b < bumps; b++) {
    const at = Math.floor(r() * (N - SR))
    const f = r.range(90, 260)
    for (let i = 0; i < SR * 0.12; i++) out[at + i] += 0.08 * Math.exp(-i / (SR * 0.02)) * Math.sin((2 * Math.PI * f * i) / SR)
  }
  return out
}

/** A made-up backing track: chords (played on a buzzy keyboard and a soft pad), bass and drums; and, if asked, a tune on top. */
export function backing(seconds: number, r: Rng, { bpm = 104, root = 57, start = 1, lead = null as readonly TuneNote[] | null } = {}): Float32Array<ArrayBuffer> {
  const N = Math.round(seconds * SR)
  const out = new Float32Array(N)
  const beat = 60 / bpm
  const prog = [[0, 4, 7, 12], [9, 12, 16, 21], [5, 9, 12, 17], [7, 11, 14, 19]]
  const tables: Record<string, Float32Array> = {}
  const tone = (t: number, len: number, m: number, a: number, harm: number, dec: number, slope: number) => {
    const f = hz(m)
    const s = Math.round(t * SR), n = Math.round(len * SR)
    const key = harm + '/' + slope
    if (!tables[key]) { tables[key] = new Float32Array(4097); for (let q = 0; q <= 4096; q++) for (let h = 1; h <= harm; h++) tables[key][q] += Math.sin((2 * Math.PI * h * q) / 4096 + h) / h ** slope }
    const T = tables[key]
    for (let i = 0; i < n && s + i < N; i++) {
      const e = a * Math.min(1, i / 200) * Math.min(1, (n - i) / 800) * Math.exp(-i / (dec * SR))
      const p = (((f * i) / SR) % 1) * 4096, q = p | 0
      out[s + i] += e * (T[q] + (T[q + 1] - T[q]) * (p - q))
    }
  }
  const total = Math.floor((seconds - start) / beat)
  for (let b = 0; b < total; b++) {
    const t = start + b * beat
    const ch = prog[Math.floor(b / 4) % 4]
    if (b % 4 === 0) for (const c of ch) tone(t, 4 * beat, root + c, 0.05, 6, 5, 1.5)
    for (const o of [0, 0.5]) if (r() < 0.8) for (const c of ch.slice(0, 3)) tone(t + o * beat, 0.45 * beat, root + 12 + c, 0.06, 9, 0.18, 1)
    tone(t, 0.8 * beat, root - 24 + ch[0], 0.3, 6, 0.4, 1.2)
    if (r() < 0.4) tone(t + 0.5 * beat, 0.4 * beat, root - 24 + ch[0], 0.25, 6, 0.3, 1.2)
    const s = Math.round(t * SR)
    if (b % 2 === 0) for (let i = 0; i < 0.25 * SR && s + i < N; i++) out[s + i] += 0.5 * Math.exp(-i / 4000) * Math.sin(2 * Math.PI * (50 * (i / SR) + 5 * (1 - Math.exp(-i / 900))))
    else for (let i = 0; i < 0.2 * SR && s + i < N; i++) out[s + i] += 0.28 * Math.exp(-i / 2600) * (r() * 2 - 1) + 0.15 * Math.exp(-i / 1800) * Math.sin((2 * Math.PI * 190 * i) / SR)
    for (const o of [0, 0.5]) { let h1 = 0, hx = 0; const q = Math.round((t + o * beat) * SR); for (let i = 0; i < 0.05 * SR && q + i < N; i++) { const w = r() * 2 - 1; h1 = 0.4 * (h1 + w - hx); hx = w; out[q + i] += 0.12 * Math.exp(-i / 700) * h1 } }
  }
  if (lead) for (const n of lead) tone(n.t, n.dur * 0.95, n.target, 0.14, 8, 1.2, 1.1)
  return out
}

/** The iPad's speaker: little bass, a bump, a touch of squash. */
export function speaker(x: Float32Array, { hp = 220, drive = 0 } = {}): Float32Array<ArrayBuffer> {
  const out = new Float32Array(x.length)
  const w = (2 * Math.PI * hp) / SR, q = 0.9, al = Math.sin(w) / (2 * q), c = Math.cos(w)
  const a0 = 1 + al, b0 = (1 + c) / 2 / a0, b1 = -(1 + c) / a0, a1 = (-2 * c) / a0, a2 = (1 - al) / a0
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  for (let i = 0; i < x.length; i++) {
    const y = b0 * x[i] + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2
    x2 = x1; x1 = x[i]; y2 = y1; y1 = y
    out[i] = drive ? Math.tanh(y * drive) / drive : y
  }
  return out
}

/** A room as echoes: direct sound after `delay` s, a few early bounces, and a fading tail. `tail` = tail level against direct. */
export function roomIR(r: Rng, { delay = 0.001, rt = 0.4, tail = 0.35, len = 0.3 } = {}): Float32Array<ArrayBuffer> {
  const n = Math.round(len * SR)
  const h = new Float32Array(n)
  const d = Math.round(delay * SR)
  h[d] = 1
  h[d + 3] = -0.3
  for (let e = 0; e < 6; e++) h[d + Math.round(r.range(0.002, 0.03) * SR)] += r.range(-0.35, 0.35)
  let e2 = 0
  const T = new Float32Array(n)
  for (let i = d + 240; i < n; i++) { T[i] = r.gauss() * Math.exp((-6.9 * (i - d)) / (rt * SR)); e2 += T[i] * T[i] }
  const g = tail / Math.sqrt(e2)
  for (let i = 0; i < n; i++) h[i] += T[i] * g
  return h
}


export const scaled = (x: Float32Array, g: number): Float32Array<ArrayBuffer> => Float32Array.from(x, (v) => v * g)
export function mixed(...xs: Float32Array[]): Float32Array<ArrayBuffer> {
  const out = new Float32Array(xs[0].length)
  for (const x of xs) for (let i = 0; i < out.length; i++) out[i] += x[i] || 0
  return out
}
