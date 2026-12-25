/**
 * Version 1.16, part 1: hearing which note she is on.
 *  - Her voice is held against made-up singers whose every note is known: four kinds of child's voice, with
 *    scoops, vibrato, breath, consonants, uneven loudness and wrong notes.
 *  - What it shows is right; where it can't tell, it shows nothing. A quiet room, breathing and bumps show
 *    nothing that lasts.
 *  - The sound can arrive in pieces of any size, at the rates iPads use, and gives the same answer.
 */
import { describe, expect, it } from 'vitest'
import { biquad, convolve, dbOf, fft, filter, gainOf, hzOf, median, quantile, readWav, rms, semitoneOf, slower, wavBytes } from '../../src/model/dsp'
import { centsOff, hearAll, pitchTracker, type Heard } from '../../src/model/pitch'
import { KIDS, SR, breaths, mixed, perform, rng, roomNoise, scaled, speak, tune, voice } from '../fixtures/made-up-singer'

const tone = (hz: number, seconds: number, rate: number, level = 0.3) => Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => level * Math.sin((2 * Math.PI * hz * i) / rate))

function sung(kid: number, seed: number, seconds = 20, level = 1, opts: { wrong?: number } = {}) {
  const r = rng(seed)
  const perf = perform(tune(r, { bars: Math.floor((seconds - 2) / 2.31) }), KIDS[kid], r, opts)
  const v = voice(perf, KIDS[kid], r, seconds)
  return { perf, v, sound: mixed(scaled(v.pcm, level), roomNoise(v.pcm.length, r)) }
}

/** Of the moments she was steadily singing: how many were shown right; and of all that was shown while singing, how much was right. */
function held(heard: readonly Heard[], f0: Float32Array): { shown: number; right: number } {
  let steady = 0
  let any = 0
  let ok = 0
  for (const h of heard) {
    const k = Math.round(h.at * 1000)
    const now = f0[k]
    if (!(now > 0)) continue
    const before = f0[k - 15]
    const after = f0[k + 15]
    if (!(before > 0 && after > 0) || Math.abs(1200 * Math.log2(before / after)) > 60) continue
    steady++
    const right = h.hz > 0 && Math.abs(1200 * Math.log2(h.hz / now)) <= 50
    if (h.hz > 0) any++
    if (right) ok++
  }
  return { shown: ok / steady, right: ok / any }
}

/** The share of the time a note seems to be held: a tenth of a second and more within a semitone. */
function lasting(heard: readonly Heard[]): number {
  let n = 0
  for (let i = 12; i < heard.length; i++) {
    const w = heard.slice(i - 12, i)
    if (w.every((h) => h.hz > 0) && Math.max(...w.map((h) => semitoneOf(h.hz))) - Math.min(...w.map((h) => semitoneOf(h.hz))) < 1) n++
  }
  return n / heard.length
}

describe('sound maths', () => {
  it('goes there and back through the FFT, and plays a sound through a room', () => {
    const r = rng(1)
    const re = Float64Array.from({ length: 1024 }, () => r() - 0.5)
    const im = new Float64Array(1024)
    const was = re.slice()
    fft(re, im)
    fft(re, im, true)
    expect(Math.max(...re.map((v, i) => Math.abs(v - was[i])))).toBeLessThan(1e-9)
    const x = new Float32Array(9000)
    x[10] = 1
    x[8000] = -0.5
    const h = new Float32Array(300)
    h[0] = 1
    h[250] = 0.25
    const y = convolve(x, h)
    expect(y[10]).toBeCloseTo(1, 5)
    expect(y[260]).toBeCloseTo(0.25, 5)
    expect(y[8250]).toBeCloseTo(-0.125, 5)
    expect(y.length).toBe(x.length)
  })

  it('filters do what they are called', () => {
    const at = (kind: Parameters<typeof biquad>[0], hz: number, db = 0) => {
      const x = tone(hz, 0.5, 48000)
      return dbOf(rms(filter(x, [biquad(kind, 48000, 1000, 0.7, db)]), 9600) / rms(x, 9600))
    }
    expect(at('low', 100)).toBeCloseTo(0, 0)
    expect(at('low', 8000)).toBeLessThan(-30)
    expect(at('high', 100)).toBeLessThan(-30)
    expect(at('high', 8000)).toBeCloseTo(0, 0)
    expect(at('peak', 1000, 6)).toBeCloseTo(6, 0)
    expect(at('lowShelf', 60, 6)).toBeCloseTo(6, 0)
    expect(at('highShelf', 12000, -6)).toBeCloseTo(-6, 0)
  })

  it('writes a WAV that reads back, and says when a file isn’t one', () => {
    const a = tone(440, 0.05, 44100)
    const b = tone(660, 0.05, 44100, 0.1)
    const back = readWav(wavBytes([a, b], 44100))!
    expect(back.rate).toBe(44100)
    expect(back.channels).toHaveLength(2)
    expect(Math.max(...back.channels[1].map((v, i) => Math.abs(v - b[i])))).toBeLessThan(1 / 32000)
    expect(readWav(new ArrayBuffer(10))).toBeNull()
    expect(readWav(new ArrayBuffer(100))).toBeNull()
  })

  it('has its small helpers right', () => {
    expect(median([5, 1, 3])).toBe(3)
    expect(quantile([4, 1, 2, 3], 0.8)).toBe(4)
    expect(Number.isNaN(median([]))).toBe(true)
    expect(dbOf(gainOf(-12))).toBeCloseTo(-12, 6)
    expect(hzOf(69)).toBeCloseTo(440, 6)
    expect(semitoneOf(hzOf(61.5))).toBeCloseTo(61.5, 6)
    const s = slower(48000, 16000)
    expect(s.rate).toBe(16000)
    expect(s.push(new Float32Array(4800)).length).toBe(1600)
  })
})

describe('which note she is on', () => {
  it('reads plain tones within a few hundredths of a semitone, at the rates iPads use', () => {
    for (const rate of [44100, 48000, 24000, 16000])
      for (const hz of [196, 262, 440, 698, 880]) {
        const h = hearAll(tone(hz, 0.6, rate), rate).filter((x) => x.hz > 0)
        expect(h.length, `${hz} at ${rate}`).toBeGreaterThan(35)
        expect(Math.abs(centsOff(median(h.map((x) => x.hz)), semitoneOf(hz))), `${hz} at ${rate}`).toBeLessThan(6)
      }
  })

  it('reads a grown-up’s low notes too', () => {
    for (const hz of [110, 131, 147]) {
      const h = hearAll(tone(hz, 0.6, 48000), 48000).filter((x) => x.hz > 0)
      expect(h.length, String(hz)).toBeGreaterThan(35)
      expect(Math.abs(centsOff(median(h.map((x) => x.hz)), semitoneOf(hz))), String(hz)).toBeLessThan(6)
    }
  })

  it.each([0, 1, 2, 3])('follows voice %i: what it shows is right, and it shows most of it', (kid) => {
    const all = [11, 12].map((seed) => {
      const { sound, v } = sung(kid, seed + 100 * kid)
      return held(hearAll(sound, SR), v.f0)
    })
    for (const { shown, right } of all) {
      expect(right).toBeGreaterThan(0.93)
      // The breathiest voice is shown least: 87%.
      expect(shown).toBeGreaterThan(0.84)
    }
  })

  it('still hears a voice 18 dB softer in the same room, and stays right', () => {
    const { sound, v } = sung(0, 21, 20, gainOf(-18))
    const { shown, right } = held(hearAll(sound, SR), v.f0)
    expect(right).toBeGreaterThan(0.93)
    expect(shown).toBeGreaterThan(0.7)
  })

  it('shows nothing for silence, a room with bumps, or loud breathing', () => {
    expect(hearAll(new Float32Array(SR * 3), SR).filter((h) => h.hz > 0)).toEqual([])
    const r = rng(5)
    const room = hearAll(roomNoise(SR * 20, r, 0.003, 6), SR)
    expect(lasting(room)).toBe(0)
    expect(room.filter((h) => h.hz > 0).length / room.length).toBeLessThan(0.02)
    const air = roomNoise(SR * 20, r)
    breaths(air, [1, 3, 5, 7, 9, 11, 13, 15, 17], r, 0.2)
    const breathing = hearAll(air, SR)
    expect(lasting(breathing)).toBe(0)
    expect(breathing.filter((h) => h.hz > 0).length / breathing.length).toBeLessThan(0.02)
  })

  it('learns a steady hum in the room and lets it be, and still hears her over it', () => {
    const hum = tone(196, 6, SR, gainOf(-46))
    const alone = hearAll(hum, SR)
    expect(alone.filter((h) => h.at > 0.5 && h.hz > 0)).toEqual([])
    const with440 = Float32Array.from(hum)
    tone(440, 2, SR, 0.1).forEach((v, i) => (with440[SR * 3 + i] += v))
    const over = hearAll(with440, SR).filter((h) => h.at > 3.1 && h.at < 4.9)
    expect(over.every((h) => h.hz > 0 && Math.abs(centsOff(h.hz, 69)) < 15)).toBe(true)
  })

  it('drops a lone odd reading: her line never jumps away for one moment and straight back', () => {
    let lone = 0
    for (const kid of [2, 3]) {
      const h = hearAll(sung(kid, 51, 20).sound, SR).map((x) => (x.hz > 0 ? semitoneOf(x.hz) : NaN))
      for (let i = 1; i + 1 < h.length; i++) if (Math.abs(h[i] - h[i - 1]) > 3 && Math.abs(h[i] - h[i + 1]) > 3 && Math.abs(h[i - 1] - h[i + 1]) < 1) lone++
    }
    expect(lone).toBe(0)
  })

  it('finds far fewer held notes in talking than in singing', () => {
    const r = rng(8)
    const talk = voice(speak(r, { from: 0.5, to: 20 }), KIDS[0], r, 20)
    const said = lasting(hearAll(mixed(talk.pcm, roomNoise(talk.pcm.length, r)), SR))
    expect(said).toBeLessThan(0.15)
    expect(lasting(hearAll(sung(0, 31).sound, SR))).toBeGreaterThan(said * 3)
  })

  it('gives the same answer however the sound is cut up, with its times in order', () => {
    const { sound } = sung(2, 41, 4)
    const whole = pitchTracker(SR).push(sound)
    const t = pitchTracker(SR)
    const bits: Heard[] = []
    for (let i = 0, k = 0; i < sound.length; k++) {
      const n = [128, 1, 999, 128, 4096][k % 5]
      bits.push(...t.push(sound.subarray(i, i + n)))
      i += n
    }
    expect(bits.length).toBe(whole.length)
    expect(bits.every((b, i) => Math.abs(b.hz - whole[i].hz) < 0.01)).toBe(true)
    expect(whole.every((h, i) => i === 0 || h.at > whole[i - 1].at - 0.005)).toBe(true)
    expect(whole.at(-1)!.at).toBeGreaterThan(3.9)
    expect(whole.at(-1)!.at).toBeLessThanOrEqual(4)
  })

  it('says when, not only what: a note that starts at one second is seen there', () => {
    const x = new Float32Array(SR * 2)
    x.set(tone(440, 1, SR), SR)
    const first = hearAll(x, SR).find((h) => h.hz > 0)!
    expect(first.at).toBeGreaterThan(0.97)
    expect(first.at).toBeLessThan(1.05)
  })

  it('measures from the wanted note in whichever octave she sings it', () => {
    expect(centsOff(440, 69)).toBeCloseTo(0, 6)
    expect(centsOff(220, 69)).toBeCloseTo(0, 6)
    expect(centsOff(880, 57)).toBeCloseTo(0, 6)
    expect(centsOff(hzOf(68.6), 69)).toBeCloseTo(-40, 6)
    expect(centsOff(hzOf(57.3), 69)).toBeCloseTo(30, 6)
    expect(Math.abs(centsOff(hzOf(75), 69))).toBeCloseTo(600, 6)
  })
})
