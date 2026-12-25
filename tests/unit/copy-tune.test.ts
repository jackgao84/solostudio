/**
 * Version 1.16, part 2: the short tunes for "Copy the tune".
 *  - The first is three notes, a step apart; later ones grow to six, with one small leap.
 *  - Every note is one a child can sing and long enough to be heard, and the last one is longer.
 *  - The tunes move gently to where her own voice sits, and stay put when she sings them as they are.
 */
import { describe, expect, it } from 'vitest'
import { HOME, TUNES, copyTune, nextHome } from '../../src/model/copy-tune'
import { tell } from '../../src/model/sung'
import { hzOf } from '../../src/model/dsp'
import type { Heard } from '../../src/model/pitch'
import type { TuneNote } from '../../src/storage/schema'
import { singBack } from '../fixtures/made-up-lines'
import { rng } from '../fixtures/made-up-singer'

const HOMES = Array.from({ length: 10 }, (_, i) => 60 + i)
/** Many of the n-th tune, around every middle there is. */
const tunes = (n: number) => HOMES.flatMap((home) => Array.from({ length: 40 }, (_, seed) => copyTune(n, home, rng(seed * 31 + home))))
const everyTune = Array.from({ length: TUNES }, (_, n) => tunes(n)).flat()
const jumps = (t: readonly TuneNote[]) => t.slice(1).map(([, , semitone], i) => semitone - t[i][2])

/** The tune as she might sing it, moved by some semitones. */
const sungAt = (t: readonly TuneNote[], by: number): Heard[] =>
  Array.from({ length: Math.round((t.at(-1)![0] + t.at(-1)![1]) * 100) }, (_, k) => {
    const at = k / 100
    return { at, hz: hzOf(t.findLast(([start]) => at >= start)![2] + by), level: -20 }
  })

describe('the tunes', () => {
  it('are always notes a child can sing, long enough to hear, one straight after the other', () => {
    for (const t of everyTune) {
      expect(t.every(([, , m]) => Number.isInteger(m) && m >= 58 && m <= 74)).toBe(true)
      expect(t.every(([, seconds]) => seconds >= 0.45)).toBe(true)
      expect(t.slice(0, -1).every(([, seconds], i) => i === 0 || seconds <= t.at(-1)![1])).toBe(true)
      expect(t.at(-1)![1]).toBeGreaterThan(t[0][1])
      expect(t[0][0]).toBe(0)
      t.slice(1).forEach(([start], i) => expect(start).toBeCloseTo(t[i][0] + t[i][1], 6))
      expect(t.at(-1)![0] + t.at(-1)![1]).toBeLessThan(5)
    }
  })

  it('start with three notes a step apart, and grow to five or six with one small leap', () => {
    expect([0, 1, 2, 3, 4].map((n) => new Set(tunes(n).map((t) => t.length)))).toEqual([3, 4, 4, 5, 6].map((n) => new Set([n])))
    for (const n of [0, 1]) for (const t of tunes(n)) expect(jumps(t).every((d) => Math.abs(d) === 1 || Math.abs(d) === 2)).toBe(true)
    for (const n of [2, 3, 4]) for (const t of tunes(n)) {
      expect(jumps(t).filter((d) => Math.abs(d) > 2)).toHaveLength(1)
      expect(Math.max(...jumps(t).map(Math.abs))).toBeLessThanOrEqual(n === 4 ? 7 : 4)
    }
  })

  it('stay in one major scale, around the middle, and never sit on a note', () => {
    for (const home of HOMES)
      for (let n = 0; n < TUNES; n++) {
        const t = copyTune(n, home, rng(home * 7 + n))
        expect(t[0][2]).toBe(home)
        expect(t.every(([, , m]) => [0, 2, 4, 5, 7, 9].includes(m - (home - 4)))).toBe(true)
        expect(jumps(t).every((d) => d !== 0)).toBe(true)
      }
  })

  it('differ from go to go, are the same for the same numbers, and take any number there is', () => {
    for (const [n, least] of [[0, 3], [1, 3], [2, 8], [3, 15], [4, 30]]) expect(new Set(tunes(n).map((t) => jumps(t).join())).size, `tune ${n}`).toBeGreaterThanOrEqual(least)
    expect(copyTune(3, HOME, rng(4))).toEqual(copyTune(3, HOME, rng(4)))
    for (const rand of [() => 0, () => 0.999999, () => 1]) for (let n = 0; n < TUNES; n++) expect(copyTune(n, HOME, rand).length).toBeGreaterThanOrEqual(3)
    expect(copyTune(12, HOME, rng(1))).toHaveLength(6)
    expect(copyTune(0, 40, rng(1))[0][2]).toBe(60)
    expect(copyTune(0, 90, rng(1))[0][2]).toBe(69)
  })
})

describe('where her voice sits', () => {
  it('the tunes stay where they are when she sings them as they are, in any octave', () => {
    for (let n = 0; n < TUNES; n++) for (const home of HOMES) for (const by of [-12, 0, 12]) for (let seed = 0; seed < 5; seed++) {
      expect(nextHome(home, sungAt(copyTune(n, home, rng(seed)), by))).toBe(home)
    }
  })

  it('they come towards her, a little at a time, and never go too low or too high', () => {
    let home = HOME
    const path = [0, 1, 2, 3, 4].map((n) => (home = nextHome(home, sungAt(copyTune(n, 60, rng(n)), 0))))
    expect(path.at(-1)).toBeLessThan(HOME)
    expect(path.every((h, i) => Math.abs(h - (i ? path[i - 1] : HOME)) <= 2 && h >= 60)).toBe(true)
    const t = copyTune(1, HOME, rng(2))
    expect(nextHome(HOME, sungAt(t, 5))).toBe(HOME + 2)
    expect(nextHome(HOME, sungAt(t, -7))).toBe(HOME - 2)
    // Four lower is four lower in any octave.
    expect(nextHome(HOME, sungAt(t, -16))).toBeLessThan(HOME)
    expect(nextHome(HOME, sungAt(t, 16))).toBeGreaterThan(HOME)
    expect(nextHome(69, sungAt(t, 0))).toBe(67)
    expect(nextHome(60, sungAt(t, -6))).toBe(60)
    expect(nextHome(69, sungAt(copyTune(1, 69, rng(2)), 5))).toBe(69)
  })

  it('a moment that was far away, hers or the ear’s, doesn’t move them', () => {
    const t = copyTune(3, HOME, rng(3))
    for (const times of [3, 2, 1 / 2, 1 / 3]) expect(nextHome(HOME, sungAt(t, 0).map((h) => (h.at > 1 && h.at < 1.2 ? { ...h, hz: h.hz * times } : h))), `${times}`).toBe(HOME)
  })

  it('nothing heard, nothing moves', () => {
    expect(nextHome(63, [])).toBe(63)
    expect(nextHome(63, sungAt([[0, 0.1, 74]], 0))).toBe(63)
  })
})

describe('sung back', () => {
  it('a tune sung right is told so, and a wrong note is found, by both kinds of voice', () => {
    const said = Array.from({ length: 10 }, (_, i) => {
      const notes = copyTune(i % TUNES, HOME, rng(i))
      return tell(singBack(notes, 500 + i, { voice: i % 2 ? 'other' : (([0, 1, 2, 3, 0] as const)[i >> 1]), uneven: 0.6, late: 0.4, slow: 1.1 }).heard, notes)
    })
    expect(said.flatMap((d) => d.marks)).toEqual([])
    expect(said.filter((d) => d.kind === 'sang').length).toBeGreaterThanOrEqual(7)
    const notes = copyTune(3, HOME, rng(9))
    expect(tell(singBack(notes, 900, { voice: 'other', uneven: 0.6, off: { 2: -3 } }).heard, notes)).toMatchObject({ kind: 'place', way: 'higher', marks: [{ note: 2, way: 'higher' }] })
  })
})
