/**
 * Made-up music for the checks (never a real song): drums, bass, chords and a few notes, worked out
 * from a seed, so every run hears the same thing. The two test videos beside this file were made from
 * `madeUpMusic(24)`; see make-video.swift.
 */
export const MUSIC_RATE = 22050

export function seeded(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

export function madeUpMusic(seconds: number, seed = 7, bpm = 104, rate = MUSIC_RATE): Float32Array {
  const n = Math.round(seconds * rate)
  const x = new Float32Array(n)
  const r = seeded(seed)
  const noise = seeded(seed + 1000)
  const beat = 60 / bpm
  const add = (t: number, len: number, f: (s: number) => number) => {
    const a = Math.round(t * rate)
    for (let i = 0; i < len * rate && a + i < n; i++) x[a + i] += f(i / rate)
  }
  const roots = [55, 65.4, 49, 73.4, 61.7, 82.4]
  for (let b = 0; b * beat < seconds; b++) {
    const bar = Math.floor(b / 4)
    const part = Math.floor(bar / 8)
    const t = b * beat
    if (b % 2 === 0 || r() < 0.2) add(t, 0.18, (s) => 0.7 * Math.exp(-s * 22) * Math.sin(2 * Math.PI * (50 * s + 4 * (1 - Math.exp(-s * 30)))))
    if (b % 2 === 1) add(t, 0.14, (s) => 0.35 * Math.exp(-s * 28) * (noise() * 2 - 1))
    for (let h = 0; h < 2; h++) if (r() < 0.8) add(t + (h * beat) / 2, 0.04, (s) => 0.12 * Math.exp(-s * 90) * (noise() * 2 - 1))
    if (r() < 0.25 + (part % 3) * 0.15) add(t + beat * 0.75, 0.05, (s) => 0.2 * Math.exp(-s * 60) * (noise() * 2 - 1))
    const root = roots[(bar + part) % roots.length]
    add(t, beat * 0.9, (s) => 0.22 * Math.exp(-s * 2) * Math.sin(2 * Math.PI * root * s))
    if (b % 4 === 0) for (const k of [4, 5, 6]) add(t, beat * 3.8, (s) => 0.06 * Math.sin(2 * Math.PI * root * k * s))
    if (r() < 0.5) {
      const f = root * 8 * [1, 1.125, 1.25, 1.5, 1.667][Math.floor(r() * 5)]
      add(t + (r() < 0.5 ? beat / 2 : 0), 0.3, (s) => 0.1 * Math.exp(-s * 6) * Math.sin(2 * Math.PI * f * s))
    }
  }
  return x
}

/** What a phone across the room hears: a small speaker, echo and noise, and a voice on top when asked. */
export function inTheRoom(x: Float32Array, opts: { noise?: number; voice?: number; seed?: number } = {}, rate = MUSIC_RATE): Float32Array {
  const { noise = 0.3, voice = 0, seed = 1 } = opts
  const r = seeded(seed)
  const n = x.length
  const rms = (a: Float32Array) => {
    let e = 0
    for (const v of a) e += v * v
    return Math.sqrt(e / Math.max(1, a.length))
  }
  const level = rms(x)
  const thin = new Float32Array(n)
  let hp = 0
  let px = 0
  let lp = 0
  for (let i = 0; i < n; i++) {
    hp = 0.96 * (hp + x[i] - px)
    px = x[i]
    lp += 0.55 * (hp - lp)
    thin[i] = lp
  }
  const out = Float32Array.from(thin)
  for (let k = 0; k < 50; k++) {
    const d = Math.round((0.008 + r() * 0.45) * rate)
    const g = (r() < 0.5 ? -1 : 1) * 0.35 * Math.exp(-d / rate / 0.14)
    for (let i = d; i < n; i++) out[i] += g * thin[i - d]
  }
  const k = level / (rms(out) || 1)
  let brown = 0
  for (let i = 0; i < n; i++) {
    brown = 0.9 * brown + (r() * 2 - 1)
    out[i] = out[i] * k + noise * level * (brown * 0.35 + (r() * 2 - 1) * 0.3)
  }
  for (let t = 0.2; voice && t < n / rate; ) {
    const f = 180 + r() * 160
    const len = 0.09 + r() * 0.16
    const formant = 500 + r() * 1500
    const a = Math.round(t * rate)
    for (let i = 0; i < len * rate && a + i < n; i++) {
      const s = i / rate
      let v = 0
      for (let h = 1; h < 12; h++) v += Math.sin(2 * Math.PI * f * h * s) * Math.exp(-(((f * h - formant) / 600) ** 2))
      out[a + i] += voice * level * 1.5 * Math.sin((Math.PI * s) / len) * v
    }
    t += len + r() * 0.12
  }
  return out
}

/** Played slower without changing the pitch, as the app's player does. */
export function slowed(x: Float32Array, speed: number): Float32Array {
  const n = Math.floor(x.length / speed)
  const y = new Float32Array(n)
  const w = 1024
  const hop = 256
  for (let o = 0; o + w < n; o += hop) {
    const a = Math.round(o * speed)
    let by = 0
    let best = -Infinity
    if (o)
      for (let d = -200; d <= 200; d += 8) {
        let v = 0
        for (let i = 0; i < w - hop; i += 8) v += y[o + i] * (x[a + d + i] || 0)
        if (v > best) {
          best = v
          by = d
        }
      }
    for (let i = 0; i < w; i++) y[o + i] += (x[a + by + i] || 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / w)) * 0.5
  }
  return y
}

/** A 16-bit mono WAV file. */
export function wavFile(x: Float32Array, rate = MUSIC_RATE): Uint8Array<ArrayBuffer> {
  const d = new DataView(new ArrayBuffer(44 + x.length * 2))
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) d.setUint8(at + i, s.charCodeAt(i))
  }
  text(0, 'RIFF')
  d.setUint32(4, 36 + x.length * 2, true)
  text(8, 'WAVEfmt ')
  d.setUint32(16, 16, true)
  d.setUint16(20, 1, true)
  d.setUint16(22, 1, true)
  d.setUint32(24, rate, true)
  d.setUint32(28, rate * 2, true)
  d.setUint16(32, 2, true)
  d.setUint16(34, 16, true)
  text(36, 'data')
  d.setUint32(40, x.length * 2, true)
  for (let i = 0; i < x.length; i++) d.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), true)
  return new Uint8Array(d.buffer)
}
