/**
 * Copy the tune (version 1.16): short made-up tunes to sing back, so she can try the singing pages with no
 * song set up at all. The first has three notes a step apart; the later ones are longer, with a small leap.
 * They sit around a middle note, `home`, which moves gently to where her own voice sits. Pure.
 */
import type { TuneNote } from '../storage/schema'
import { quantile, semitoneOf } from './dsp'
import type { Heard } from './pitch'

/** How many tunes there are in a go. */
export const TUNES = 5
/** The middle of the first tune (a whole MIDI semitone): the E above middle C. */
export const HOME = 64

/** The middle may move this far, and no note is ever outside these (whole MIDI semitones). */
const HOMES = { low: 60, high: 69 }
const NOTES = { low: 58, high: 74 }

/** The notes of a major scale around its third note, which is the middle: from the first note of the scale up to the sixth. */
const SCALE = [-4, -2, 0, 1, 3, 5]
const MIDDLE = SCALE.indexOf(0)

/** For each tune: how many notes, how many steps of the scale it may move at once (it does so once), how long a note is (seconds), and whether one of them is held. */
const SHAPES = [
  { notes: 3, leap: 1, seconds: 0.6, held: false },
  { notes: 4, leap: 1, seconds: 0.6, held: false },
  { notes: 4, leap: 2, seconds: 0.55, held: false },
  { notes: 5, leap: 2, seconds: 0.5, held: false },
  { notes: 6, leap: 3, seconds: 0.5, held: true },
]
/** A held note, and the last one, are this many times as long. */
const LONGER = 2

/** Tune number `n` (from 0) around `home`. `rand` gives numbers from 0 up to 1. */
export function copyTune(n: number, home: number, rand: () => number): TuneNote[] {
  const shape = SHAPES[Math.min(SHAPES.length - 1, Math.max(0, n))]
  const middle = Math.min(HOMES.high, Math.max(HOMES.low, Math.round(home)))
  const ways = walks(shape.notes, shape.leap, middle)
  const pick = (count: number) => Math.min(count - 1, Math.floor(rand() * count))
  const way = ways[pick(ways.length)]
  const held = shape.held ? 1 + pick(shape.notes - 2) : -1
  let start = 0
  return way.map((step, i) => {
    const seconds = shape.seconds * (i === held || i === way.length - 1 ? LONGER : 1)
    const note: TuneNote = [Math.round(start * 100) / 100, seconds, middle + SCALE[step]]
    start += seconds
    return note
  })
}

/** Every tune there is of so many notes, as places in the scale: it starts in the middle, never stays on a note, and ends near the middle. */
function walks(notes: number, leap: number, middle: number): number[][] {
  const inside = (step: number) => step >= 0 && step < SCALE.length && middle + SCALE[step] >= NOTES.low && middle + SCALE[step] <= NOTES.high
  let ways = [[MIDDLE]]
  for (let i = 1; i < notes; i++) {
    ways = ways.flatMap((way) => SCALE.map((_, step) => [...way, step]).filter((w) => inside(w[i]) && w[i] !== w[i - 1] && Math.abs(w[i] - w[i - 1]) <= leap))
  }
  return ways.filter((way) => {
    const leaps = way.filter((step, i) => i > 0 && Math.abs(step - way[i - 1]) > 1).length
    const going = new Set(way).size >= Math.min(3, notes - 1)
    return going && leaps === (leap > 1 ? 1 : 0) && Math.abs(SCALE[way[notes - 1]]) <= 3
  })
}

/** Her voice within this many semitones of the middle is near enough: every tune reaches that far from it. */
const NEAR = 2.5
/** The middle moves by no more than this at a time (semitones). */
const GENTLY = 2
/** Heard for less than this (readings), nothing can be said about where she sings. */
const ENOUGH = 30

/** The middle for the next tune: a little nearer to where she really sang. An octave away is the same place. */
export function nextHome(home: number, heard: readonly Heard[]): number {
  const sung = heard.filter((h) => h.hz > 0).map((h) => semitoneOf(h.hz))
  const here = Math.min(HOMES.high, Math.max(HOMES.low, Math.round(home)))
  if (sung.length < ENOUGH) return here
  const away = (quantile(sung, 0.1) + quantile(sung, 0.9)) / 2 - here
  // Seven semitones lower is lower, not five higher in another octave.
  const off = Math.abs(away) <= 8 ? away : away - 12 * Math.round(away / 12)
  if (Math.abs(off) <= NEAR) return here
  const move = Math.min(GENTLY, Math.max(-GENTLY, Math.round(off / 2)))
  return Math.min(HOMES.high, Math.max(HOMES.low, here + move))
}
