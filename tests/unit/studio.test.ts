/**
 * Version 1.16: hearing her singing back. What is promised, on made-up voices whose every note is known:
 *  - It never makes a recording worse: no soft note is swallowed, no click is added, the music never sounds twice,
 *    and a place in time is only called exact when it is.
 *  - Studio sound: the room between phrases is much quieter, notes are nearer each other in loudness.
 *  - On or off, it comes out equally loud, with no peak over the top, and in time with the music.
 *  - A silent, tiny, clipped or broken recording gives something sensible, and never a blast of hiss.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { biquad, dbOf, filter, gainOf, median, rms } from '../../src/model/dsp'
import { cleanVoice, hearBack, loudness, STUDIO, type BackIn, type BackOut } from '../../src/model/studio'
import { takeTrackOut } from '../../src/model/take-line-up'
import { rng } from '../fixtures/made-up-singer'
import { madeUpTake, type Scene } from '../fixtures/made-up-take'

type Take = ReturnType<typeof madeUpTake>
const kept = new Map<string, Take>()
/** Making one takes longer than reading it, so each is made once. */
const scene = (o: Scene): Take => {
  const key = JSON.stringify(o)
  if (!kept.has(key)) kept.set(key, madeUpTake(o))
  return kept.get(key)!
}
/** The iPad's speaker was in the microphone, 8 dB under her. */
const speaker = () => scene({ seconds: 10, seed: 12, leak: -8, delay: 0.183 })
/** The same take with the music this much louder in it (dB), with or without her. */
function louder(t: Take, db: number, her = 1): Take {
  const its = t.its.map((v) => v * gainOf(db))
  return { ...t, its, take: t.take.map((_, i) => t.hers[i] * her + t.room[i] + its[i]) }
}
const asked = (t: Take, more: Partial<BackIn> = {}): BackIn => ({
  take: t.take, rate: t.rate, music: t.music, musicAt: t.musicAt, late: t.delay + 0.0015, nudge: 0, quiet: t.quiet, lead: t.lead, studio: true, ...more,
})
/** The same question is only worked out once. */
const answers = new Map<Take, Map<string, BackOut>>()
function back(t: Take, more: { studio?: boolean; late?: number | null; nudge?: number; music?: null } = {}): BackOut {
  const mine = answers.get(t) ?? new Map<string, BackOut>()
  answers.set(t, mine)
  const key = JSON.stringify(more)
  if (!mine.has(key)) mine.set(key, hearBack(asked(t, more)))
  return mine.get(key)!
}
/** The highest it reaches between samples too. */
function peak(out: BackOut): number {
  let top = 0
  for (const x of out.channels)
    for (let i = 8; i < x.length - 8; i++) {
      if (Math.abs(x[i]) < 0.6 && Math.abs(x[i + 1]) < 0.6) continue
      for (const u of [0, 0.25, 0.5, 0.75]) {
        let s = 0
        for (let j = -7; j <= 8; j++) s += x[i + j] * (j === u ? 1 : (Math.sin(Math.PI * (j - u)) / (Math.PI * (j - u))) * (0.5 + 0.5 * Math.cos((Math.PI * (j - u)) / 8.5)))
        top = Math.max(top, Math.abs(s))
      }
    }
  return dbOf(top)
}
/** Where `find` sits in x: the lag (seconds) at which the two go together best, within a tenth of a second of `near`. */
function lag(x: Float32Array, find: Float32Array, near: number, rate: number): number {
  const n = rate * 6
  let best = 0
  let at = 0
  for (let l = Math.round((near - 0.1) * rate); l < (near + 0.1) * rate; l += 8) {
    let s = 0
    for (let i = rate; i < n; i += 7) s += x[i] * (find[i + l] || 0)
    if (s > best) [best, at] = [s, l]
  }
  return at / rate
}
/** How loud each of her longer notes is before and after, in dB. */
const notes = (t: Take, was: Float32Array, is: Float32Array) =>
  t.notes.filter((n) => n.dur > 0.12).map((n) => {
    const [a, b] = [n.t + 0.03, n.t + n.dur].map((s) => Math.round((s + t.musicAt + t.delay) * t.rate))
    return { at: n.t, was: dbOf(rms(was, a, b)), is: dbOf(rms(is, a, b)) }
  })
const spread = (xs: number[]) => Math.sqrt(xs.reduce((a, v) => a + (v - xs.reduce((p, q) => p + q, 0) / xs.length) ** 2, 0) / xs.length)

describe('loudness', () => {
  it('is measured as everyone measures it, at any rate', () => {
    for (const rate of [44100, 48000]) {
      const x = Float32Array.from({ length: rate * 3 }, (_, i) => Math.sin((2 * Math.PI * 997 * i) / rate))
      // One full-scale tone out of one of two speakers is -3 LUFS by definition; out of both it is 3 more.
      expect(loudness([x, new Float32Array(x.length)], rate)).toBeCloseTo(-3.01, 1)
      expect(loudness([x], rate)).toBeCloseTo(0, 1)
      const half = x.map((v, i) => (i < rate ? v * 0.1 : 0))
      expect(loudness([half, half], rate)).toBeGreaterThan(-22)
    }
    expect(loudness([new Float32Array(48000)], 48000)).toBe(-Infinity)
  })
})

describe('Studio sound', () => {
  // The last number: how much nearer each other her notes must come, as a share of how far apart they were.
  const cases: [string, Scene, number][] = [
    ['an ordinary room', { seconds: 10, seed: 2 }, 0.7],
    ['a breathy voice in a noisy room', { seconds: 10, seed: 4, kid: 1, noise: 0.005 }, 0.7],
    ['a verse sung 20 dB softer', { seconds: 12, seed: 5, soft: { from: 5, to: 10, db: -20 } }, 0.55],
    ['rapping without a stop, half of it softly', { seconds: 10, seed: 8, does: 'raps', soft: { from: 5, to: 10, db: -16 } }, 0.6],
  ]
  const cleaned = new Map<Take, Float32Array>()
  const clean = (t: Take) => {
    if (!cleaned.has(t)) cleaned.set(t, cleanVoice(t.take, t.rate))
    return cleaned.get(t)!
  }

  it.each(cases)('%s: no note is swallowed, and notes are nearer each other', (_, o, nearer) => {
    const t = scene(o)
    const y = clean(t)
    const all = notes(t, t.take, y)
    const usual = median(all.map((n) => n.is - n.was))
    // A note softer than usual comes out no softer than it went in, against the rest.
    const [wasUsual, isUsual] = [median(all.map((n) => n.was)), median(all.map((n) => n.is))]
    const soft = all.filter((n) => n.was < wasUsual)
    expect(Math.min(...soft.map((n) => n.is - n.was - usual))).toBeGreaterThan(-4)
    // Loud notes are held back, but only down to the others; the first soft syllable after a loud half is still on its way up.
    expect(Math.min(...all.map((n) => n.is - isUsual - Math.min(0, n.was - wasUsual)))).toBeGreaterThan(-7)
    expect(spread(all.map((n) => n.is))).toBeLessThan(spread(all.map((n) => n.was)) * nearer)
  })

  it('makes the room between her phrases at least 18 dB quieter against her', () => {
    for (const [, o] of cases.slice(0, 2)) {
      const t = scene(o)
      const y = clean(t)
      const [a, b] = t.quiet.map((s) => Math.round(s * t.rate))
      const under = (x: Float32Array) => median(notes(t, x, x).map((n) => n.is)) - dbOf(rms(x, a, b))
      expect(under(y) - under(t.take)).toBeGreaterThan(18)
    }
  })

  it('softens s-sounds that jump out, and leaves her voice in balance', () => {
    const t = scene(cases[0][1])
    const r = rng(3)
    const hiss = filter(new Float32Array(t.take.length).map(() => r.gauss()), [biquad('high', t.rate, 6000)])
    const take = t.take.slice()
    const places = [3.9, 5.1, 6.6, 8.2, 9.7, 10.8].map((s) => Math.round(s * t.rate))
    const long = Math.round(0.09 * t.rate)
    for (const p of places) for (let i = 0; i < long; i++) take[p + i] += hiss[p + i] * 0.08 * Math.sin((Math.PI * i) / long)
    const top = (x: Float32Array) => {
      const y = filter(x, [biquad('high', t.rate, 5500), biquad('high', t.rate, 5500)])
      return median(places.map((p) => dbOf(rms(y, p, p + long)))) - median(notes(t, x, x).map((n) => n.is))
    }
    const [was, is] = [top(take), top(cleanVoice(take, t.rate))]
    const without = { ...STUDIO }
    STUDIO.sMost = 0
    const plain = top(cleanVoice(take, t.rate))
    Object.assign(STUDIO, without)
    expect(is).toBeLessThan(was)
    expect(is).toBeLessThan(plain - 3)
  })

  it('doesn’t take a sound that never stops for a gap between phrases', () => {
    const held = Float32Array.from({ length: 3 * 48000 }, (_, i) => [220, 440, 660, 880].reduce((all, f) => all + 0.05 * Math.sin((2 * Math.PI * f * i) / 48000), 0))
    expect(dbOf(rms(cleanVoice(held, 48000), 48000, 96000) / rms(held))).toBeGreaterThan(-14)
  })

  it('puts a little echo and two faint doubles behind her, and no more', () => {
    const rate = 48000
    const r = rng(3)
    // Many notes at once: a room answers some more than others.
    const chord = [290, 330, 415, 520, 660, 840, 1050, 1410]
    const held = (s: number) => (s > 1.5 && s < 2.5 ? chord.reduce((all, f) => all + 0.03 * Math.sin(2 * Math.PI * f * s), 0) * Math.min(1, (s - 1.5) * 100, (2.5 - s) * 100) : 0)
    const take = Float32Array.from({ length: 4 * rate }, (_, i) => 1e-4 * (r() - 0.5) + held(i / rate))
    const out = hearBack({ take, rate, music: null, musicAt: 0.9, late: 0, nudge: 0, quiet: [0, 0.8], lead: [0.9, 1.4], studio: true })
    const after = (from: number, to: number) => {
      const power = (a: number, b: number) => out.channels.reduce((all, x) => all + rms(x, Math.round(a * rate), Math.round(b * rate)) ** 2, 0)
      return 10 * Math.log10(power(2.5 + from, 2.5 + to) / power(1.6, 2.4))
    }
    const heard = [after(0, 0.02), after(0.1, 0.3), after(0.8, 0.9)]
    expect(heard[0]).toBeLessThan(-8)
    expect(heard[1]).toBeLessThan(-17)
    expect(heard[1]).toBeGreaterThan(-24)
    expect(heard[2]).toBeLessThan(-45)
    // Each ear hears an echo of its own.
    const [l, r2] = out.channels.map((x) => x.subarray(2.6 * rate, 2.8 * rate))
    expect(l.reduce((all, v, i) => all + v * r2[i], 0) / l.length / (rms(l) * rms(r2))).toBeLessThan(0.6)
  })

  it('moves no note: the doubles are there, and within 10 cents of her, and her voice keeps its colour', () => {
    const rate = 48000
    const r = rng(3)
    const tones = [440, 3400]
    const take = Float32Array.from({ length: 7 * rate }, (_, i) => 1e-4 * (r() - 0.5) + (i > 1.5 * rate ? tones.reduce((all, f) => all + 0.05 * Math.sin((2 * Math.PI * f * i) / rate), 0) * Math.min(1, (i / rate - 1.5) * 100) : 0))
    const without = { ...STUDIO }
    // What is left between the two sides is then only the doubles.
    STUDIO.echo = -90
    const [a, b] = hearBack({ take, rate, music: null, musicAt: 0.9, late: 0, nudge: 0, quiet: [0, 0.8], lead: [0.9, 1.4], studio: true }).channels
    Object.assign(STUDIO, without)
    /** One tone at this second: how strong, and where in its turn. */
    const tone = (x: (i: number) => number, f: number, at: number) => {
      let [re, im] = [0, 0]
      for (let i = Math.round(at * rate); i < Math.round((at + 0.1) * rate); i++) {
        re += x(i) * Math.cos((2 * Math.PI * f * i) / rate)
        im -= x(i) * Math.sin((2 * Math.PI * f * i) / rate)
      }
      return { size: Math.hypot(re, im), turn: Math.atan2(im, re) }
    }
    const side = (i: number) => a[i] - b[i]
    const all = Array.from({ length: 45 }, (_, i) => tone(side, 440, 2 + i / 10))
    const most = Math.max(...all.map((v) => v.size))
    const doubled = dbOf(most / tone((i) => a[i] + b[i], 440, 4).size)
    expect(doubled).toBeGreaterThan(-30)
    expect(doubled).toBeLessThan(-10)
    // Where the two doubles go together: where they cancel, there is no telling.
    const off = all.slice(1).flatMap((v, i) => {
      const turned = v.turn - all[i].turn
      return Math.min(v.size, all[i].size) < 0.7 * most ? [] : [Math.abs(1200 * Math.log2(1 + Math.atan2(Math.sin(turned), Math.cos(turned)) / (2 * Math.PI * 0.1 * 440)))]
    })
    expect(off.length).toBeGreaterThan(5)
    expect(Math.max(...off)).toBeLessThan(10)
    const against = (f: number) => dbOf(tone((i) => a[i] + b[i], f, 4).size / tone((i) => a[i] + b[i], 440, 4).size)
    expect(against(3400)).toBeGreaterThan(-1)
    expect(against(3400)).toBeLessThan(6)
  })

  it('adds no clicks: a pure tone that starts, stops and jumps in loudness stays pure', () => {
    const rate = 48000
    const r = rng(4)
    const x = new Float32Array(12 * rate).map(() => 3e-5 * (r() - 0.5))
    for (const [a, b, db] of [[1, 2, -10], [2.3, 2.6, -30], [2.9, 4, -12], [4.05, 5, -34], [5.1, 6, -8], [7.2, 9, -20], [9.2, 9.35, -9], [9.6, 11.95, -14]])
      for (let i = Math.round(a * rate); i < Math.round(b * rate); i++) {
        const edge = Math.max(0, Math.min(1, (i / rate - a) / 0.05, (b - i / rate) / 0.05))
        x[i] += gainOf(db) * Math.sin((2 * Math.PI * 330 * i) / rate) * Math.sin((Math.PI / 2) * edge) ** 2
      }
    const crackle = (y: Float32Array) => {
      const h = filter(y, [biquad('high', rate, 5000), biquad('high', rate, 5000), biquad('high', rate, 5000)])
      return dbOf(Math.max(...[...Array(120).keys()].map((k) => h.subarray(k * 4800, (k + 1) * 4800).reduce((m, v) => Math.max(m, Math.abs(v)), 0)))) - dbOf(y.reduce((m, v) => Math.max(m, Math.abs(v)), 0))
    }
    const clean = cleanVoice(x, rate)
    expect(crackle(clean)).toBeLessThan(-75)
    // The loudest note is held back without a growl: that would put in three times its pitch as well.
    const at = (f: number) => {
      const some = [...clean.subarray(5.4 * rate, 5.7 * rate)]
      return Math.hypot(...[Math.cos, Math.sin].map((turn) => some.reduce((all, v, i) => all + v * turn((2 * Math.PI * f * i) / rate), 0)))
    }
    expect(dbOf(at(990) / at(330))).toBeLessThan(-50)
    const q = { take: x, rate, musicAt: 1.45, late: 0.05, nudge: 0, quiet: [0, 0.9] as [number, number], lead: [1.45, 1.5] as [number, number] }
    // A part cut out of the middle of a song, over a note she is already holding when it starts and still holds when it ends.
    const music = [0, 1].map((c) => Float32Array.from({ length: 6 * rate }, (_, i) => 0.4 * Math.cos((2 * Math.PI * (200 + c) * i) / rate)))
    for (const studio of [true, false]) {
      const [out] = hearBack({ ...q, music, studio }).channels
      expect(crackle(out), String(studio)).toBeLessThan(-60)
      // Her last note goes on past the end of the part, and fades: a quarter of a second later it is still heard.
      expect(dbOf(rms(out, Math.round(6.2 * rate), Math.round(6.3 * rate))), String(studio)).toBeGreaterThan(-45)
    }
  })
})

describe('her voice and her track together', () => {
  const t = () => scene({ seconds: 10, seed: 2 })

  it('are in time: what she sang on a beat is heard on it, and Sooner brings it sooner', () => {
    for (const [studio, nudge] of [[true, 0], [false, 0], [false, 0.04]] as const) {
      const out = back(t(), { studio, nudge })
      const hers = t().hers.subarray(Math.round(t().musicAt * t().rate))
      const both = out.channels[0].map((v, i) => v + out.channels[1][i])
      expect(Math.abs(lag(both, hers, t().delay + nudge, t().rate) - t().delay - nudge - 0.0015), `${studio} ${nudge}`).toBeLessThan(0.002)
      expect(out).toMatchObject({ by: 'given', musicInTake: false })
      expect(out.late).toBeCloseTo(t().delay + 0.0015, 6)
    }
  })

  it('with Studio sound off, are only her voice as it was and the music as it was', () => {
    const x = asked(t(), { studio: false })
    const out = back(t(), { studio: false, nudge: 0 })
    const n = t().music[0].length - 4800
    const a = Math.round(x.musicAt * x.rate) + Math.round(x.late! * x.rate)
    // Two loudnesses are all there is to find.
    const [v, m, o] = [t().take.subarray(a), t().music[0], out.channels[0]]
    let [vv, mm, vm, vo, mo] = [0, 0, 0, 0, 0]
    for (let i = 4800; i < n; i++) {
      vv += v[i] * v[i]
      mm += m[i] * m[i]
      vm += v[i] * m[i]
      vo += v[i] * o[i]
      mo += m[i] * o[i]
    }
    const g = (vo * mm - mo * vm) / (vv * mm - vm * vm)
    const h = (mo * vv - vo * vm) / (vv * mm - vm * vm)
    let rest = 0
    for (let i = 4800; i < n; i++) rest += (o[i] - g * v[i] - h * m[i]) ** 2
    expect(g).toBeGreaterThan(0)
    expect(h).toBeGreaterThan(0)
    expect(dbOf(Math.sqrt(rest / (n - 4800)) / rms(o))).toBeLessThan(-30)
    // Each side has its own side of the music, and she is in the middle.
    const side = o.map((s, i) => s - out.channels[1][i] - h * ((m[i] || 0) - (t().music[1][i] || 0)))
    expect(dbOf(rms(side, 4800, n) / rms(o))).toBeLessThan(-60)
    expect(loudness([v.subarray(0, n).map((s) => s * g)], x.rate) - loudness(t().music.map((c) => c.map((s) => s * h)), x.rate)).toBeCloseTo(STUDIO.over, 0)
  })

  it('come out equally loud, on or off, file or YouTube, with no peak over the top', () => {
    for (const out of [back(t(), { studio: true, nudge: 0 }), back(t(), { studio: false, nudge: 0 }), back(t(), { studio: true, music: null }), back(t(), { studio: false, music: null })]) {
      expect(out.channels).toHaveLength(2)
      expect(Math.abs(loudness(out.channels, t().rate) + 16)).toBeLessThan(0.5)
      expect(peak(out)).toBeLessThan(-1.4)
    }
  })

  it('stay under the top between samples too, with cymbals as loud as they come', () => {
    const r = rng(6)
    const crash = Float32Array.from({ length: 3 * 48000 }, (_, i) => 0.25 * r.gauss() * Math.exp(-(i % 12000) / 900))
    const out = hearBack({ ...asked(t()), music: [crash], studio: false })
    expect(peak(out)).toBeLessThan(-1.2)
  })

  it('guesses how late she is only when nobody knows, and says so', () => {
    expect(back(t(), { studio: false, late: null })).toMatchObject({ by: 'guess', late: STUDIO.guess, musicInTake: false })
  })
})

describe('when the iPad’s own speaker was in the microphone', () => {
  /** How much of the clean track is laid over the take, against what the take itself gives (0: none of it). */
  const laidOver = (t: Take, out: BackOut, heard: Float32Array) => {
    const a = Math.round((t.musicAt + out.late) * t.rate)
    const o = out.channels[0]
    let [so, ss] = [0, 0]
    for (let i = 4800; i < t.music[0].length - 4800; i++) {
      so += o[i] * heard[a + i]
      ss += heard[a + i] ** 2
    }
    let rest = 0
    for (let i = 4800; i < t.music[0].length - 4800; i++) rest += (o[i] - (so / ss) * heard[a + i]) ** 2
    return dbOf(Math.sqrt(rest / (t.music[0].length - 9600)) / rms(o))
  }
  /** Before she starts (or in a pause, in seconds of the part) there is only music: what is in the mix there besides the clean track, against the clean track. */
  const second = (t: Take, out: BackOut, studio: boolean, [from, to] = [0.2, t.notes[0].t - 0.2]) => {
    const m = filter(t.music[0], studio ? [biquad('peak', t.rate, 2800, 0.7, -2)] : [])
    const [a, b] = [Math.round(from * t.rate), Math.round(to * t.rate)]
    let [mo, mm] = [0, 0]
    for (let i = a; i < b; i++) {
      mo += m[i] * out.channels[0][i]
      mm += m[i] ** 2
    }
    let rest = 0
    for (let i = a; i < b; i++) rest += (out.channels[0][i] - (mo / mm) * m[i]) ** 2
    return 10 * Math.log10(rest / ((mo / mm) ** 2 * mm))
  }

  /** While she sings: how much of the music as the microphone heard it is still in the mix, next to how much of her is. All of it would be 1. */
  const stillThere = (t: Take, out: BackOut) => {
    const a = Math.round((t.musicAt + out.late) * t.rate)
    const o = out.channels[0]
    const parts = [t.music[0], t.its.subarray(a), t.hers.subarray(a)]
    // How much of each of the three gives the mix most nearly: three equations.
    const m = parts.map(() => [0, 0, 0, 0])
    for (let i = 4800; i < t.music[0].length - 4800; i++) {
      if (!(t.f0[Math.floor(i / 48)] > 0)) continue
      for (let p = 0; p < 3; p++) {
        for (let q = 0; q < 3; q++) m[p][q] += parts[p][i] * parts[q][i]
        m[p][3] += o[i] * parts[p][i]
      }
    }
    for (let p = 0; p < 3; p++)
      for (let c = 0; c < 3; c++) {
        if (c === p) continue
        const f = m[c][p] / m[p][p]
        for (let q = p; q < 4; q++) m[c][q] -= f * m[p][q]
      }
    return m[1][3] / m[1][1] / (m[2][3] / m[2][2])
  }

  it('finds the exact place by itself, whatever was known before', { timeout: 120_000 }, () => {
    for (const studio of [true, false]) {
      const t = speaker()
      const out = back(t, { late: 0.02, studio })
      expect(out).toMatchObject({ by: 'heard', musicInTake: true })
      expect(Math.abs(out.late - 0.184)).toBeLessThan(0.001)
      const hers = t.hers.subarray(Math.round(t.musicAt * t.rate))
      expect(Math.abs(lag(out.channels[0], hers, 0.183, t.rate) - 0.184)).toBeLessThan(0.002)
    }
  })

  it('Studio sound takes the music out first, so it isn’t heard twice', () => {
    const t = speaker()
    expect(second(t, back(t, { late: 0.02, studio: true }), true)).toBeLessThan(-15)
    expect(Math.abs(stillThere(t, back(t, { late: 0.02, studio: true })))).toBeLessThan(0.12)
  })

  it('nor in a pause in the middle of the song, where what is left of a drum could be taken for her', () => {
    const t = scene({ seconds: 12, seed: 14, leak: -10, soft: { from: 5, to: 8.5, db: -200 } })
    const out = back(t, { late: null, studio: true })
    expect(out.by).toBe('heard')
    expect(second(t, out, true, [5.6, 8.3])).toBeLessThan(-20)
  })

  it('a soft verse is not taken for what is left of the music', () => {
    const t = scene({ seconds: 12, seed: 15, leak: -10, soft: { from: 5, to: 8.5, db: -14 } })
    const { left, music } = takeTrackOut(t.take, t.music[0].map((v, i) => (v + t.music[1][i]) / 2), t.rate, t.musicAt + t.delay + 0.001)
    const all = notes(t, t.hers, cleanVoice(left, t.rate, music)).map((n) => ({ ...n, more: n.is - n.was }))
    const usual = median(all.map((n) => n.more))
    expect(Math.min(...all.filter((n) => n.at >= 5 && n.at < 8.5).map((n) => n.more - usual))).toBeGreaterThan(0)
  })

  it('music with one side upside down is found and taken out all the same', () => {
    const t = speaker()
    const one = t.music[0].map((v, i) => (v + t.music[1][i]) / 2)
    expect(hearBack(asked(t, { music: [one, one.map((v) => -v)] }))).toMatchObject({ by: 'heard', musicInTake: true })
  })

  it('from a television, later than she can be placed, it is her recording from where the music is heard', () => {
    const t = scene({ seconds: 10, seed: 12, leak: -8, delay: 1.1 })
    const out = back(t, { late: null })
    expect(out).toMatchObject({ by: 'guess', musicInTake: true })
    expect(laidOver(t, { ...out, late: 1.101 }, t.take)).toBeLessThan(-30)
  })

  it('what can’t be taken out isn’t brought up again between her phrases', () => {
    const t = louder(speaker(), 6)
    const { left, music } = takeTrackOut(t.take, t.music[0].map((v, i) => (v + t.music[1][i]) / 2), t.rate, t.musicAt + 0.184)
    const [a, b] = [t.musicAt + 0.2, t.musicAt + t.delay + t.notes[0].t - 0.1].map((s) => Math.round(s * t.rate))
    const before = (x: Float32Array) => dbOf(rms(x, a, b)) - median(notes(t, x, x).map((n) => n.is))
    // Told what was taken out, it knows what to look for.
    expect(before(cleanVoice(left, t.rate, music))).toBeLessThan(before(cleanVoice(left, t.rate)) - 5)
  })

  it('off, her recording is played as it is, with no other music over it', () => {
    const t = speaker()
    expect(laidOver(t, back(t, { late: 0.02, studio: false }), t.take)).toBeLessThan(-30)
  })

  it('so faint that nobody would notice, the clean track is laid over it', () => {
    const t = louder(speaker(), -14)
    for (const studio of [true, false]) {
      const out = back(t, { studio, late: null })
      expect(out).toMatchObject({ by: 'heard', musicInTake: true })
      expect(second(t, out, studio)).toBeLessThan(-14)
    }
  })

  it('too loud to take out well, her recording is played as it is, Studio sound or not', () => {
    const moving = scene({ seconds: 7, seed: 14, delay: 0.09, leak: 0, moves: true })
    // The third comes out well by itself, but some would stay as near as her soft notes; the fourth changes too fast to be taken out.
    for (const t of [louder(speaker(), 12), moving, louder(speaker(), 5), louder(moving, -13), louder(moving, -5)]) {
      const out = hearBack(asked(t))
      expect(out.musicInTake).toBe(true)
      expect(laidOver(t, out, t.take)).toBeLessThan(-30)
      expect(Math.abs(loudness(out.channels, t.rate) + 16)).toBeLessThan(0.5)
    }
  })

  it('a child who only listened hears the music, never what is left of it or the hiss turned up', () => {
    const loud = louder(speaker(), 8, 0)
    expect(laidOver(loud, back(loud), loud.take)).toBeLessThan(-30)
    // In a noisy room no more than the hiss is left of the music, and only that is played with the clean track.
    const noisy = { ...speaker(), room: speaker().room.map((v) => v * 5) }
    for (const studio of [true, false]) expect(second(noisy, back(louder(noisy, 6, 0), { studio }), studio, [0.5, 9.5])).toBeLessThan(-20)
    const faint = louder(speaker(), -22, 0)
    const out = back(faint)
    expect(Math.abs(loudness(out.channels, faint.rate) + 16)).toBeLessThan(0.5)
    // Half a second after the music there is only the room.
    expect(dbOf(rms(out.channels[0], Math.round(10.35 * faint.rate), Math.round(10.6 * faint.rate)))).toBeLessThan(-55)
  })

  it('when the sound jumped half way it says nothing for sure, and lays nothing over it', () => {
    for (const [t, studio] of [[speaker(), true], [louder(speaker(), -14), false]] as const) {
      const take = t.take.slice()
      const half = Math.round(7.5 * t.rate)
      take.copyWithin(half + 2880, half, take.length - 2880)
      const out = hearBack(asked(t, { take, late: null, studio }))
      expect(out).toMatchObject({ by: 'guess', musicInTake: true })
      // It was put where one of the two halves fits; either way, only her recording is in there.
      expect(Math.min(laidOver(t, { ...out, late: 0.184 }, take), laidOver(t, { ...out, late: 0.244 }, take))).toBeLessThan(-30)
    }
  })
})

describe('with the music from YouTube', () => {
  it('through headphones she is heard by herself, from the start of the take', () => {
    const t = scene({ seconds: 10, seed: 2 })
    const out = back(t, { studio: true, music: null })
    expect(out.musicInTake).toBe(false)
    expect(lag(out.channels[0].subarray(Math.round(2.5 * t.rate)), t.hers.subarray(Math.round(2.5 * t.rate)), 0, t.rate)).toBeLessThan(0.002)
    expect(out.channels[0].length).toBeGreaterThan(t.take.length)
  })

  it('through the speaker her recording is left alone, on or off, and it says the music is in there', () => {
    for (const t of [louder(speaker(), -12), louder(speaker(), 5)]) {
      const [on, off] = [true, false].map((studio) => back(t, { music: null, studio }))
      expect(on.musicInTake).toBe(true)
      expect(off.musicInTake).toBe(true)
      expect(on.channels[0].every((v, i) => v === off.channels[0][i])).toBe(true)
      const g = on.channels[0][96000] / t.take[96000]
      expect(on.channels[0].subarray(4800, 96000).every((v, i) => Math.abs(v - t.take[i + 4800] * g) < 1e-3)).toBe(true)
    }
  })

  it('when she starts at once, her quietest moments tell; with nothing to go by it is left alone', () => {
    const none: [number, number] = [2.4, 2.4]
    const dry = scene({ seconds: 10, seed: 2 })
    const wet = louder(speaker(), 5)
    expect(hearBack(asked(dry, { music: null, lead: none })).musicInTake).toBe(false)
    expect(hearBack(asked(wet, { music: null, lead: none })).musicInTake).toBe(true)
    expect(hearBack(asked(dry, { music: null, lead: none, quiet: [0, 0] })).musicInTake).toBe(true)
  })
})

describe('what the page can offer her', () => {
  it('knows when her voice can be moved, and when Studio sound did anything', () => {
    const dry = scene({ seconds: 10, seed: 2 })
    const wet = louder(speaker(), -12)
    const loud = louder(speaker(), 5)
    const nobody = { ...dry, take: dry.take.map((_, i) => 1e-4 * Math.sin(i * i)) }
    const says = (t: typeof dry, more: Parameters<typeof back>[1]) => {
      const { withTrack, touched } = back(t, more)
      return { withTrack, touched }
    }
    expect(says(dry, { studio: true })).toEqual({ withTrack: true, touched: true })
    expect(says(dry, { studio: false })).toEqual({ withTrack: true, touched: false })
    expect(says(wet, { studio: true })).toEqual({ withTrack: true, touched: true })
    // The speaker as loud as her: her recording as it is, both ways.
    for (const studio of [true, false]) expect(says(loud, { studio })).toEqual({ withTrack: false, touched: false })
    expect(says(nobody, { studio: true })).toEqual({ withTrack: true, touched: false })
    // From YouTube there is nothing to lay under her.
    expect(says(dry, { studio: true, music: null })).toEqual({ withTrack: false, touched: true })
    expect(says(wet, { studio: true, music: null })).toEqual({ withTrack: false, touched: false })
  })
})

describe('one line of a long part', () => {
  const rate = 48000
  const from = 20 * rate
  const long = 1.2 * rate
  /** Forty seconds in which she sings for a little over one. */
  const little = () => {
    const [t, empty] = [scene({ seconds: 10, seed: 2 }), scene({ seconds: 10, seed: 12, leak: -8, delay: 0.183 }).room]
    const take = Float32Array.from({ length: 40 * rate }, (_, i) => empty[i % empty.length])
    const first = Math.round((t.musicAt + t.delay + t.notes[0].t) * rate)
    for (let i = 0; i < long; i++) take[from + i] += t.hers[first + i] * Math.min(1, i / 480, (long - i) / 480)
    return take
  }

  it('is heard as well as a whole one, on or off, file or YouTube', () => {
    const take = little()
    const { music } = scene({ seconds: 10, seed: 2 })
    const track = music.map((m) => Float32Array.from({ length: 37 * rate }, (_, i) => m[i % (9 * rate)]))
    const was = rms(take, from, from + long)
    for (const studio of [true, false]) {
      const x = { take, rate, musicAt: 2, late: 0, nudge: 0, quiet: [0.2, 1.8] as [number, number], lead: [2, 6] as [number, number], studio }
      const alone = hearBack({ ...x, music: null })
      expect(dbOf(rms(alone.channels[0], from, from + long) / was), String(studio)).toBeGreaterThan(8)
      expect(Math.abs(loudness(alone.channels, rate) + 16), String(studio)).toBeLessThan(0.5)
      if (!studio) continue
      const [both] = hearBack({ ...x, music: track }).channels
      let [all, her] = [0, 0]
      for (let i = 0; i < long; i++) {
        all += both[from - 2 * rate + i] * take[from + i]
        her += take[from + i] ** 2
      }
      expect(dbOf(all / her), String(studio)).toBeGreaterThan(8)
    }
  })

  it('one word of it is left as it is: too little to clean by', () => {
    const take = little()
    take.copyWithin(from + 0.5 * rate, 5 * rate, 5 * rate + long)
    const [on, off] = [true, false].map((studio) => hearBack({ take, rate, music: null, musicAt: 2, late: 0, nudge: 0, quiet: [0.2, 1.8], lead: [2, 6], studio }))
    expect(on.channels[0].every((v, i) => v === off.channels[0][i])).toBe(true)
    expect(rms(on.channels[0], from, from + 0.4 * rate)).toBeGreaterThan(rms(take, from, from + 0.4 * rate) * 0.9)
  })
})

describe('odd recordings', () => {
  const t = () => scene({ seconds: 3, seed: 62, waits: 0.4 })
  /** Two sides, never over the top, and no click at either end. */
  const fine = ({ channels: [a, b, ...more] }: BackOut) =>
    more.length === 0 && a !== b && a.length === b.length && [a, b].every((c) => c.every((v) => Math.abs(v) <= gainOf(-1.4)) && !(Math.abs(c[0]) > 1e-3 || Math.abs(c[c.length - 1]) > 1e-3))
  const hiss = (seconds: number) => {
    const r = rng(5)
    return new Float32Array(seconds * 48000).map(() => 0.002 * (r() - 0.5))
  }

  it('a silent one has the music, and its hiss is never turned up', () => {
    // The last one: blocks that never came, which are dead silence.
    const holes = hiss(6).map((v, i) => (i % 48000 < 6000 ? 0 : v))
    for (const [take, studio] of [[new Float32Array(6 * 48000), true], [hiss(6), true], [hiss(6), false], [holes, true]] as const) {
      const out = hearBack(asked(t(), { take, studio }))
      expect(fine(out)).toBe(true)
      expect(loudness(out.channels, 48000)).toBeCloseTo(-16, 0)
      // After the music there is only what she left: nothing.
      expect(dbOf(rms(out.channels[0], t().music[0].length + 2400))).toBeLessThan(-55)
      expect(dbOf(rms(hearBack(asked(t(), { take, music: null, studio })).channels[0]))).toBeLessThan(-55)
    }
  })

  it.each<[string, () => Partial<BackIn>]>([
    ['nothing at all', () => ({ take: new Float32Array(0) })],
    ['nothing at all, YouTube', () => ({ take: new Float32Array(0), music: null })],
    ['half a second', () => ({ take: t().take.slice(150000, 174000) })],
    ['half a second, YouTube', () => ({ take: t().take.slice(150000, 174000), music: null })],
    ['clipped', () => ({ take: t().take.map((v) => Math.max(-1, Math.min(1, v * 30))) })],
    ['broken numbers', () => ({ take: t().take.map((v, i) => (i % 9999 ? v : NaN)) })],
    ['a broken number in the music', () => ({ music: t().music.map((m) => m.map((v, i) => (i === 9999 ? NaN : v))) })],
    ['one-channel music', () => ({ music: [t().music[0]] })],
    ['music with one side longer than the other', () => ({ music: [t().music[0], t().music[1].slice(0, 50000)] })],
    ['silent music', () => ({ music: t().music.map((m) => new Float32Array(m.length)) })],
    ['music with nothing in it', () => ({ music: [new Float32Array(0)] })],
    ['music from before the take began', () => ({ musicAt: -1 })],
    ['stopped before the music began', () => ({ musicAt: 60 })],
    ['a low rate', () => ({ rate: 16000 })],
  ])('%s gives sound that can be played', (_, more) => {
    for (const studio of [true, false]) expect(fine(hearBack(asked(t(), { ...more(), studio })))).toBe(true)
  })

  it('leaves what it was given as it was, and gives the same answer twice', () => {
    const x = asked(t())
    const [take, music] = [x.take.slice(), x.music!.map((c) => c.slice())]
    const [a, b] = [back(t()), hearBack(x)]
    expect(x.take).toEqual(take)
    expect(x.music).toEqual(music)
    expect(a.channels[1].every((v, i) => v === b.channels[1][i])).toBe(true)
  })

  it('rings on after the part ends, and never stops dead', () => {
    const out = back(t())
    const end = t().music[0].length
    expect(out.channels[0].length - end).toBe(Math.round(STUDIO.after * 48000))
    const [part, rest] = [rms(out.channels[0], 0, end), rms(out.channels[0], end + 9600, end + 33600)]
    expect(dbOf(rest / part)).toBeGreaterThan(-70)
    // A little echo, not a church.
    expect(dbOf(rest / part)).toBeLessThan(-25)
    expect(Math.abs(out.channels[0].at(-1)!)).toBeLessThan(1e-4)
  })
})

describe('away from the page', () => {
  interface Sent { x: BackIn; give: Transferable[] }
  let workers: FakeWorker[] = []
  let answer: 'out' | 'failed' | 'error' | 'never' = 'out'
  class FakeWorker {
    onmessage: ((e: { data: unknown }) => void) | null = null
    onerror: ((e: unknown) => void) | null = null
    running = true
    sent: Sent | null = null
    constructor() {
      workers.push(this)
    }
    postMessage(x: BackIn, give: Transferable[]): void {
      // What a real one does: a buffer given away is gone, and can't be given twice.
      this.sent = { x: structuredClone(x, { transfer: give }), give }
      const data = answer === 'out' ? { out: { channels: [], late: 1, by: 'heard', musicInTake: false } } : { failed: 'broke' }
      if (answer === 'error') setTimeout(() => this.onerror?.({ preventDefault: () => undefined, message: 'no' }), 2)
      else if (answer !== 'never') setTimeout(() => this.running && this.onmessage?.({ data }), 2)
    }
    terminate(): void {
      this.running = false
    }
  }
  const song = new Float32Array(480_000)
  const music = [song.subarray(0, 900), song.subarray(0, 900)]
  const x = (): BackIn => ({ take: song.subarray(100, 1100), rate: 48000, music, musicAt: 0, late: null, nudge: 0, quiet: [0, 0], lead: [0, 0], studio: true })

  beforeEach(() => {
    workers = []
    answer = 'out'
    vi.stubGlobal('Worker', FakeWorker)
  })
  afterEach(() => void vi.unstubAllGlobals())

  it('sends copies of the pieces only, keeps the page’s own, and ends the worker with its answer', async () => {
    const { hearBackSoon } = await import('../../src/media/studio')
    const out = await hearBackSoon(x()).done
    expect(out.late).toBe(1)
    const sent = workers[0].sent!.x
    expect(sent.take.buffer.byteLength).toBe(4000)
    expect(sent.music!.map((c) => c.buffer.byteLength)).toEqual([3600, 3600])
    expect(workers[0].sent!.give).toHaveLength(3)
    expect(song.length).toBe(480_000)
    expect(workers[0].running).toBe(false)
  })

  it('stops when she leaves, and says when it could not', async () => {
    const { hearBackSoon } = await import('../../src/media/studio')
    answer = 'never'
    const job = hearBackSoon({ ...x(), music: null })
    job.stop()
    await expect(job.done).rejects.toThrow('closed')
    answer = 'failed'
    await expect(hearBackSoon(x()).done).rejects.toThrow('broke')
    answer = 'error'
    await expect(hearBackSoon(x()).done).rejects.toThrow('no')
    expect(workers).toHaveLength(3)
    expect(workers.some((w) => w.running)).toBe(false)
  })

  it('gives up on a worker that never answers', async () => {
    const { hearBackSoon } = await import('../../src/media/studio')
    answer = 'never'
    vi.useFakeTimers()
    try {
      const { done } = hearBackSoon(x())
      vi.advanceTimersByTime(121_000)
      await expect(done).rejects.toThrow('too long')
    } finally {
      vi.useRealTimers()
    }
    expect(workers[0].running).toBe(false)
  })

  it('the worker hands its answer over, and says so when something breaks', async () => {
    const sent: { m: { out?: BackOut; failed?: string }; give?: Transferable[] }[] = []
    const scope = { postMessage: (m: { out?: BackOut }, give?: Transferable[]) => void sent.push({ m, give }), onmessage: null as ((e: { data: unknown }) => void) | null }
    vi.stubGlobal('self', scope)
    await import('../../src/media/studio-worker')
    scope.onmessage!({ data: asked(t0(), { music: null }) })
    expect(sent[0].m.out!.channels).toHaveLength(2)
    expect(new Set(sent[0].give).size).toBe(2)
    scope.onmessage!({ data: null })
    expect(sent[1].m.failed).toBeTruthy()
  })
  const t0 = () => scene({ seconds: 3, seed: 62, waits: 0.4 })
})
