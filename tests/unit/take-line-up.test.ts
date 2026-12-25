/**
 * Version 1.16: her track inside her recording. What is promised:
 *  - When the microphone heard the music, the app finds how late to a thousandth of a second, however faint it
 *    was, at both rates iPads use, and with a speaker that turns the sound upside down.
 *  - With headphones it finds nothing and says so. A clap on the beat, a track that repeats itself, a sound
 *    that jumped half way or one that comes later than she can be placed are never called sure either.
 *  - Taken out again, most of the music is gone and her voice is as it was; where there was no music, nothing changes.
 */
import { describe, expect, it } from 'vitest'
import { biquad, dbOf, filter, rms } from '../../src/model/dsp'
import { heardDelay, takeTrackOut } from '../../src/model/take-line-up'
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
const middle = (t: Take) => t.music[0].map((v, i) => (v + t.music[1][i]) / 2)
const from = (t: Take) => t.take.subarray(Math.round(t.musicAt * t.rate))
/** The made-up room's own millisecond. */
const ROOM = 0.001
const minus = (a: Float32Array, b: Float32Array) => a.map((v, i) => v - b[i])

describe('how late the music is', () => {
  it.each([
    [0, 0.03],
    [-20, 0.21],
    [-35, 0.35],
  ])('is found with the music at %i dB against her', (leak, delay) => {
    const t = scene({ seconds: 14, seed: 3, kid: 2, leak, delay })
    const h = heardDelay(middle(t), from(t), t.rate)
    expect(h.sure).toBe(true)
    expect(h.there).toBe(true)
    expect(Math.abs(h.delay - delay - ROOM)).toBeLessThan(0.001)
  })

  it('is found upside down, and while she moves about', () => {
    const t = scene({ seconds: 14, seed: 3, kid: 2, leak: -20, delay: 0.21 })
    const down = heardDelay(middle(t).map((v) => -v), from(t), t.rate)
    expect(down.sure).toBe(true)
    expect(Math.abs(down.delay - 0.21 - ROOM)).toBeLessThan(0.001)
    const moving = scene({ seconds: 14, seed: 4, leak: -8, delay: 0.12, moves: true })
    const h = heardDelay(middle(moving), from(moving), moving.rate)
    expect(h.sure).toBe(true)
    expect(Math.abs(h.delay - 0.12 - ROOM)).toBeLessThan(0.001)
  })

  it('is the same at the other rate iPads use', () => {
    const t = scene({ seconds: 14, seed: 3, kid: 2, leak: -20, delay: 0.21 })
    // The same samples, called 44100 a second: all of it is that much slower, the delay too.
    const h = heardDelay(middle(t), from(t), 44100)
    expect(h.sure).toBe(true)
    expect(Math.abs((h.delay * 44100) / 48000 - 0.21 - ROOM)).toBeLessThan(0.001)
  })

  it('is never made up: with headphones nothing is sure, whatever plays and whoever sings', { timeout: 120_000 }, () => {
    const takes = [scene({ seconds: 14, seed: 51 }), scene({ seconds: 14, seed: 54, does: 'raps' })]
    /** Whose take, whose music, which side of it, how long, and from which second of each. */
    type Pair = [take: number, music: number, side: number, long: number, from: number, musicFrom: number]
    // The first ones, out of a thousand, came nearest to fooling it: each needs a rule of its own.
    const pairs: Pair[] = [
      [0, 0, 0, 8, 5.3, 1.3],
      [1, 0, 1, 2.5, 5.9, 4.9],
      [0, 1, 0, 3.7, 6.2, 7.4],
      [0, 1, 0, 3.4, 0.4, 8.7],
    ]
    const r = rng(9)
    for (let i = 0; i < 25; i++) {
      const long = 4 + r() * 6
      pairs.push([i % 2, i % 3 ? 0 : 1, i % 2, long, r() * (14 - long), r() * (14 - long)])
    }
    const wrong = pairs.filter(([who, whose, side, long, a, b]) => {
      const t = takes[who]
      const piece = (x: Float32Array, from: number) => x.subarray(Math.round(from * t.rate), Math.round((from + long) * t.rate))
      const h = heardDelay(piece(takes[whose].music[side], b), piece(t.take, t.musicAt + a), t.rate)
      return h.sure || h.there
    })
    expect(wrong).toEqual([])
  })

  it('is not called sure from her clapping along', () => {
    const t = scene({ seconds: 14, seed: 51 })
    const r = rng(5)
    const take = from(t).slice()
    for (let b = 0; b < 23; b++) {
      const a = Math.round((0.05 + (b * 60) / 104 + 0.09 + r.gauss() * 0.012) * t.rate)
      for (let i = 0; i < 2000; i++) take[a + i] += 0.3 * Math.exp(-i / 250) * r.gauss()
    }
    const h = heardDelay(middle(t), take, t.rate)
    expect(h.sure).toBe(false)
    expect(h.there).toBe(false)
  })

  it('is not called sure when it jumps on the way, half way or early on', () => {
    const t = scene({ seconds: 14, seed: 3, kid: 2, leak: -20, delay: 0.21 })
    for (const share of [0.5, 0.25]) {
      const jumped = from(t).slice()
      const at = Math.round(share * 14 * t.rate)
      jumped.copyWithin(at + 2880, at, jumped.length - 2880)
      expect(heardDelay(middle(t), jumped, t.rate), String(share)).toMatchObject({ there: true, sure: false })
    }
  })

  it('is not called sure when it comes later than she can be placed: an earlier beat would be taken for it', () => {
    for (const [leak, delay] of [[-10, 1.3], [-20, 0.8]] as const) {
      const t = scene({ seconds: 14, seed: 3, kid: 2, leak, delay })
      const h = heardDelay(middle(t), from(t), t.rate)
      expect(h, String(delay)).toMatchObject({ there: true, sure: false })
      expect(Math.abs(h.delay - delay - ROOM)).toBeLessThan(0.001)
    }
  })

  it('is never sure of the wrong place in a track that repeats itself four times a second', () => {
    const t = scene({ seconds: 14, seed: 3, kid: 2, leak: -20, delay: 0.21 })
    const step = Math.round(0.25 * t.rate)
    const loop = middle(t).map((_, i, m) => m[2 * t.rate + (i % step)] * Math.min(1, (i % step) / 60, (step - (i % step)) / 60))
    const her = from(scene({ seconds: 14, seed: 51 }))
    const wrong = [0.05, 0.3, 0.37, 0.45, 0.55].filter((late) => {
      const l = heardDelay(loop, her.map((v, i) => v + 0.3 * (loop[i - Math.round(late * t.rate)] || 0)), t.rate)
      expect(l.there).toBe(true)
      return l.sure && Math.abs(l.delay - late) > 0.001
    })
    expect(wrong).toEqual([])
  })

  it('is found in a track pasted together from one bar, whose next bar is just like it', () => {
    const t = scene({ seconds: 14, seed: 3, kid: 2, leak: -20, delay: 0.21 })
    const bar = Math.round(1.1 * t.rate)
    const loop = middle(t).map((_, i, m) => m[2 * t.rate + (i % bar)] * Math.min(1, (i % bar) / 60, (bar - (i % bar)) / 60))
    const h = heardDelay(loop, from(scene({ seconds: 14, seed: 51 })).map((v, i) => v + 0.1 * (loop[i - 0.21 * t.rate] || 0)), t.rate)
    expect(h.sure).toBe(true)
    expect(Math.abs(h.delay - 0.21)).toBeLessThan(0.001)
  })

  it('says nothing about silence, or a moment too short to tell', () => {
    const none = new Float32Array(48000)
    expect(heardDelay(none, none, 48000)).toMatchObject({ sharp: 0, there: false, sure: false })
    expect(heardDelay(new Float32Array(0), new Float32Array(0), 48000).sure).toBe(false)
    const t = scene({ seconds: 14, seed: 51 })
    expect(heardDelay(middle(t).subarray(0, 9600), from(t).subarray(0, 9600), t.rate).sure).toBe(false)
  })
})

describe('taking the music out', () => {
  const left = (t: Take) => {
    const out = takeTrackOut(t.take, middle(t), t.rate, t.musicAt + t.delay + ROOM)
    return { ...out, music: rms(minus(out.left, minus(t.take, t.its))) / rms(t.its) }
  }

  it('leaves less than a fifth of it when the iPad and she are still, as loud as her or fainter', () => {
    for (const leak of [0, -20]) expect(dbOf(left(scene({ seconds: 14, seed: 3, kid: 2, leak, delay: 0.21 })).music), String(leak)).toBeLessThan(-14)
  })

  it('takes the cymbals out too', () => {
    const t = scene({ seconds: 14, seed: 3, kid: 2, leak: -20, delay: 0.21 })
    const top = (x: Float32Array) => rms(filter(x, [biquad('high', t.rate, 13000), biquad('high', t.rate, 13000)]))
    expect(dbOf(top(minus(takeTrackOut(t.take, middle(t), t.rate, t.musicAt + t.delay + ROOM).left, minus(t.take, t.its))) / top(t.its))).toBeLessThan(-1.5)
  })

  it('leaves less than about half when she moves about', () => {
    expect(dbOf(left(scene({ seconds: 14, seed: 4, leak: -8, delay: 0.12, moves: true })).music)).toBeLessThan(-5)
  })

  it('leaves her alone when no music was there', () => {
    const t = scene({ seconds: 14, seed: 51 })
    const out = takeTrackOut(t.take, middle(t), t.rate, t.musicAt + t.delay)
    expect(dbOf(rms(minus(out.left, t.take)) / rms(t.hers))).toBeLessThan(-35)
  })

  it('makes nothing up where the track is next to silent, nor in the stretch after it', () => {
    // The same thirteen seconds twice: first with the track turned right down, then with it.
    const t = scene({ seconds: 14, seed: 4, leak: -8, delay: 0.12, moves: true })
    const n = 13 * t.rate
    const twice = (a: Float32Array, b: Float32Array) => {
      const x = new Float32Array(n * 2)
      x.set(a.subarray(0, n))
      x.set(b.subarray(0, n), n)
      return x
    }
    const clean = from({ ...t, take: minus(t.take, t.its) })
    const track = middle(t)
    const out = takeTrackOut(twice(clean, from(t)), twice(track.map((v) => v * 1e-4), track), t.rate, t.delay + ROOM)
    const off = minus(out.left, twice(clean, clean))
    expect(dbOf(rms(off, 0, n) / rms(clean))).toBeLessThan(-35)
    // Its first half second still has the end of the quiet half ringing in it.
    expect(rms(off, n + t.rate / 2) / rms(t.its)).toBeLessThan(0.7)
  })
})
