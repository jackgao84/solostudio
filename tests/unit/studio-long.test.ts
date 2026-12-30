/**
 * Hearing a whole song back (version 1.20): she may sing as long as she likes, so a recording can be minutes long. It
 * is lined up by its first two minutes, which is enough to be sure and keeps the iPad from running out of memory; what
 * comes after is there all the same, and in time.
 */
import { describe, expect, it } from 'vitest'
import { rms } from '../../src/model/dsp'
import { hearBack, STUDIO, type BackIn } from '../../src/model/studio'
import { rng } from '../fixtures/made-up-singer'

const RATE = 16_000
const LONG = 170
const MUSIC_AT = 2
const LATE = 0.183

/** Plucked notes, never the same for long; her voice in phrases; and a room. */
function made(leak: number): BackIn {
  const r = rng(7)
  const n = LONG * RATE
  const music = new Float32Array(n)
  for (let t = 0; t < LONG; t += 0.25 + r() * 0.3) {
    const hz = 200 * 2 ** (Math.floor(r() * 24) / 12)
    const from = Math.round(t * RATE)
    for (let i = 0; i < RATE * 0.5 && from + i < n; i++) music[from + i] += 0.2 * Math.sin((2 * Math.PI * hz * i) / RATE) * Math.exp((-i / RATE) * 9) + (i < 200 ? (r() - 0.5) * 0.2 : 0)
  }
  const take = new Float32Array(n + 4 * RATE)
  const at = Math.round((MUSIC_AT + LATE) * RATE)
  for (let i = 0; i < take.length; i++) {
    const t = i / RATE - MUSIC_AT
    take[i] = (r() - 0.5) * 0.001 + (t > 2 && t < LONG && t % 4 < 2.8 ? 0.12 * Math.sin(2 * Math.PI * (300 + 40 * Math.floor(t % 5)) * t) : 0) + leak * (music[i - at] || 0)
  }
  return { take, rate: RATE, music: [music, music], musicAt: MUSIC_AT, late: LATE, nudge: 0, quiet: [0.2, 1.8], lead: [2.2, 3.9], studio: false }
}
/** How alike two pieces are, from 0 to 1. */
function alike(x: Float32Array, y: Float32Array): number {
  let [xy, xx, yy] = [0, 0, 0]
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    xy += x[i] * y[i]
    xx += x[i] * x[i]
    yy += y[i] * y[i]
  }
  return xy / Math.sqrt(xx * yy)
}
const piece = (x: Float32Array, from: number, seconds: number) => x.subarray(Math.round(from * RATE), Math.round((from + seconds) * RATE))

describe('a whole song', () => {
  it('is longer than what it is lined up by', () => {
    expect(LONG).toBeGreaterThan(STUDIO.longest + 20)
  })

  it('sung with headphones: her voice over the clean music, in time to the end', { timeout: 60_000 }, () => {
    const x = made(0)
    const out = hearBack(x)
    expect(out).toMatchObject({ by: 'given', musicInTake: false, withTrack: true })
    expect(out.channels[0].length / RATE).toBeCloseTo(LONG + STUDIO.after, 2)
    const both = Float32Array.from({ length: LONG * RATE }, (_, i) => out.channels[0][i])
    // The last phrase, and the music in the pause after it.
    expect(alike(piece(both, 160.5, 2), piece(x.take, 160.5 + MUSIC_AT + LATE, 2))).toBeGreaterThan(0.7)
    expect(alike(piece(both, 163.1, 0.7), piece(x.music![0], 163.1, 0.7))).toBeGreaterThan(0.95)
  })

  it('sung with the speaker: the place is found by itself, and her recording is played to the end', { timeout: 60_000 }, () => {
    const x = made(0.5)
    const out = hearBack({ ...x, late: null })
    expect(out).toMatchObject({ by: 'heard', musicInTake: true, withTrack: false })
    expect(Math.abs(out.late - LATE)).toBeLessThan(0.002)
    expect(alike(piece(out.channels[0], 160, 6), piece(x.take, 160 + MUSIC_AT + LATE, 6))).toBeGreaterThan(0.95)
  })

  it('is not given Studio sound: that would take the iPad too long', { timeout: 60_000 }, () => {
    const out = hearBack({ ...made(0), music: null, studio: true })
    expect(out.touched).toBe(false)
    expect(rms(piece(out.channels[0], 164, 2))).toBeGreaterThan(0.01)
  })
})
