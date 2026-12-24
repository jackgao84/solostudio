/**
 * Version 1.16, part 2: what the app may say about a line she sang back.
 *  - Saying nothing is always allowed; saying something unfair is not. A child who sang a note right is
 *    (almost) never told it was off, however late, slow, broken up or low she sang.
 *  - An arrow points the right way: she was low, so it says higher.
 *  - What the ear got wrong isn’t held against her: it slips to a fourth, a fifth or an octave away, more with some voices.
 *  - Silence, talking, rapping and humming are never told "you sang the tune", nor that it had the tune's shape.
 *  - Her voice is drawn on the boxes it belongs to, her turn ends by itself, and it doesn't nag.
 * The voices are made up, of two kinds, so what was really sung is known. The rules were found with other lines
 * of the same two voices, and then held against a third kind and against recorded syllables set on new notes.
 */
import { describe, expect, it } from 'vitest'
import { Turn, softened, tell, type Told } from '../../src/model/sung'
import { hzOf } from '../../src/model/dsp'
import type { Heard } from '../../src/model/pitch'
import type { TuneNote } from '../../src/storage/schema'
import { humming, madeUpLine, onlyTheRoom, singBack, talking, type How, type Take } from '../fixtures/made-up-lines'
import { rng, type Rng } from '../fixtures/made-up-singer'

const VOICES: How['voice'][] = [0, 'other', 1, 'other', 2, 'other', 3, 'other']
const LINES = 20

/** Lines sung through a microphone in a room, by all the voices in turn. */
function many(first: number, count: number, how: (r: Rng, notes: readonly TuneNote[]) => Omit<How, 'voice'>, length?: (i: number) => number): Take[] {
  return Array.from({ length: count }, (_, i) => {
    const r = rng(first + i * 101)
    const notes = madeUpLine(r, length?.(i))
    return singBack(notes, first + i * 101 + 7, { voice: VOICES[i % VOICES.length], ...how(r, notes) })
  })
}
/** Nobody sings by the clock: late, at her own speed, now and then with a stop inside. */
const herOwnWay = (r: Rng) => ({ late: r.range(0, 0.8), slow: r.range(0.85, 1.15), pause: r() < 0.35 ? r.range(0.3, 1) : 0 })

const LINE: TuneNote[] = [[0, 0.5, 64], [0.5, 0.5, 66], [1, 1, 69], [2, 0.5, 68], [2.5, 0.5, 64], [3, 1.2, 66]]
/** The same line twice over: twelve notes. */
const TWICE: TuneNote[] = [...LINE, ...LINE.map(([t, d, m]): TuneNote => [t + 4.2, d, m])]

/** A steady voice with nothing uneven about it, straight as readings. `off` is by note number, in semitones; NaN leaves the note out. */
function plainly(notes: readonly TuneNote[], o: { off?: Record<number, number>; key?: number; late?: number; slow?: number; pause?: number } = {}): Heard[] {
  const slow = o.slow ?? 1
  const late = o.late ?? 0.6
  const stop = (i: number) => (i >= 3 ? (o.pause ?? 0) : 0)
  const end = late + stop(3) + slow * (notes.at(-1)![0] + notes.at(-1)![1]) + 0.5
  return Array.from({ length: Math.round(end * 100) }, (_, k) => {
    const at = k / 100
    const i = notes.findIndex(([start, long], n) => at >= late + stop(n) + start * slow && at < late + stop(n) + (start + long) * slow - 0.04)
    const by = (o.key ?? 0) + (o.off?.[i] ?? 0)
    const sung = i >= 0 && !Number.isNaN(by)
    return { at, hz: sung ? hzOf(notes[i][2] + by) : 0, level: sung ? -20 : -60 }
  })
}

/** One thing she does: a note of the tune (by number, perhaps some semitones off), or quiet for some seconds. */
type Bit = { note: number; by?: number } | { quiet: number }
/** Whatever she does, in turn, as readings: the notes each a little uneven, some with a short gap before the next. */
function inTurn(notes: readonly TuneNote[], bits: readonly Bit[], r: Rng): Heard[] {
  const heard: Heard[] = []
  const add = (seconds: number, semitone: number | null) => {
    for (let k = 0; k < Math.round(seconds * 100); k++) heard.push({ at: heard.length / 100, hz: semitone === null ? 0 : hzOf(semitone), level: semitone === null ? -60 : -20 })
  }
  add(0.5, null)
  for (const bit of bits) {
    if ('quiet' in bit) add(bit.quiet, null)
    else {
      const [, long, semitone] = notes[bit.note]
      add(long * r.range(0.9, 1.25), semitone + (bit.by ?? 0) + Math.max(-0.45, Math.min(0.45, r.gauss() * 0.2)))
      add(r.pick([0.01, 0.03, 0.06]), null)
    }
  }
  add(1.6, null)
  return heard
}

/** Every arrow, held against what she really sang there: fair when she was off by half a semitone or more, that way. */
function arrows(takes: readonly Take[]) {
  const said = takes.map((t) => tell(t.heard, t.notes))
  const all = said.flatMap((d, i) =>
    d.marks.filter((m) => m.way).map((m) => {
      const was = takes[i].truth[m.note]
      return { line: i, note: m.note, way: m.way, off: was?.off ?? null, fair: was !== null && Math.abs(was.off) >= 50 && was.off < 0 === (m.way === 'higher') }
    }),
  )
  return { said, all, unfair: all.filter((a) => !a.fair) }
}
const share = <T>(xs: readonly T[], is: (x: T) => boolean): number => xs.filter(is).length / xs.length

const right = many(40_000, LINES, (r) => ({ ...herOwnWay(r), wrong: 0, uneven: 0.6 }))
const oneOff = many(50_000, 32, (r, notes) => ({ ...herOwnWay(r), wrong: 0, uneven: 0.6, off: { [Math.floor(r() * notes.length)]: r.pick([-3, -2, -1.5, 1.5, 2, 3]) } }))
const uneven = many(60_000, LINES, (r) => ({ ...herOwnWay(r), wrong: 0.2, held: r() < 0.15, leftOut: r() < 0.4 ? r.pick(['closed', 'open'] as const) : undefined }))

describe('a child who sang it right', () => {
  it('is never told a note was off, or that she started high or low', () => {
    const { said, unfair } = arrows(right)
    expect(unfair).toEqual([])
    expect(said.filter((d) => d.kind === 'start' || d.kind === 'listen')).toEqual([])
  })

  it('is mostly told she sang the tune: whenever every note was within half a semitone', () => {
    const all = right.filter((t) => t.truth.every((x) => x && Math.abs(x.off) <= 50))
    expect(all.length).toBeGreaterThan(LINES / 3)
    expect(share(all, (t) => tell(t.heard, t.notes).kind === 'sang')).toBeGreaterThan(0.75)
  })

  it('may start late, go slower or quicker, stop inside, or sing in another octave', () => {
    for (const how of [{ late: 3 }, { slow: 1.35 }, { slow: 0.75 }, { pause: 1.2 }, { key: -12 }, { key: 12 }, { late: 1, slow: 1.2, pause: 0.8, key: -12 }]) {
      expect(tell(plainly(LINE, how), LINE), JSON.stringify(how)).toMatchObject({ kind: 'sang', way: null, marks: [] })
    }
  })

  it('may be a little high or low, all along or here and there', () => {
    expect(tell(plainly(LINE, { off: { 0: 0.45, 1: 0.4, 2: 0.35, 3: 0.4, 4: 0.3, 5: 0.45 } }), LINE).kind).toBe('sang')
    // All of it half a semitone high but for one note, which was as near as the others: low only against the rest of her line.
    expect(tell(plainly(TWICE, { key: 0.58, off: { 3: -1 } }), TWICE).marks).toEqual([])
  })

  it('may slide up into every note', () => {
    const three = LINE.slice(0, 3)
    const into = plainly(three, { late: 0 }).map((h) => {
      const [start, long] = three.findLast(([from]) => h.at >= from)!
      const still = 0.32 * long - (h.at - start)
      return h.hz && still > 0 ? { ...h, hz: hzOf(three.findLast(([from]) => h.at >= from)![2] - (4 * still) / (0.32 * long)) } : h
    })
    expect(tell(into, three)).toMatchObject({ kind: 'sang', marks: [] })
  })

  it('may leave one note out, but not two', () => {
    expect(tell(plainly(LINE, { off: { 5: NaN } }), LINE).kind).toBe('sang')
    expect(tell(plainly(LINE, { off: { 0: NaN, 5: NaN } }), LINE).kind).toBe('unsure')
    // Of four notes, three may well be a hum that happens to fit.
    const four = LINE.slice(0, 4)
    expect(tell(plainly(four), four).kind).toBe('sang')
    expect(tell(plainly(four, { off: { 3: NaN } }), four).kind).toBe('unsure')
  })
})

describe('a child who sang every note right, and something besides', () => {
  const from = (notes: readonly TuneNote[], first = 0, last = notes.length): Bit[] => notes.slice(first, last).map((_, i) => ({ note: first + i }))
  const WAYS: Record<string, (notes: readonly TuneNote[], r: Rng) => Bit[]> = {
    'starts, stops and starts again': (notes, r) => [...from(notes, 0, 1 + Math.floor(r() * (notes.length - 1))), { quiet: r.range(0.3, 1.2) }, ...from(notes)],
    'goes back a few notes': (notes, r) => {
      const stop = 2 + Math.floor(r() * (notes.length - 2))
      return [...from(notes, 0, stop), { quiet: r.range(0.1, 1) }, ...from(notes, Math.max(0, stop - 1 - Math.floor(r() * 3)))]
    },
    'sings it twice': (notes, r) => [...from(notes), { quiet: r.range(0.2, 1.2) }, ...from(notes)],
    'puts a wrong note right': (notes, r) => {
      const at = Math.floor(r() * notes.length)
      return [...from(notes, 0, at), { note: at, by: r.pick([-3, -2, 2, 3]) }, { quiet: r.range(0.02, 0.4) }, ...from(notes, at)]
    },
  }
  for (const [name, way] of Object.entries(WAYS))
    it(`who ${name} gets no arrow, and isn’t told to start elsewhere`, () => {
      const said = Array.from({ length: 60 }, (_, i) => {
        const r = rng(120_000 + i * 37)
        const notes = madeUpLine(r, 3 + (i % 8))
        return tell(inTurn(notes, way(notes, r), r), notes)
      })
      expect(said.flatMap((d) => d.marks)).toEqual([])
      expect(said.filter((d) => d.kind === 'start' || d.kind === 'listen')).toEqual([])
    })
})

describe('what the ear got wrong', () => {
  /** The readings of one note of the line changed: from, to (seconds into her singing), and how. */
  const heardAs = (note: number, times: (hz: number) => number, line = LINE) => plainly(line, { late: 0 }).map((h) => (h.hz && h.at >= line[note][0] && h.at < line[note][0] + line[note][1] ? { ...h, hz: times(h.hz) } : h))

  it('is no arrow and no "listen again": two turns of the sound for three, one for three, two for five', () => {
    for (const times of [3 / 2, 2 / 3, 3, 1 / 3, 5 / 2]) for (const note of [1, 2, 4]) expect(tell(heardAs(note, (f) => f * times), LINE), `${times} times note ${note}`).toMatchObject({ way: null, marks: [] })
    // Really sung a fourth low or high, in the octave of the rest, it is worth another listen.
    for (const by of [-5, 5]) expect(tell(plainly(LINE, { off: { 2: by } }), LINE)).toMatchObject({ kind: 'listen', marks: [{ note: 2, way: null }] })
  })

  it('is no arrow just under the highest it can hear, where an octave slip comes out too low', () => {
    const high: TuneNote[] = LINE.map(([t, d, m]) => [t, d, m + 4])
    expect(high[2][2]).toBe(73)
    expect(tell(heardAs(2, () => 992, high), high).marks).toEqual([])
    expect(tell(heardAs(2, (f) => f * 0.9, high), high).marks).toEqual([{ note: 2, way: 'higher' }])
  })

  it('is left out of her line on the boxes when it is far from all the rest', () => {
    for (const times of [3, 1 / 3]) expect(tell(heardAs(2, (f) => f * times), LINE).line.every((p) => p.semitone === null || (p.semitone > 63 && p.semitone < 70))).toBe(true)
  })
})

describe('a child who sang some of it wrong', () => {
  it('gets arrows that are fair: not one line of these has one that isn’t (about 1 in 100 over many more lines)', () => {
    const takes = [...oneOff, ...uneven]
    const { all, unfair } = arrows(takes)
    expect(all.length).toBeGreaterThan(25)
    expect(unfair).toEqual([])
  })

  it('is shown the one note that was off, more often than not (6 in 10 over many more lines)', () => {
    const { all } = arrows(oneOff)
    expect(new Set(all.filter((a) => a.fair).map((a) => a.line)).size / oneOff.length).toBeGreaterThan(0.45)
    // With nothing but the notes to go by, over more lines.
    const found = Array.from({ length: 100 }, (_, i) => {
      const r = rng(130_000 + i * 41)
      const notes = madeUpLine(r, 4 + (i % 8))
      const at = Math.floor(r() * notes.length)
      const by = r.pick([-3, -2, 2, 3])
      const { marks } = tell(inTurn(notes, notes.map((_, note) => ({ note, by: note === at ? by : 0 })), r), notes)
      expect(marks.filter((m) => m.note !== at || m.way !== (by < 0 ? 'higher' : 'lower')), `line ${i}`).toEqual([])
      return marks.length > 0
    })
    expect(share(found, (f) => f)).toBeGreaterThan(0.65)
  })

  it('is told which way to go: up where she was low, down where she was high', () => {
    expect(tell(plainly(LINE, { off: { 2: -2 } }), LINE)).toMatchObject({ kind: 'place', way: 'higher', marks: [{ note: 2, way: 'higher' }] })
    expect(tell(plainly(LINE, { off: { 2: 2 } }), LINE)).toMatchObject({ kind: 'place', way: 'lower', marks: [{ note: 2, way: 'lower' }] })
    expect(tell(plainly(LINE, { off: { 0: -1.5 }, key: -12 }), LINE)).toMatchObject({ kind: 'place', way: 'higher', marks: [{ note: 0, way: 'higher' }] })
  })

  it('gets no more than two boxes, the furthest off, in the order of the tune', () => {
    expect(tell(plainly(LINE, { off: { 1: 1.5, 4: -2 } }), LINE)).toMatchObject({ kind: 'places', way: null, marks: [{ note: 1, way: 'lower' }, { note: 4, way: 'higher' }] })
    expect(tell(plainly(TWICE, { off: { 1: -3, 4: 1.2, 8: 2 } }), TWICE).marks).toEqual([{ note: 1, way: 'higher' }, { note: 8, way: 'lower' }])
  })

  it('isn’t told about a small slip', () => {
    for (const by of [-0.7, 0.7]) expect(tell(plainly(LINE, { off: { 2: by } }), LINE).marks).toEqual([])
  })

  it('is asked to listen again when a note was half an octave out, where up and down are the same', () => {
    for (const by of [-5.6, 5.6]) expect(tell(plainly(LINE, { off: { 2: by } }), LINE)).toMatchObject({ kind: 'listen', way: null, marks: [{ note: 2, way: null }] })
    // Near enough to the middle, with a wobble, some of it seems far too high and some far too low.
    const wobbly = plainly(LINE, { off: { 2: 6 } }).map((h) => (h.hz && h.at >= 1.6 && h.at < 2.56 ? { ...h, hz: hzOf(74.85 + 0.9 * Math.sin(h.at * 35)) } : h))
    expect(tell(wobbly, LINE)).toMatchObject({ kind: 'listen', way: null, marks: [{ note: 2, way: null }] })
  })

  it('hears nothing about a box beside another wrong one, or when most of it was off', () => {
    expect(tell(plainly(LINE, { off: { 2: -2, 3: 2 } }), LINE)).toMatchObject({ kind: 'unsure', marks: [] })
    expect(tell(plainly(TWICE, { off: { 1: -2, 4: 2, 5: -3, 6: 3, 7: -2, 8: 2, 9: -3, 10: 2 } }), TWICE)).toMatchObject({ kind: 'unsure', marks: [] })
  })

  it('gets no arrow for a note she did reach, nor for a slide', () => {
    const reached = plainly(LINE, { off: { 2: -2 } }).map((h) => (h.at >= 1.62 && h.at < 1.72 ? { ...h, hz: hzOf(69) } : h))
    expect(tell(reached, LINE).marks).toEqual([])
    // Nor when that was just before what seems to be the box.
    const before = plainly(LINE, { off: { 0: -3 } }).map((h) => (h.at >= 0.3 && h.at < 0.38 ? { ...h, hz: hzOf(64), level: -20 } : h))
    expect(tell(before, LINE).marks).toEqual([])
    const slid = plainly(LINE, { off: { 2: -2 } }).map((h) => (h.at >= 1.6 && h.at < 2.56 ? { ...h, hz: hzOf(65.5 + (h.at - 1.6) * 3) } : h))
    expect(tell(slid, LINE).marks).toEqual([])
  })

  it('gets no arrow for a note that was over before it settled', () => {
    const quick: TuneNote[] = LINE.map(([t, d, m], i) => (i === 2 ? [t, 0.18, m] : i > 2 ? [t - 0.82, d, m] : [t, d, m]))
    expect(tell(plainly(quick, { off: { 2: -2 } }), quick).marks).toEqual([])
    expect(tell(plainly(LINE, { off: { 1: -2 } }), LINE).marks).toEqual([{ note: 1, way: 'higher' }])
  })

  it('gets no arrow for a box she left out while she held the note before it', () => {
    const held = plainly(LINE, { off: { 3: NaN } }).map((h) => (h.at >= 2.5 && h.at < 3.06 ? { ...h, hz: hzOf(69), level: -20 } : h))
    const tune = LINE.map(([t, d, m], i): TuneNote => [t, d, i === 3 ? 70 : m])
    expect(tell(held, tune).marks).toEqual([])
  })
})

describe('"you sang the tune"', () => {
  const during = (from: number, to: number, semitone: (t: number) => number) => (h: Heard): Heard => (h.at >= from && h.at < to ? { ...h, hz: hzOf(semitone(h.at - from)), level: -20 } : h)

  it('isn’t said when one note was all over the place, or when most of what she sang was something else', () => {
    expect(tell(plainly(LINE).map(during(2.6, 3.06, (t) => 63 + 3 * Math.round(((t * 7) % 1) * 3))), LINE)).toMatchObject({ kind: 'unsure', marks: [] })
    const more = Array.from({ length: 300 }, (_, k): Heard => ({ at: 5.3 + k / 100, hz: hzOf(61.5), level: -20 }))
    expect(tell([...plainly(LINE), ...more], LINE).kind).not.toBe('sang')
  })

  it('isn’t said of a tune of a note or two for a few quick words that happen to be on it', () => {
    const one: TuneNote[] = [[0, 0.8, 65]]
    const words = Array.from({ length: 200 }, (_, k): Heard => {
      const at = k / 100
      const on = (at > 0.5 && at < 0.75) || (at > 0.8 && at < 0.92) || (at > 0.97 && at < 1.09) || (at > 1.14 && at < 1.26)
      return { at, hz: on ? hzOf(65) : 0, level: on ? -20 : -60 }
    })
    expect(tell(words, one).kind).toBe('unsure')
  })
})

describe('the whole line high or low', () => {
  it('is said once, about the start, and never box by box', () => {
    expect(tell(plainly(LINE, { key: -3 }), LINE)).toMatchObject({ kind: 'start', way: 'higher', marks: [] })
    expect(tell(plainly(LINE, { key: 2 }), LINE)).toMatchObject({ kind: 'start', way: 'lower', marks: [] })
    expect(tell(plainly(LINE, { key: -10 }), LINE)).toMatchObject({ kind: 'start', way: 'lower', marks: [] })
  })

  it('isn’t said when she started on the note and slid away later', () => {
    for (const by of [-2, 3]) for (const right of [1, 2, 3]) {
      const off = Object.fromEntries(TWICE.map((_, i) => [i, i < right ? 0 : by]))
      expect(tell(plainly(TWICE, { off }), TWICE), `${right} right, then ${by}`).toMatchObject({ kind: 'unsure', way: null, marks: [] })
    }
    // Here only laying the boxes three or four semitones away shows that her first note was right.
    const leaps = [64, 67, 69, 72, 71, 67].map((m, i): TuneNote => [i * 0.5, i < 5 ? 0.5 : 1, m])
    expect(tell(plainly(leaps, { off: { 1: -4, 2: -4, 3: -4, 4: -4, 5: -4 } }), leaps)).toMatchObject({ kind: 'unsure', way: null, marks: [] })
    // And when all of it was, it is.
    expect(tell(plainly(TWICE, { key: 3 }), TWICE)).toMatchObject({ kind: 'start', way: 'lower' })
  })

  it('isn’t said when as many notes were right as they were', () => {
    expect(tell(plainly(LINE, { off: { 2: -3, 4: -3, 5: -3 } }), LINE)).toMatchObject({ kind: 'unsure', way: null })
  })

  it('has no way when it is about half an octave', () => {
    for (const key of [-5.5, 5.5]) expect(tell(plainly(LINE, { key }), LINE)).toMatchObject({ kind: 'listen', way: null, marks: [] })
  })

  it('is right about the way with real-ish voices', () => {
    const takes = many(70_000, 8, (r) => ({ ...herOwnWay(r), wrong: 0.1, key: r.pick([-4, -3, -2, 2, 3, 4]) }))
    const said = takes.map((t) => tell(t.heard, t.notes))
    const low = (t: Take) => t.truth.filter((x) => x && x.off < 0).length > t.truth.length / 2
    expect(said.filter((d) => d.kind === 'start').length).toBeGreaterThanOrEqual(4)
    said.forEach((d, i) => d.kind === 'start' && expect(d.way, `line ${i}`).toBe(low(takes[i]) ? 'higher' : 'lower'))
    expect(said.flatMap((d) => d.marks)).toEqual([])
    expect(said.some((d) => d.kind === 'sang')).toBe(false)
  })
})

describe('no singing', () => {
  const tunes = Array.from({ length: 30 }, (_, i) => madeUpLine(rng(80_000 + i), i % 3 === 0 ? 1 + ((i / 3) % 3) : undefined))
  const against = (heard: readonly Heard[]) => tunes.map((notes) => tell(heard, notes))

  it('an empty room, breathing and bumps: not heard', () => {
    const said = [1, 2].flatMap((seed) => against(onlyTheRoom(seed, 6)))
    expect(said.every((d) => d.kind === 'unheard' && !d.marks.length && !d.line.length)).toBe(true)
    expect(tell([], LINE).kind).toBe('unheard')
    expect(tell(plainly(LINE), []).kind).toBe('unheard')
  })

  it('talking and rapping: never "you sang the tune", and hardly ever an arrow', () => {
    const said = [1, 2, 3, 4].flatMap((v) => [talking(90_000 + v, 4, { voice: v - 1 }), talking(91_000 + v, 4, { voice: v - 1, rate: 6.5, spread: 2 })]).flatMap(against)
    expect(said.filter((d) => d.kind === 'sang')).toEqual([])
    expect(share(said, (d) => d.kind === 'unheard' || d.kind === 'unsure')).toBeGreaterThan(0.95)
    expect(share(said, (d) => d.kind === 'unheard')).toBeGreaterThan(0.5)
  })

  it('humming to herself, one long note or a few that belong to no tune: never "you sang the tune" for a line', () => {
    const hums = [1, 2, 3, 4].flatMap((v) => [humming(92_000 + v, 4), humming(93_000 + v, 5, 4)])
    const lines = tunes.filter((t) => t.length > 3)
    const said = hums.flatMap((h) => lines.map((notes) => tell(h, notes)))
    expect(said.filter((d) => d.kind === 'sang')).toEqual([])
    expect(share(said, (d) => d.marks.length > 0)).toBeLessThan(0.03)
  })

  it('one held hum on a tune that stays on its note, or hardly leaves it', () => {
    const hum = (semitone: number) => Array.from({ length: 300 }, (_, k): Heard => ({ at: k / 100, hz: k > 40 && k < 280 ? hzOf(semitone) : 0, level: -20 }))
    const same: TuneNote[] = [0, 1, 2, 3, 4].map((i) => [i * 0.5, 0.5, 66])
    expect(tell(hum(66), same).kind).toBe('unsure')
    expect(tell(plainly(same), same).kind).toBe('sang')
    // Sung without a breath, each note is only a dip in the loudness.
    expect(tell(hum(66).map((h) => (h.hz && (h.at - 0.41) % 0.48 < 0.04 ? { ...h, level: -30 } : h)), same).kind).toBe('sang')
    const rocking: TuneNote[] = same.map(([t, d], i) => [t, d, 66 + (i % 2)])
    expect(tell(hum(66.5), rocking).kind).toBe('unsure')
    // Somewhere else it isn't the shape of the tune either.
    expect(tell(hum(63.5), rocking).kind).toBe('unsure')
    expect(tell(plainly(rocking), rocking).kind).toBe('sang')
  })

  it('a hum isn’t told that it had the shape of the tune, only that it started high or low', () => {
    const hums = Array.from({ length: 40 }, (_, i) => {
      const r = rng(94_000 + i)
      let semitone = r.range(57, 71)
      return Array.from({ length: 1 + (i % 6) }, (): TuneNote => [0, r.range(0.4, 1.5), (semitone += r.gauss() * 2.5)])
    })
    const said = hums.flatMap((hum, i) => {
      const r = rng(95_000 + i)
      const heard = inTurn(hum, hum.map((_, note) => ({ note })), r)
      return [4, 5, 6, 8, 10].map((count) => tell(heard, madeUpLine(r, count)))
    })
    expect(share(said, (d) => d.kind === 'start')).toBeLessThan(0.03)
    expect(said.filter((d) => d.kind === 'sang')).toEqual([])
  })

  it('a siren going up is not a tune going up', () => {
    const up: TuneNote[] = [[0, 0.6, 64], [0.6, 0.6, 65], [1.2, 1.2, 67]]
    const siren = Array.from({ length: 260 }, (_, k): Heard => ({ at: k / 100, hz: k < 240 ? hzOf(63 + (k / 240) * 5) : 0, level: -20 }))
    expect(tell(siren, up).kind).toBe('unsure')
    expect(tell(plainly(up), up).kind).toBe('sang')
  })

  it('only a bit of the line: she wasn’t heard', () => {
    expect(tell(plainly(LINE).filter((h) => h.at < 1.2), LINE).kind).toBe('unheard')
  })

  it('another tune: never "you sang the tune"', () => {
    const said = uneven.flatMap((t, i) => [5, 9].map((k) => tell(t.heard, uneven[(i + k) % uneven.length].notes)))
    expect(said.filter((d) => d.kind === 'sang')).toEqual([])
    expect(share(said, (d) => d.marks.length > 0)).toBeLessThan(0.1)
  })
})

describe('very short and very long lines', () => {
  it('one to three notes: right ones are never marked, and are mostly told so', () => {
    const { said, unfair } = arrows(many(100_000, 12, (r) => ({ ...herOwnWay(r), wrong: 0, uneven: 0.6 }), (i) => 1 + (i % 3)))
    expect(unfair).toEqual([])
    expect(share(said, (d) => d.kind === 'sang')).toBeGreaterThan(0.5)
    const one: TuneNote[] = [[0, 0.8, 65]]
    expect(tell(plainly(one), one).kind).toBe('sang')
    expect(tell(plainly(one, { key: -2 }), one)).toMatchObject({ kind: 'start', way: 'higher', marks: [] })
  })

  it('twenty-five notes: the same rules, in a small part of a tenth of a second', () => {
    const takes = many(110_000, 2, (r) => ({ ...herOwnWay(r), wrong: 0.1 }), () => 25)
    expect(arrows(takes).unfair).toEqual([])
    const took = [0, 1, 2, 3, 4].map((i) => {
      const from = performance.now()
      tell(takes[i % 2].heard, takes[i % 2].notes)
      return performance.now() - from
    })
    expect(Math.min(...took)).toBeLessThan(100)
  })
})

describe('her voice on the boxes', () => {
  it('sits on the box of the note she sang, whenever and in whichever octave she sang it', () => {
    for (const how of [{}, { late: 2, slow: 1.3 }, { pause: 1, key: -12 }]) {
      const { line } = tell(plainly(LINE, how), LINE)
      LINE.forEach(([start, long, semitone], i) => {
        const here = line.filter((p) => p.at > start + 0.1 * long && p.at < start + 0.85 * long)
        expect(here.length, `note ${i}`).toBeGreaterThan(10)
        expect(here.every((p) => p.semitone === null || Math.abs(p.semitone - semitone) < 0.1), `note ${i} ${JSON.stringify(how)}`).toBe(true)
      })
    }
  })

  it('goes forward in the tune’s own time, inside it, and breaks where she stops', () => {
    for (const t of [...right, ...uneven]) {
      const { line, kind } = tell(t.heard, t.notes)
      const end = t.notes.at(-1)![0] + t.notes.at(-1)![1]
      expect(line.every((p, i) => p.at >= 0 && p.at <= end + 1e-9 && (i === 0 || p.at >= line[i - 1].at)), kind).toBe(true)
      expect(line.length > 0).toBe(kind !== 'unheard')
    }
    expect(tell(plainly(LINE, { pause: 1 }), LINE).line.filter((p) => p.semitone === null).length).toBeGreaterThanOrEqual(5)
    // A note too many between two boxes has no place on them: the line breaks, and doesn't stand still.
    const all = plainly(LINE)
    const extra = Array.from({ length: 30 }, (): Heard => ({ at: 0, hz: hzOf(61), level: -20 }))
    const { line } = tell([...all.slice(0, 110), ...extra, ...all.slice(110)].map((h, k) => ({ ...h, at: k / 100 })), LINE)
    expect(line.filter((p, i) => i > 0 && p.semitone !== null && line[i - 1].semitone !== null && p.at === line[i - 1].at)).toEqual([])
  })

  it('shows a marked box off the note, on the side the arrow comes from, and a low line low', () => {
    const at = (d: Told, i: number) => d.line.filter((p) => p.semitone !== null && p.at > LINE[i][0] + 0.1 && p.at < LINE[i][0] + LINE[i][1] - 0.1).map((p) => p.semitone! - LINE[i][2])
    expect(at(tell(plainly(LINE, { off: { 2: -2 } }), LINE), 2).every((d) => Math.abs(d + 2) < 0.1)).toBe(true)
    for (const key of [-4, -3, 4]) {
      const all = tell(plainly(LINE, { key }), LINE)
      expect(LINE.every((_, i) => at(all, i).every((d) => Math.abs(d - key) < 0.1)), `${key}`).toBe(true)
    }
  })

  it('doesn’t jump where only the ear slipped an octave for a moment', () => {
    const slips = plainly(LINE).map((h) => (h.at > 2 && h.at < 2.05 ? { ...h, hz: h.hz / 2 } : h))
    expect(tell(slips, LINE).line.every((p) => p.semitone === null || p.semitone > 60)).toBe(true)
  })
})

describe('the same line again and again', () => {
  const told = (kind: Told['kind'], way: Told['way'] = null): Told => ({ kind, way, marks: kind === 'place' ? [{ note: 1, way }] : [], line: kind === 'unheard' ? [] : [{ at: 0, semitone: 60 }] })
  const visit = (says: readonly Told[]) => says.reduce<Told[]>((before, t) => [...before, softened(t, before)], [])

  it('gets at most two directions in a visit', () => {
    const [place, start] = [told('place', 'higher'), told('start', 'lower')]
    expect(visit([place, start, place, place]).map((t) => t.kind)).toEqual(['place', 'start', 'unsure', 'unsure'])
    expect(softened(place, [place, start])).toMatchObject({ kind: 'unsure', way: null, marks: [], line: place.line })
    expect(visit([place, place, told('sang')]).at(-1)!.kind).toBe('sang')
  })

  it('isn’t told twice running that she wasn’t heard', () => {
    const [un, sang] = [told('unheard'), told('sang')]
    expect(visit([un, un, un]).map((t) => t.kind)).toEqual(['unheard', 'unsure', 'unsure'])
    expect(visit([un, sang, un]).map((t) => t.kind)).toEqual(['unheard', 'sang', 'unheard'])
  })

  it('changes nothing the first time', () => {
    for (const t of [told('place', 'higher'), told('unheard'), told('sang'), told('listen')]) expect(softened(t, [])).toBe(t)
  })
})

describe('her turn', () => {
  /** Pushes readings until it is done; when, and what it said on the way. */
  function run(seconds: number, heard: readonly Heard[]) {
    const turn = new Turn(seconds)
    const states = heard.map((h) => turn.push(h))
    const i = states.indexOf('done')
    return { turn, states, done: i < 0 ? null : heard[i].at }
  }
  const quiet = (from: number, seconds: number): Heard[] => Array.from({ length: Math.round(seconds * 100) }, (_, k) => ({ at: from + k / 100, hz: 0, level: -60 }))
  const then = (heard: readonly Heard[], seconds: number) => [...heard, ...quiet(heard.at(-1)!.at + 0.01, seconds)]

  it('ends a second and a half after her last note, and keeps all she sang', () => {
    const sung = plainly(LINE, { late: 1 })
    const { turn, states, done } = run(4.2, then(sung, 3))
    const last = sung.findLast((h) => h.hz > 0)!.at
    expect(done! - last).toBeGreaterThanOrEqual(1.5)
    expect(done! - last).toBeLessThan(1.55)
    expect(states[50]).toBe('waiting')
    expect(states[150]).toBe('singing')
    expect(tell(turn.heard, LINE).kind).toBe('sang')
    const kept = turn.heard.length
    expect(turn.push({ at: 99, hz: 300, level: -10 })).toBe('done')
    expect(turn.heard).toHaveLength(kept)
  })

  it('doesn’t cut her off in the middle: a stop of a second is fine', () => {
    expect(run(4.2, then(plainly(LINE, { pause: 1.2 }), 3)).done).toBeGreaterThan(5.9)
    for (const t of [...right, ...uneven]) {
      const end = t.notes.at(-1)![0] + t.notes.at(-1)![1]
      const { done } = run(end, then(t.heard, 3))
      expect(done!).toBeGreaterThan(Math.max(...t.truth.map((x) => x?.to ?? 0)))
    }
  })

  it('waits while she is quiet, not for ever, and a bump isn’t her starting', () => {
    expect(run(4, quiet(0, 20)).done).toBeCloseTo(8, 1)
    const bump = quiet(0, 20).map((h) => (h.at > 1 && h.at < 1.1 ? { ...h, hz: 200, level: -20 } : h))
    expect(run(4, bump).done).toBeCloseTo(8, 1)
    // Her start after a long wait still counts.
    const late = then(plainly(LINE, { late: 7 }), 3)
    expect(run(4.2, late).done).toBeGreaterThan(11)
  })

  it('stops by itself when the sound never does', () => {
    const on = Array.from({ length: 3000 }, (_, k): Heard => ({ at: 5 + k / 100, hz: 300, level: -20 }))
    expect(run(4, on).done).toBeCloseTo(5 + 4 * 1.5 + 3, 1)
  })
})
