/**
 * Sound maths shared by the singing parts (version 1.16): pure functions on samples, so the checks can
 * read them without a browser. Nothing here touches the microphone, a file or the page.
 */

export const dbOf = (x: number): number => 20 * Math.log10(Math.max(1e-9, x))
export const gainOf = (db: number): number => 10 ** (db / 20)
export const hzOf = (semitone: number): number => 440 * 2 ** ((semitone - 69) / 12)
export const semitoneOf = (hz: number): number => 69 + 12 * Math.log2(hz / 440)

/** The value `share` of the way up the sorted numbers (0.5 is the middle one); NaN when there are none. */
export function quantile(xs: ArrayLike<number>, share: number): number {
  const s = Float64Array.from(xs).sort()
  return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * share))] : NaN
}
export const median = (xs: ArrayLike<number>): number => quantile(xs, 0.5)

export function rms(x: Float32Array, from = 0, to = x.length): number {
  let s = 0
  for (let i = from; i < to; i++) s += x[i] * x[i]
  return Math.sqrt(s / Math.max(1, to - from))
}

export function pow2(n: number): number {
  let p = 1
  while (p < n) p <<= 1
  return p
}

const turns = new Map<number, { cos: Float64Array; sin: Float64Array }>()

/** In-place radix-2 FFT; the inverse is scaled, so there and back gives the same numbers. */
export function fft(re: Float64Array, im: Float64Array, inverse = false): void {
  const n = re.length
  let t = turns.get(n)
  if (!t) {
    const cos = new Float64Array(n / 2)
    const sin = new Float64Array(n / 2)
    for (let i = 0; i < n / 2; i++) {
      cos[i] = Math.cos((2 * Math.PI * i) / n)
      sin[i] = -Math.sin((2 * Math.PI * i) / n)
    }
    turns.set(n, (t = { cos, sin }))
  }
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      const a = re[i]
      re[i] = re[j]
      re[j] = a
      const b = im[i]
      im[i] = im[j]
      im[j] = b
    }
  }
  const way = inverse ? -1 : 1
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1
    const step = n / len
    for (let i = 0; i < n; i += len)
      for (let k = 0, q = 0; k < half; k++, q += step) {
        const a = i + k
        const b = a + half
        const c = t.cos[q]
        const s = way * t.sin[q]
        const xr = re[b] * c - im[b] * s
        const xi = re[b] * s + im[b] * c
        re[b] = re[a] - xr
        im[b] = im[a] - xi
        re[a] += xr
        im[a] += xi
      }
  }
  if (inverse)
    for (let i = 0; i < n; i++) {
      re[i] /= n
      im[i] /= n
    }
}

/** x played through h (a room, a filter), as long as x. */
export function convolve(x: Float32Array, h: Float32Array): Float32Array {
  const size = pow2(Math.max(4096, h.length * 2))
  const step = size - h.length + 1
  const hr = new Float64Array(size)
  const hi = new Float64Array(size)
  hr.set(h)
  fft(hr, hi)
  const out = new Float32Array(x.length)
  const re = new Float64Array(size)
  const im = new Float64Array(size)
  for (let s = 0; s < x.length; s += step) {
    re.fill(0)
    im.fill(0)
    re.set(x.subarray(s, Math.min(x.length, s + step)))
    fft(re, im)
    for (let i = 0; i < size; i++) {
      const a = re[i] * hr[i] - im[i] * hi[i]
      im[i] = re[i] * hi[i] + im[i] * hr[i]
      re[i] = a
    }
    fft(re, im, true)
    for (let i = 0; i < size && s + i < out.length; i++) out[s + i] += re[i]
  }
  return out
}

/** b0, b1, b2, a1, a2 of one filter step. */
export type Biquad = readonly [number, number, number, number, number]
export type FilterKind = 'low' | 'high' | 'band' | 'peak' | 'lowShelf' | 'highShelf'

export function biquad(kind: FilterKind, rate: number, hz: number, q: number = Math.SQRT1_2, db = 0): Biquad {
  const w = (2 * Math.PI * hz) / rate
  const c = Math.cos(w)
  const al = Math.sin(w) / (2 * q)
  const A = 10 ** (db / 40)
  let b: [number, number, number]
  let a: [number, number, number] = [1 + al, -2 * c, 1 - al]
  if (kind === 'low') b = [(1 - c) / 2, 1 - c, (1 - c) / 2]
  else if (kind === 'high') b = [(1 + c) / 2, -(1 + c), (1 + c) / 2]
  else if (kind === 'band') b = [al, 0, -al]
  else if (kind === 'peak') {
    b = [1 + al * A, -2 * c, 1 - al * A]
    a = [1 + al / A, -2 * c, 1 - al / A]
  } else {
    const s = 2 * Math.sqrt(A) * al
    const up = kind === 'highShelf' ? 1 : -1
    b = [A * (A + 1 + up * (A - 1) * c + s), -2 * up * A * (A - 1 + up * (A + 1) * c), A * (A + 1 + up * (A - 1) * c - s)]
    a = [A + 1 - up * (A - 1) * c + s, 2 * up * (A - 1 - up * (A + 1) * c), A + 1 - up * (A - 1) * c - s]
  }
  return [b[0] / a[0], b[1] / a[0], b[2] / a[0], a[1] / a[0], a[2] / a[0]]
}

/** x through each filter in turn (a new array; x is left as it was). */
export function filter(x: Float32Array, steps: readonly Biquad[]): Float32Array {
  const out = Float32Array.from(x)
  for (const [b0, b1, b2, a1, a2] of steps) {
    let x1 = 0
    let x2 = 0
    let y1 = 0
    let y2 = 0
    for (let i = 0; i < out.length; i++) {
      const v = out[i]
      const y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
      x2 = x1
      x1 = v
      y2 = y1
      y1 = y
      out[i] = y
    }
  }
  return out
}

export interface Slower {
  rate: number
  /** Seconds the slowed-down sound runs behind. */
  delay: number
  push: (x: Float32Array) => Float32Array
}

/**
 * A slowed-down copy of a sound as it comes in: a low-pass, then every nth sample. It remembers where it
 * was, so the pieces can be any size. `cut` (Hz) takes more off the top than the new rate needs.
 */
export function slower(rate: number, want: number, cut = 0): Slower {
  const n = Math.max(1, Math.round(rate / want))
  if (n === 1 && !cut) return { rate, delay: 0, push: (x) => x }
  const taps = (cut ? 24 : 16) * n + 1
  const h = new Float32Array(taps)
  let sum = 0
  for (let i = 0; i < taps; i++) {
    const k = i - (taps - 1) / 2
    const c = cut ? cut / rate : 0.42 / n
    h[i] = (k === 0 ? 2 * c : Math.sin(2 * Math.PI * c * k) / (Math.PI * k)) * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (taps - 1)))
    sum += h[i]
  }
  for (let i = 0; i < taps; i++) h[i] /= sum
  let tail = new Float32Array(taps - 1)
  let skip = 0
  return {
    rate: rate / n,
    delay: (taps - 1) / 2 / rate,
    push(x) {
      const buf = new Float32Array(tail.length + x.length)
      buf.set(tail)
      buf.set(x, tail.length)
      const out = new Float32Array(Math.max(0, Math.ceil((x.length - skip) / n)))
      let o = 0
      let i = skip
      for (; i < x.length; i += n) {
        let s = 0
        for (let j = 0; j < taps; j++) s += h[j] * buf[i + j]
        out[o++] = s
      }
      skip = i - x.length
      tail = buf.slice(buf.length - tail.length)
      return out.subarray(0, o)
    },
  }
}

/** 16-bit PCM WAV bytes. */
export function wavBytes(channels: readonly Float32Array[], rate: number): ArrayBuffer {
  const n = channels[0]?.length ?? 0
  const c = channels.length
  const buf = new ArrayBuffer(44 + n * c * 2)
  const v = new DataView(buf)
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i))
  }
  text(0, 'RIFF')
  v.setUint32(4, 36 + n * c * 2, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, c, true)
  v.setUint32(24, rate, true)
  v.setUint32(28, rate * c * 2, true)
  v.setUint16(32, c * 2, true)
  v.setUint16(34, 16, true)
  text(36, 'data')
  v.setUint32(40, n * c * 2, true)
  const out = new Int16Array(buf, 44)
  for (let i = 0, k = 0; i < n; i++) for (let j = 0; j < c; j++) out[k++] = Math.round(Math.max(-1, Math.min(1, channels[j][i] || 0)) * 32767)
  return buf
}

/** The samples of a 16-bit PCM WAV; null when it isn't one. */
export function readWav(bytes: ArrayBuffer): { rate: number; channels: Float32Array<ArrayBuffer>[] } | null {
  if (bytes.byteLength < 44) return null
  const v = new DataView(bytes)
  const id = (at: number) => String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3))
  if (id(0) !== 'RIFF' || id(8) !== 'WAVE') return null
  let rate = 0
  let c = 0
  for (let p = 12; p + 8 <= bytes.byteLength; ) {
    const size = v.getUint32(p + 4, true)
    if (id(p) === 'fmt ') {
      if (v.getUint16(p + 8, true) !== 1 || v.getUint16(p + 22, true) !== 16) return null
      c = v.getUint16(p + 10, true)
      rate = v.getUint32(p + 12, true)
    }
    if (id(p) === 'data') {
      if (!c || !rate) return null
      const n = Math.floor(Math.min(size, bytes.byteLength - p - 8) / 2 / c)
      const channels = Array.from({ length: c }, () => new Float32Array(n))
      for (let i = 0; i < n; i++) for (let j = 0; j < c; j++) channels[j][i] = v.getInt16(p + 8 + (i * c + j) * 2, true) / 32768
      return { rate, channels }
    }
    p += 8 + size + (size & 1)
  }
  return null
}
