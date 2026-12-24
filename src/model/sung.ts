/**
 * What the app may say about a line she sang back (version 1.16). The tune has stopped when she sings and
 * nothing keeps time for her, so she may start late, go slower, stop for a breath, leave a note out or sing
 * in another octave. So first it works out which stretch of her voice belongs to which box: of all the ways
 * to lay the boxes along her voice in order, the one that asks for the fewest odd things (the cheapest
 * "story"). Only then does it compare notes.
 *
 * It would rather say nothing than something unfair: a box gets an arrow only when the boxes beside it were
 * right, the note was held, and nothing speaks for her having sung it after all. It never says how well she
 * did, and nothing here is kept. Pure, so the checks can hold it against made-up voices.
 */
import type { TuneNote } from '../storage/schema'
import { hzOf, median, semitoneOf } from './dsp'
import { centsOff, type Heard } from './pitch'

export type Way = 'higher' | 'lower'

export interface Told {
  /**
   * sang: nearly every note was on the tune. place, places: one or two boxes to try again. start: the whole
   * line sat high or low. listen: something was off, but which way can't be known. unsure: she was heard, and
   * there is nothing it can honestly say. unheard: too little singing, or she talked.
   */
  kind: 'sang' | 'place' | 'places' | 'start' | 'listen' | 'unsure' | 'unheard'
  /** What to do about it, for place and start: she was low, so 'higher'. */
  way: Way | null
  /** At most two boxes, by their number in the tune. */
  marks: { note: number; way: Way | null }[]
  /** Her voice laid on the boxes: when in the tune, and which note (all of it moved by the same whole octaves); null where it breaks off. */
  line: { at: number; semitone: number | null }[]
}

const TURN = {
  /** Heard this long in all (seconds), she has begun. */
  begun: 0.2,
  /** Then quiet for this long (seconds), and she has finished. Any shorter cuts slow singers off in the middle. */
  quiet: 1.5,
  /** Nobody sings for this long (seconds), and the turn is over. */
  wait: 8,
  /** From when she began, a turn is never longer than this many times the tune, and this many seconds more. */
  times: 1.5,
  more: 3,
}

/** What a story costs. The numbers were found by trying many on made-up lines, and then held against others. */
const STORY = {
  /** Her voice is looked at in steps this long (seconds); longer ones will do to find whether it all sat high or low. */
  step: 0.02,
  coarse: 0.04,
  /** Being off a box is free up to `near` and costs 1 from `far` on, each hundredth of a second (`near` and `far` in hundredths of a semitone). */
  near: 30,
  far: 450,
  /** The same, where nothing is heard in a box, and where her voice is in no box at all. */
  silent: 0.27,
  stray: 1.1,
  /** A box left out; a box twice or half as long as it should be; a rest between two boxes. */
  leftOut: 9.5,
  length: 40,
  rest: 3.4,
  /** What a box gets back for starting where a new sound starts. */
  fresh: 11,
  /** The whole line slower or faster (these are tried; the cost is for twice or half), and the whole line higher or lower. */
  tempos: [1, 0.7, 0.8, 0.9, 1.12, 1.25, 1.4],
  tempo: 40,
  shift: 25,
  /** The shortest and longest a box can be, against its own length. */
  short: 0.35,
  long: 3,
  /**
   * For one question only: could she have sung this very box right? Then anything further off than `right`
   * (hundredths of a semitone) costs `wrong` in it, and a false start, a second go or a note too many costs
   * `besides`, however long it lasted.
   */
  right: 90,
  wrong: 3,
  besides: 45,
}

/** Whether it was singing at all. */
const VOICE = {
  /** This many semitones away from the middle of all that was heard isn't her: nobody's line goes that far. */
  away: 15,
  /**
   * Nothing from here up counts (Hz). The ear stops at 1000: when it slips an octave up from the C or so above the
   * middle one, it ends up just under that, and a right note seems a semitone or two too low.
   */
  top: 970,
  /** Heard for less than this share of the tune's own length, there is too little to go by. */
  least: 0.25,
  /** Singing mostly stays within a semitone for this long (seconds) at a time; talking hardly ever does. */
  held: 0.2,
  /** When less than this share of what was heard does, she was talking. */
  singing: 0.35,
}

/** When something may be said (pitches in hundredths of a semitone, times in seconds). */
const SAY = {
  /** On the note. */
  on: 60,
  /** Unless this share of the boxes was, the story isn't believed. */
  most: 0.5,
  /** The boxes beside a marked one have to be this near. */
  beside: 70,
  /** Off by this much, a box may be marked. From `lost` on nobody can tell up from down: half an octave is 600. */
  off: 90,
  lost: 450,
  /** From this far on, it has to have been heard in the same octave as the boxes beside it. */
  slip: 330,
  /** It has to have been heard for this long: a shorter one is over before it has settled. */
  lasts: 0.16,
  /** A note that moves by more than this from its first half to its second is a slide, not a note. */
  slides: 80,
  /** She was within `touching` of the right note for this long, between the boxes beside it: no mark. */
  touched: 0.05,
  touching: 50,
  /** Every story at another tempo that costs only this much more has to put the marked box in the same place (both ends together). */
  nearly: 10,
  moved: 0.16,
  /** Nor is there a mark when a story that costs only this much more has her singing the box right somewhere else. */
  instead: 30,
  /** Two notes this far apart are two notes, even without a new sound between them. */
  apart: 80,
  /** The whole line is said to sit high or low from this far (semitones), if that puts this many more boxes on the note, and this many more than half of them. */
  shift: 1,
  better: 2,
  shape: 1.5,
  /** Her voice goes up and down by at least this share of what the tune does: a hum doesn't. */
  moves: 0.5,
  /** The rest is for "sang the tune". No more than this share of what was heard may be outside the boxes. */
  outside: 0.2,
  /** Where the one box is that couldn't be told, no more than this long may be heard, unless she touched its note. */
  muddled: 0.1,
  /** Of a tune of no more than three notes, this share is held: talking hits a note now and then. */
  surely: 0.65,
}

/** Her turn, as readings come in: has she started, is she done? */
export class Turn {
  readonly heard: Heard[] = []
  private readonly longest: number
  private state: 'waiting' | 'singing' | 'done' = 'waiting'
  /** Seconds heard so far, when that began, and when she was last heard. */
  private sung = 0
  private began = 0
  private last = 0

  constructor(tuneSeconds: number) {
    this.longest = tuneSeconds * TURN.times + TURN.more
  }

  push(h: Heard): 'waiting' | 'singing' | 'done' {
    if (this.state === 'done') return 'done'
    const before = this.heard.at(-1)
    this.heard.push(h)
    if (h.hz > 0) {
      if (!this.sung) this.began = h.at
      this.sung += before ? Math.min(0.05, Math.max(0.001, h.at - before.at)) : 0.01
      this.last = h.at
      if (this.sung >= TURN.begun) this.state = 'singing'
    }
    const quiet = h.at - this.last >= TURN.quiet
    if (this.state === 'singing') {
      if (quiet || h.at - this.began >= this.longest) this.state = 'done'
    } else {
      // A bump or a cough a while ago wasn't her starting.
      if (quiet) this.sung = 0
      if (!this.sung && h.at - this.heard[0].at >= TURN.wait) this.state = 'done'
    }
    return this.state
  }
}

/** What may be said about her turn. `heard` is everything since it began; `notes` is the tune she was given. */
export function tell(heard: readonly Heard[], notes: readonly TuneNote[]): Told {
  const voice = voiceOnly(heard)
  if (!notes.length || !wasSung(voice, notes)) return { kind: 'unheard', way: null, marks: [], line: [] }
  const roughly = storyTeller(stepsOf(voice, STORY.coarse), notes)
  const l = lookAt(voice, notes, cheapest(SHIFTS.map((s) => roughly(1, s))).shift)
  const { shift } = l.story
  const line = laid(l)
  const told = (kind: Told['kind'], way: Way | null = null, marks: Told['marks'] = []): Told => ({ kind, way, marks, line })

  if (l.on < notes.length * SAY.most) return told('unsure')
  if (Math.abs(shift) >= SAY.shift) {
    const plain = lookAt(voice, notes, 0)
    if (!satElsewhere(l, plain)) return told('unsure')
    if (Math.abs(shift) * 100 >= SAY.lost) return told('listen')
    // The words are about her start: when that was on the tune, either way of looking at it, she only slid away later.
    return startedRight(l) || startedRight(plain) ? told('unsure') : told('start', wayFrom(shift))
  }
  const marks = toTryAgain(l)
  const known = marks.filter((m) => m.way)
  if (known.length === 2) return told('places', null, known)
  if (known.length === 1) return told('place', known[0].way, known)
  if (marks.length) return told('listen', null, marks)
  return told(sangIt(l) ? 'sang' : 'unsure')
}

const wayFrom = (off: number): Way => (off < 0 ? 'higher' : 'lower')

/** At most this many directions for the same line in a visit. */
const DIRECTIONS = 2
const directs = (t: Told): boolean => t.kind === 'place' || t.kind === 'places' || t.kind === 'start'

/** What is really said, after what was said about the same line before: no more than two directions in a visit, and not "unheard" twice running. */
export function softened(told: Told, before: readonly Told[]): Told {
  const directions = before.filter(directs).length
  const last = before.at(-1)
  // Only a line that wasn't heard has nothing laid on the boxes, so one that was softened last time still counts.
  const unheard = last?.kind === 'unheard' || (last?.kind === 'unsure' && !last.line.length)
  const again = told.kind === 'unheard' && unheard
  return again || (directs(told) && directions >= DIRECTIONS) ? { ...told, kind: 'unsure', way: null, marks: [] } : told
}

// ————— Was it singing? —————

/**
 * From just before the first note to just after the last. Now and then the ear takes three turns of the sound
 * for one, or a third of a turn, and is an octave and a fifth out: what is so far from the rest counts as not heard.
 */
function voiceOnly(heard: readonly Heard[]): Heard[] {
  const middle = median(heard.filter((h) => h.hz > 0).map((h) => semitoneOf(h.hz)))
  const voice = heard.map((h) => (h.hz > 0 && h.hz < VOICE.top && Math.abs(semitoneOf(h.hz) - middle) <= VOICE.away ? h : { ...h, hz: 0 }))
  const first = voice.findIndex((h) => h.hz > 0)
  const last = voice.findLastIndex((h) => h.hz > 0)
  return first < 0 ? [] : voice.slice(Math.max(0, first - 20), last + 21)
}

/** Seconds between readings. */
const everyOf = (voice: readonly Heard[]): number => (voice[voice.length - 1].at - voice[0].at) / Math.max(1, voice.length - 1)

/** The share of what was heard that stays on some note for a while. */
function heldShare(voice: readonly Heard[]): number {
  const stretch = Math.max(2, Math.round(VOICE.held / everyOf(voice)))
  let held = 0
  for (let i = 0, counted = 0; i + stretch <= voice.length; i++) {
    const hz = voice.slice(i, i + stretch).map((h) => h.hz)
    const low = Math.min(...hz)
    if (low <= 0 || semitoneOf(Math.max(...hz)) - semitoneOf(low) > 1) continue
    held += i + stretch - Math.max(i, counted)
    counted = i + stretch
  }
  return held / voice.filter((h) => h.hz > 0).length
}

function wasSung(voice: readonly Heard[], notes: readonly TuneNote[]): boolean {
  if (!voice.length) return false
  const seconds = voice.filter((h) => h.hz > 0).length * everyOf(voice)
  return seconds >= VOICE.least * notes.reduce((sum, [, long]) => sum + long, 0) && heldShare(voice) >= VOICE.singing
}

// ————— Which stretch of her voice is which box —————

/** Her voice in even steps: the note in each (0 when there is none), and how surely a new sound starts there. */
interface Steps {
  from: number
  step: number
  note: Float32Array
  fresh: Float32Array
}

/** Hundredths of a semitone from one note to another, in whichever octave. */
const between = (a: number, b: number): number => centsOff(hzOf(a), b)

function stepsOf(voice: readonly Heard[], step: number): Steps {
  const from = voice[0].at
  const count = Math.floor((voice[voice.length - 1].at - from) / step) + 1
  const note = new Float32Array(count)
  const loud = new Float32Array(count).fill(-120)
  for (const h of voice) {
    const i = Math.min(count - 1, Math.max(0, Math.floor((h.at - from) / step)))
    loud[i] = Math.max(loud[i], h.level)
    if (h.hz <= 0) continue
    const n = semitoneOf(h.hz)
    note[i] = note[i] && Math.abs(n - note[i]) < 1 ? (n + note[i]) / 2 : n
  }
  const fresh = new Float32Array(count + 1)
  for (let i = 1; i < count; i++) {
    if (!note[i]) continue
    // Voice after none; a jump to another note (an octave is only the ear slipping); a dip in loudness.
    if (!note[i - 1]) fresh[i] = 1
    else if (Math.abs(between(note[i], note[i - 1])) > 70) fresh[i] = 0.8
    else if (loud[i] - Math.min(loud[i - 1], loud[i - 2] ?? 0, loud[i - 3] ?? 0) > 4) fresh[i] = 0.7
  }
  return { from, step, note, fresh }
}

interface Place {
  from: number
  to: number
}
interface Story {
  /** When each box was sung, or null: left out. */
  places: (Place | null)[]
  cost: number
  /** How much slower than the tune she sang it, and how many semitones higher. */
  tempo: number
  shift: number
}

/** By halves of a semitone, up to half an octave either way; none first. */
const SHIFTS = Array.from({ length: 24 }, (_, i) => (i % 2 ? -(i + 1) / 4 : i / 4))

const cheapest = (stories: readonly Story[]): Story => stories.reduce((a, b) => (b.cost < a.cost ? b : a))

/** Tells the cheapest story there is for a tempo and a shift; or, with `right`, the cheapest in which she sang that box, on its note. */
function storyTeller({ from, step, note, fresh }: Steps, notes: readonly TuneNote[]): (tempo: number, shift: number, right?: number) => Story {
  const end = note.length
  const each = step / 0.01
  // Costs are added up along her voice once, so what a stretch costs is one number less another.
  const stray = new Float64Array(end + 1)
  for (let t = 0; t < end; t++) stray[t + 1] = stray[t] + (note[t] ? STORY.stray * each : 0)
  const known = new Map<number, Float64Array>()
  /** The cost of calling each step this note. The octave doesn't matter and shifts go by halves, so there are only 24. */
  const calling = (semitone: number, right: boolean): Float64Array => {
    const name = ((Math.round(semitone * 2) % 24) + 24) % 24
    const had = right ? undefined : known.get(name)
    if (had) return had
    const costs = new Float64Array(end + 1)
    for (let t = 0; t < end; t++) {
      const apart = Math.abs(note[t] - name / 2) % 12
      const off = 100 * Math.min(apart, 12 - apart)
      const cost = !note[t] ? STORY.silent : right && off > STORY.right ? STORY.wrong : Math.min(1, Math.max(0, off - STORY.near) / (STORY.far - STORY.near))
      costs[t + 1] = costs[t] + cost * each
    }
    if (!right) known.set(name, costs)
    return costs
  }

  return (tempo, shift, right = -1) => {
    const besides = right < 0 ? Infinity : STORY.besides
    /** For every step: the cheapest way to have come this far with the boxes until now behind her. */
    let sofar: Float64Array = stray.map((cost) => Math.min(cost, besides))
    const back: { starts: Int32Array; ends: Int32Array }[] = []
    const open = new Float64Array(end + 1)
    for (const [i, [, seconds, semitone]] of notes.entries()) {
      const costs = calling(semitone + shift, i === right)
      const want = Math.max(1, (seconds * tempo) / step)
      const least = Math.max(1, Math.round(Math.max(0.06 / step, want * STORY.short)))
      const most = Math.max(least + 2, Math.round(want * STORY.long))
      const length = Float64Array.from({ length: most + 1 }, (_, l) => (l < least ? 0 : STORY.length * Math.log2(l / want) ** 2))
      for (let t = 0; t <= end; t++) open[t] = sofar[t] - costs[t] - STORY.fresh * fresh[t]
      const starts = new Int32Array(end + 1)
      const ends = new Int32Array(end + 1)
      const next = new Float64Array(end + 1)
      let rested = Infinity
      let restedFrom = 0
      let more = Infinity
      let moreFrom = 0
      for (let t = 0; t <= end; t++) {
        // The box ends here, however long it was; or it was left out.
        let best = Infinity
        let start = -1
        for (let l = least, longest = Math.min(most, t); l <= longest; l++) {
          const cost = open[t - l] + length[l]
          if (cost < best) {
            best = cost
            start = t - l
          }
        }
        best += costs[t]
        if (i !== right && sofar[t] + STORY.leftOut <= best) {
          best = sofar[t] + STORY.leftOut
          start = -1
        }
        starts[t] = start
        // Or it ended a while ago, and she has rested since, or sung something besides.
        if (t) rested += stray[t] - stray[t - 1]
        next[t] = Math.min(best, rested, more)
        ends[t] = next[t] === best ? t : next[t] === rested ? restedFrom : moreFrom
        if (best + STORY.rest < rested) {
          rested = best + STORY.rest
          restedFrom = t
        }
        if (best + besides < more) {
          more = best + besides
          moreFrom = t
        }
      }
      back.push({ starts, ends })
      sofar = next
    }
    const places: (Place | null)[] = notes.map(() => null)
    for (let i = notes.length - 1, t = end; i >= 0; i--) {
      const stop = back[i].ends[t]
      const start = back[i].starts[stop]
      if (start >= 0) places[i] = { from: from + start * step, to: from + stop * step }
      t = start >= 0 ? start : stop
    }
    return { places, cost: sofar[end] + STORY.tempo * Math.log2(tempo) ** 2 + (shift ? STORY.shift : 0), tempo, shift }
  }
}

/** What she sang in one box, in hundredths of a semitone. */
interface Sung {
  /** How far off the note, and how far it slid. */
  off: number
  slid: number
  /** All that was heard where it had settled: how far from the note, with the octaves left in. */
  heard: number[]
  /** How long it was heard for, in seconds. */
  seconds: number
}

/** Null when it can't be told: too little was heard there, or it never settled. */
function sungIn(voice: readonly Heard[], place: Place, semitone: number): Sung | null {
  const inside = voice.filter((h) => h.at >= place.from && h.at < place.to)
  const all = inside.filter((h) => h.hz > 0)
  if (all.length < Math.max(6, inside.length * 0.35)) return null
  // The slide in at the front and the fall at the end don't count.
  const settled = all.length > 14 ? all.slice(Math.round(all.length * 0.2), Math.round(all.length * 0.9)) : all
  // About half an octave off, it flips between far up and far down: all of it is put on one side.
  const folded = settled.map((h) => centsOff(h.hz, semitone))
  const side = folded[folded.length >> 1]
  const cents = folded.map((c) => (Math.abs(c - side) > 600 ? c + (c < side ? 1200 : -1200) : c))
  const off = median(cents)
  if (cents.filter((c) => Math.abs(c - off) < 80).length < cents.length / 2) return null
  const half = cents.length >> 1
  return {
    off: off > 600 ? off - 1200 : off < -600 ? off + 1200 : off,
    slid: Math.abs(median(cents.slice(0, half)) - median(cents.slice(half))),
    heard: settled.map((h) => 100 * (semitoneOf(h.hz) - semitone)),
    seconds: all.length * everyOf(voice),
  }
}

/** The best story for one shift, and what was sung in each of its boxes. */
interface Look {
  voice: readonly Heard[]
  notes: readonly TuneNote[]
  steps: Steps
  story: Story
  /** The stories for the other tempos. */
  others: Story[]
  sung: (Sung | null)[]
  /** How many boxes were on the note. */
  on: number
}

function lookAt(voice: readonly Heard[], notes: readonly TuneNote[], shift: number): Look {
  const steps = stepsOf(voice, STORY.step)
  const teller = storyTeller(steps, notes)
  const stories = STORY.tempos.map((t) => teller(t, shift))
  const story = cheapest(stories)
  const sung = story.places.map((p, i) => p && sungIn(voice, p, notes[i][2] + shift))
  return { voice, notes, steps, story, others: stories.filter((s) => s !== story), sung, on: sung.filter((s) => s && Math.abs(s.off) <= SAY.on).length }
}

// ————— What may be said —————

/** Whether a new sound starts at the start of a box. */
function startsAnew({ steps, story }: Look, box: number): boolean {
  const k = Math.round((story.places[box]!.from - steps.from) / steps.step)
  return [-2, -1, 0, 1, 2].some((d) => steps.fresh[k + d] > 0)
}

/** She went up and down with the tune, whatever note she started on. */
function followed({ notes, sung }: Look): boolean {
  const height = (of: readonly number[]) => Math.max(...of) - Math.min(...of)
  return height(sung.flatMap((s, i) => (s ? [notes[i][2] + s.off / 100] : []))) >= SAY.moves * height(notes.map((n) => n[2]))
}

/** The whole line really sat higher or lower, and was the tune but for that: she is told that this was its shape. */
function satElsewhere(l: Look, plain: Look): boolean {
  const { notes } = l
  if (l.on < Math.min(notes.length, notes.length * SAY.most + SAY.shape) || !followed(l)) return false
  if (l.on < plain.on + Math.min(SAY.better, notes.length)) return false
  // A tune of a note or two: only when she was never on it.
  return notes.length > 2 || !plain.sung.some((_, i) => plain.story.places[i] && touched(plain, i))
}

/** The first note that could be told was on the tune as it is, whatever happened later. */
function startedRight({ sung, story }: Look): boolean {
  const first = sung.find((s) => s)
  return !!first && Math.abs(first.off + story.shift * 100) <= SAY.on
}

/** The boxes to try again: at most two, the furthest off, in the order of the tune. */
function toTryAgain(l: Look): Told['marks'] {
  const { story, sung, notes } = l
  const right = (i: number) => i < 0 || i >= notes.length || (sung[i] !== null && Math.abs(sung[i].off) <= SAY.beside)
  const found = sung.flatMap((s, note) => {
    if (!s || s.seconds < SAY.lasts || s.slid > SAY.slides || !right(note - 1) || !right(note + 1)) return []
    // When all of her line sat a touch high or low, it has to be off against the tune itself too.
    if (Math.abs(s.off) < SAY.off || Math.abs(s.off + story.shift * 100) < SAY.off) return []
    return inHerOctave(l, note) && ownNote(l, note) && !touched(l, note) && samePlace(l, note) && !elsewhere(l, note) ? [{ note, off: s.off }] : []
  })
  const sure = found.filter((m) => Math.abs(m.off) < SAY.lost)
  return (sure.length ? sure : found)
    .sort((a, b) => Math.abs(b.off) - Math.abs(a.off))
    .slice(0, 2)
    .sort((a, b) => a.note - b.note)
    .map((m) => ({ note: m.note, way: sure.length ? wayFrom(m.off) : null }))
}

/**
 * Far off its note, it was at least heard in the same octave as the boxes beside it. If not, it may be the ear that
 * slipped: when it takes two turns of the sound for three, or one for three, a right note seems to be a fourth or so away.
 */
function inHerOctave({ sung }: Look, i: number): boolean {
  const { off, heard } = sung[i]!
  if (Math.abs(off) < SAY.slip) return true
  return [sung[i - 1], sung[i + 1]].every((beside) => {
    if (!beside) return true
    const octaves = 1200 * Math.round((median(beside.heard) - beside.off) / 1200)
    return heard.filter((c) => Math.abs(c - octaves - off) < 80).length >= heard.length / 2
  })
}

/** It starts, and the next one starts, with a new sound or on another note. If not it may be a piece of the one beside it, and she left this box out. */
function ownNote(l: Look, i: number): boolean {
  const was = (j: number) => l.notes[j][2] + l.sung[j]!.off / 100
  const splits = (a: number, b: number) => a < 0 || b >= l.notes.length || Math.abs(between(was(a), was(b))) >= SAY.apart || startsAnew(l, b)
  return splits(i - 1, i) && splits(i, i + 1)
}

/** She was on the right note for a moment, near enough to this box to have meant it. */
function touched({ voice, notes, story, sung }: Look, i: number): boolean {
  const semitone = notes[i][2]
  const place = story.places[i]!
  const middle = (p: Place) => (p.from + p.to) / 2
  const another = (j: number) => Math.abs(between(semitone, notes[j][2])) >= 100
  const before = sung[i - 1] ? story.places[i - 1] : null
  const after = sung[i + 1] ? story.places[i + 1] : null
  const from = before ? (another(i - 1) ? middle(before) : before.to) : place.from - 0.3
  const to = after ? (another(i + 1) ? middle(after) : after.from) : place.to + 0.3
  let since: number | null = null
  for (const h of voice) {
    if (h.at < from || h.at >= to) continue
    if (h.hz > 0 && Math.abs(centsOff(h.hz, semitone + story.shift)) <= SAY.touching) {
      since ??= h.at
      if (h.at - since >= SAY.touched) return true
    } else since = null
  }
  return false
}

/** The other tempos whose stories are nearly as good put this box in the same place. */
function samePlace({ story, others }: Look, i: number): boolean {
  const here = story.places[i]!
  return others.every((o) => {
    const p = o.places[i]
    return o.cost > story.cost + SAY.nearly || (p !== null && Math.abs(p.from - here.from) + Math.abs(p.to - here.to) < SAY.moved)
  })
}

/** A story nearly as good has her singing this box right, and something besides: a false start, a second go, a wrong note she put right. */
function elsewhere(l: Look, i: number): boolean {
  const { voice, notes, steps, story } = l
  const teller = storyTeller(steps, notes)
  const other = cheapest([...new Set([1, story.tempo])].map((t) => teller(t, story.shift, i)))
  const leftOut = (s: Story) => s.places.filter((p) => !p).length
  if (!other.places[i] || other.cost > story.cost + SAY.instead || leftOut(other) > leftOut(story)) return false
  const s = sungIn(voice, other.places[i], notes[i][2] + story.shift)
  return s !== null && Math.abs(s.off) <= SAY.on
}

/** Every box but one was heard, all of them on the note, with little of her voice left over. */
function sangIt(l: Look): boolean {
  const { voice, notes, story, sung } = l
  const missing = sung.flatMap((s, i) => (s ? [] : [i]))
  if (story.shift || l.on + missing.length < notes.length || missing.length > (notes.length > 4 ? 1 : 0)) return false
  if (notes.length <= 3 && (heldShare(voice) < SAY.surely || sung.some((s) => s && s.slid > SAY.slides))) return false
  const all = voice.filter((h) => h.hz > 0)
  const inside = all.filter((h) => story.places.some((p, i) => p && sung[i] && h.at >= p.from && h.at < p.to))
  if (inside.length < all.length * (1 - SAY.outside)) return false
  // Something was sung where the missing box is, and it wasn't that.
  const muddled = (i: number) => {
    const from = story.places[i - 1]?.to ?? voice[0].at
    const to = story.places[i + 1]?.from ?? Infinity
    return all.filter((h) => h.at >= from && h.at < to).length * everyOf(voice) > SAY.muddled && !(story.places[i] && touched(l, i))
  }
  if (missing.some(muddled)) return false
  // A hum stays where it is. And when the tune does too, each note has to start anew.
  const stays = notes.every((n) => n[2] === notes[0][2])
  return stays ? notes.every((_, i) => i === 0 || !story.places[i] || startsAnew(l, i)) : followed(l)
}

// ————— Her line on the boxes —————

/** Her voice moved along so that each stretch sits on its own box, and by whole octaves so that the line sits on the tune. */
function laid({ voice, notes, story, sung }: Look): Told['line'] {
  const boxes = notes.flatMap(([start, seconds, semitone], i) => {
    const p = sung[i] ? story.places[i] : null
    return p ? [{ ...p, start, end: start + seconds, semitone }] : []
  })
  const end = notes[notes.length - 1][0] + notes[notes.length - 1][1]
  const first = voice.find((h) => h.hz > 0)!
  // Nothing fitted anywhere: from the start of the tune, at its own speed.
  if (!boxes.length) boxes.push({ from: first.at, to: first.at + end, start: 0, end, semitone: median(notes.map((n) => n[2])) })
  const heard = voice.filter((h) => h.hz > 0)
  const inBoxes = boxes.map((b) => heard.filter((h) => h.at >= b.from && h.at < b.to).map((h) => semitoneOf(h.hz)))
  const octaves = 12 * Math.round((median(inBoxes.flatMap((all, i) => all.map((n) => n - boxes[i].semitone))) - story.shift) / 12)
  // Inside one note the ear now and then slips an octave for a moment: that is put right, or the line would jump where she didn't.
  const mids = inBoxes.map((all) => median(all))
  const noteOf = (h: Heard): number => {
    const n = semitoneOf(h.hz)
    const i = boxes.findIndex((b) => h.at >= b.from && h.at < b.to)
    return i < 0 ? n : n - 12 * Math.round((n - mids[i]) / 12)
  }

  /** When in the tune a moment of her voice is; null: between two boxes that touch. */
  const when = (at: number): number | null => {
    const i = boxes.findIndex((b) => at < b.to)
    const b = boxes[i < 0 ? boxes.length - 1 : i]
    if (i < 0) return b.end + (at - b.to) / story.tempo
    if (at >= b.from) return b.start + ((at - b.from) / (b.to - b.from)) * (b.end - b.start)
    if (i === 0) return b.start - (b.from - at) / story.tempo
    const a = boxes[i - 1]
    return b.start - a.end < 0.02 ? null : a.end + ((at - a.to) / (b.from - a.to)) * (b.start - a.end)
  }
  const line: Told['line'] = []
  for (const h of voice) {
    const at = h.hz > 0 ? when(h.at) : null
    if (at !== null && at >= 0 && at <= end) line.push({ at, semitone: noteOf(h) - octaves })
    else if (line.length && line[line.length - 1].semitone !== null) line.push({ at: line[line.length - 1].at, semitone: null })
  }
  return line
}
