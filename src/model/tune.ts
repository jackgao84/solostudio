/**
 * A line's tune: worked out from a voice, sung in by a grown-up, or tapped on the keys (version 1.16). Pure, so
 * the checks can hold it against made-up singers whose every note is known.
 *
 * A wrong note here means she is told a right note is wrong, so everything leans one way: a note it isn't sure
 * of is marked for the grown-up, and a line with too many of those is left without a tune. Nothing from here is
 * a target until a grown-up has heard it and kept it.
 *
 * What it can't do: a note sung twice running comes out as one long one (in a voice with any echo, the second
 * start can't be told from the first one wavering), and very quick notes run together. A line tapped a quarter of a
 * second off may begin with the end of the line before. In a big hall two notes blur into one between them. So of
 * the lines it offers, one in five to ten lacks a quick note, and one in twenty to fifty has a wrong one, mostly
 * without a mark: each line has to be heard by a grown-up before it is kept.
 */
import type { TuneNote } from '../storage/schema'
import { quantile, semitoneOf } from './dsp'
import type { Heard, PitchTuning } from './pitch'

/**
 * For a grown-up's voice or a singer on a file. The tracker's own settings are for a child: they miss a low voice,
 * and they believe a half repeat too soon. In a full voice the second tone is often far louder than the first
 * (an "o" or "e" low down), and whole notes then came out an octave high. More than about five times louder and
 * they still do.
 */
export const LOW_VOICE: Partial<PitchTuning> = { low: 75, dip: 0.08, near: 0.08, deeper: 0 }

export const NOTES = {
  /** What a reading costs a note it isn't on: `fit` at `spread` semitones away, more further off, at most `most`. */
  spread: 0.42,
  fit: 0.6,
  most: 4,
  /** What an octave off costs: the tracker slips by one now and then. */
  octave: 1.2,
  /** What changing to another note costs, and starting or ending one: this is what keeps vibrato one note. */
  change: 9,
  rest: 6,
  /** What a moment with nothing heard costs a note, and what a moment with a voice in it costs a rest. */
  hole: 0.8,
  stray: 1.6,
  /** A voice this many dB under the loudest within `around` seconds is only half believed: it is mostly the room. */
  tail: 20,
  tailWidth: 20,
  around: 1.5,
  /** Moving faster than this (semitones in 0.04 s) is a slide between notes, and says little about either. */
  steep: 0.15,
  steepMost: 0.6,
  /** Holding still, to find the voice's own tuning: less than this in 0.08 s. */
  still: 0.18,
  /** Readings further than this (semitones) outside where nearly all of the voice is are slips. */
  outside: 5,
  /** The shortest note, in seconds. */
  shortest: 0.09,
  /** Shorter than this (seconds), straight into a note at least twice as long and at most `scoopFrom` semitones above: she slid up into it, and it is part of it. */
  scoop: 0.16,
  scoopFrom: 3,
  /** With this many notes, and this much of them in one scale, a note outside the scale has to be this much nearer, and is one to listen to. */
  scaleNotes: 12,
  scaleShare: 0.8,
  scale: 0.25,
}
export type NoteTuning = typeof NOTES

/** When a note is one for a grown-up to listen to. */
export const UNSURE = {
  /** Its middle is this far from the note: nearly as near to the next one. */
  off: 0.3,
  /** Less of its time than this lies on it. */
  held: 0.65,
  /** Shorter than this (seconds). */
  short: 0.13,
  /** This far (semitones) from the notes on both sides, the same way: a slip of an octave looks like that, and hardly any tune does. */
  leap: 9,
  /** Another note could as well be the one that begins the line: it is this little worse (see LINES). */
  start: 0.15,
  /** A line with more of these than this share gets no tune. */
  line: 0.2,
  /** With more of them than this share in the whole song, the voice isn't clear: then a line with even one gets none. */
  song: 0.125,
  /** A voice heard for this long in a line (seconds) that is in none of its notes: one is missing, and the line gets no tune. */
  missed: 0.2,
}
const isUnsure = (n: Sung): boolean => n.odd || Math.abs(n.off) > UNSURE.off || n.held < UNSURE.held || n.length < UNSURE.short

const semitones = (heard: readonly Heard[]): Float64Array => Float64Array.from(heard, (h) => (h.hz > 0 ? semitoneOf(h.hz) : NaN))
/** How loud it was; a broken reading counts as silence. */
const levels = (heard: readonly Heard[]): Float64Array => Float64Array.from(heard, (h) => (Number.isNaN(h.level) ? -120 : h.level))
const pitchClass = (semitone: number): number => ((semitone % 12) + 12) % 12

/** How far this voice's own tuning is from a piano's, -0.5 to 0.5 of a semitone, from the moments it holds still. */
function ownTuning(s: Float64Array, hop: number, still: number): number {
  const k = Math.max(1, Math.round(0.04 / hop))
  let a = 0
  let b = 0
  for (let i = k; i + k < s.length; i++) {
    if (Number.isNaN(s[i]) || !(Math.abs(s[i + k] - s[i - k]) < still)) continue
    a += Math.cos(2 * Math.PI * s[i])
    b += Math.sin(2 * Math.PI * s[i])
  }
  return a || b ? Math.atan2(b, a) / (2 * Math.PI) : 0
}

/** The loudest it is within `w` readings of each one. */
function loudestAround(level: Float64Array, w: number): Float64Array {
  const out = new Float64Array(level.length)
  /** Readings that could still be the loudest, loudest first. */
  const line: number[] = []
  let first = 0
  for (let i = 0; i < level.length + w; i++) {
    if (i < level.length) {
      while (line.length > first && level[line[line.length - 1]] <= level[i]) line.pop()
      line.push(i)
    }
    const at = i - w
    if (at < 0) continue
    while (line[first] < at - w) first++
    out[at] = level[line[first]]
  }
  return out
}

/** One note as it was sung: when, what, and how surely. */
interface Sung {
  start: number
  length: number
  semitone: number
  /** The middle of its readings, in semitones from the note. */
  off: number
  /** The share of its time that was heard and lay on it. */
  held: number
  /** It doesn't fit the notes around it: outside the song's scale, or a leap there and back. */
  odd: boolean
}

/** The seven notes of each major scale (a minor one has the same seven as some major one). */
const SCALE = [0, 2, 4, 5, 7, 9, 11]

/** Which of the twelve notes this song uses, when nearly all of it is in one scale. */
function scaleOf(notes: readonly Sung[], o: NoteTuning): boolean[] | null {
  if (notes.length < o.scaleNotes) return null
  const time = new Array<number>(12).fill(0)
  // A long note says no more about the scale than a short one.
  for (const n of notes) time[pitchClass(n.semitone)] += Math.min(0.5, n.length)
  const all = time.reduce((a, t) => a + t, 0)
  let best: boolean[] = []
  let most = 0
  for (let key = 0; key < 12; key++) {
    const inside = time.map((_, p) => SCALE.includes(pitchClass(p - key)))
    const part = time.reduce((a, t, p) => a + (inside[p] ? t : 0), 0) / all
    if (part <= most) continue
    most = part
    best = inside
  }
  return most >= o.scaleShare ? best : null
}

/** The cheapest story: one note after another, with rests, changing as seldom as fits the readings. */
function story(heard: readonly Heard[], s: Float64Array, hop: number, tuning: number, low: number, high: number, scale: readonly boolean[] | null, o: NoteTuning): Sung[] {
  const n = s.length
  const rest = high - low + 1
  const states = rest + 1
  /** Prices are for a hundredth of a second. */
  const per = hop / 0.01
  const k = Math.max(1, Math.round(0.02 / hop))
  const level = levels(heard)
  const loud = loudestAround(level, Math.round(o.around / hop))
  const outside = Float64Array.from({ length: rest }, (_, j) => (scale && !scale[pitchClass(j + low)] ? o.scale : 0))
  let was = new Float64Array(states).fill(1e9)
  was[rest] = 0
  let now = new Float64Array(states)
  const from = new Int16Array(n * states)
  for (let i = 0; i < n; i++) {
    const none = Number.isNaN(s[i])
    const most = Math.abs(s[i + k] - s[i - k]) > o.steep ? o.steepMost : o.most
    /** How sure it is that somebody is singing now, 0 to 1. */
    const here = none ? 0 : Math.min(1, Math.max(0, 0.5 + (level[i] - loud[i] + o.tail) / o.tailWidth))
    let best = 0
    for (let j = 1; j < states; j++) if (was[j] < was[best]) best = j
    for (let j = 0; j < states; j++) {
      const change = was[best] + (j === rest || best === rest ? o.rest : o.change)
      const stay = was[j] <= change
      let price: number
      if (j === rest) price = o.stray * here
      else {
        const d = Math.abs(s[i] - tuning - j - low) + outside[j]
        const fit = none ? 0 : Math.min(most, o.fit * (d / o.spread) ** 2, o.octave + o.fit * ((d - 12) / o.spread) ** 2)
        price = fit * here + o.hole * (1 - here)
      }
      now[j] = (stay ? was[j] : change) + price * per
      from[i * states + j] = stay ? j : best
    }
    ;[was, now] = [now, was]
  }
  // Back from the cheapest end.
  const at = new Int16Array(n)
  let j = was.indexOf(Math.min(...was))
  for (let i = n - 1; i >= 0; i--) {
    at[i] = j
    j = from[i * states + j]
  }
  const out: Sung[] = []
  for (let a = 0, b = 1; b <= n; b++) {
    if (b < n && at[b] === at[a]) continue
    const semitone = at[a] + low
    if (at[a] !== rest && (b - a) * hop >= o.shortest) {
      const sung = s.slice(a, b).filter((v) => !Number.isNaN(v))
      const held = sung.filter((v) => Math.abs(v - tuning - semitone) <= 0.5).length / (b - a)
      out.push({ start: heard[a].at, length: (b - a) * hop, semitone, off: quantile(sung, 0.5) - tuning - semitone, held, odd: false })
    }
    a = b
  }
  return out
}

/**
 * What was heard, in semitones, and the range nearly all of the voice is in. Readings outside it are slips: one that
 * is whole octaves from where the voice just was is put back there, the others say nothing.
 */
function voiceIn(heard: readonly Heard[], o: NoteTuning): { s: Float64Array; low: number; high: number } | null {
  const s = semitones(heard)
  const voiced = s.filter((v) => !Number.isNaN(v))
  if (!voiced.length) return null
  const low = Math.floor(quantile(voiced, 0.05) - o.outside)
  const high = Math.ceil(quantile(voiced, 0.95) + o.outside)
  let last = NaN
  for (let i = 0; i < s.length; i++) {
    if (s[i] < low || s[i] > high) {
      const back = s[i] + 12 * Math.round((last - s[i]) / 12)
      s[i] = Math.abs(back - last) < 1.5 ? back : NaN
    }
    if (!Number.isNaN(s[i])) last = s[i]
  }
  return { s, low, high }
}

function sungNotes(heard: readonly Heard[], hop: number, o: NoteTuning): Sung[] {
  const voice = voiceIn(heard, o)
  if (!voice) return []
  const { s, low, high } = voice
  const tuning = ownTuning(s, hop, o.still)
  const first = story(heard, s, hop, tuning, low, high, null, o)
  const scale = scaleOf(first, o)
  return withOdd(withoutScoops(scale ? story(heard, s, hop, tuning, low, high, scale, o) : first, o), scale)
}

/** Says which notes don't fit the ones around them. */
function withOdd(notes: readonly Sung[], scale: readonly boolean[] | null): Sung[] {
  return notes.map((n, i) => {
    const before = i ? n.semitone - notes[i - 1].semitone : 0
    const after = i + 1 < notes.length ? n.semitone - notes[i + 1].semitone : 0
    const leap = before * after > 0 && Math.min(Math.abs(before), Math.abs(after)) >= UNSURE.leap
    return { ...n, odd: leap || (!!scale && !scale[pitchClass(n.semitone)]) }
  })
}

/** Singers slide up into notes from below; where the slide lingers it looks like a short note of its own. */
function withoutScoops(notes: readonly Sung[], o: NoteTuning): Sung[] {
  const out: Sung[] = []
  for (const n of notes) {
    const was = out[out.length - 1]
    const up = was ? n.semitone - was.semitone : 0
    if (!was || was.length >= o.scoop || n.length < 2 * was.length || up < 1 || up > o.scoopFrom || n.start - was.start - was.length > 0.02) out.push(n)
    else out[out.length - 1] = { ...n, start: was.start, length: n.start + n.length - was.start }
  }
  return out
}

const plain = (n: Sung): TuneNote => [n.start, n.length, n.semitone]
/** A tenth of a millisecond is plenty, and keeps two equal sums equal. */
const tidy = (seconds: number): number => Math.round(seconds * 1e4) / 1e4

/** What a voice sang, as notes: its own tuning found first, then whole semitones. Times are the recording's own seconds; `hop` is the seconds between readings. */
export function tuneNotes(heard: readonly Heard[], hop: number, tuning: Partial<NoteTuning> = {}): TuneNote[] {
  return sungNotes(heard, hop, { ...NOTES, ...tuning }).map(plain)
}

// ---- Sung, or rapped? ----------------------------------------------------------------------------

export const SUNG = {
  /** Less voice than this (seconds) can't be told either way. */
  least: 0.3,
  /** A jump bigger than this between two readings is a new stretch. */
  jump: 0.9,
  /** Vibrato is smoothed away over this long either side (seconds). */
  smooth: 0.09,
  /** Held: within this many semitones for at least this long (seconds). */
  flat: 0.6,
  long: 0.12,
  /** Sung is when the share of the voice that is held, less this much for each semitone a second it slides, is at least `enough`. */
  slide: 0.07,
  enough: 0.55,
}

/** How long a voice was heard for, what share of that was held, and how fast it usually slides (semitones a second). */
function steadiness(heard: readonly Heard[], from: number, to: number): { heard: number; held: number; slide: number } {
  const part = heard.filter((h) => h.at >= from && h.at < to)
  if (part.length < 2) return { heard: 0, held: 0, slide: 0 }
  const hop = (part[part.length - 1].at - part[0].at) / (part.length - 1)
  const s = semitones(part)
  const w = Math.round(SUNG.smooth / hop)
  const k = Math.max(1, Math.round(0.04 / hop))
  const slides: number[] = []
  let voiced = 0
  let held = 0
  for (let a = 0; a < s.length; a++) {
    if (Number.isNaN(s[a])) continue
    const start = a
    while (a + 1 < s.length && Math.abs(s[a + 1] - s[a]) < SUNG.jump) a++
    const run = s.subarray(start, a + 1)
    if (run.length < k) continue
    voiced += run.length
    const smooth = run.map((_, i) => {
      const near = run.subarray(Math.max(0, i - w), i + w + 1)
      return near.reduce((x, v) => x + v, 0) / near.length
    })
    for (let i = k; i + k < smooth.length; i++) slides.push(Math.abs(smooth[i + k] - smooth[i - k]) / (2 * k * hop))
    for (let i = 0; i < smooth.length; ) {
      let low = smooth[i]
      let high = smooth[i]
      let end = i
      while (end < smooth.length) {
        low = Math.min(low, smooth[end])
        high = Math.max(high, smooth[end])
        if (high - low > SUNG.flat) break
        end++
      }
      const long = (end - i) * hop >= SUNG.long
      if (long) held += end - i
      i = long ? end : i + 1
    }
  }
  return { heard: voiced * hop, held: voiced ? held / voiced : 0, slide: slides.length ? quantile(slides, 0.5) : 0 }
}

const steady = (x: { held: number; slide: number }): boolean => x.held - SUNG.slide * x.slide >= SUNG.enough

/** Is this stretch sung: notes that are held, not rap or talk? */
export function looksSung(heard: readonly Heard[], from: number, to: number): boolean {
  const x = steadiness(heard, from, to)
  return x.heard >= SUNG.least && steady(x)
}

// ---- Line by line --------------------------------------------------------------------------------

/** A line's start and the next line's start (or the part's end), in the music's seconds. */
export interface LineSpan {
  id: string
  from: number
  to: number
  /** Not a line: a part whose lines aren't timed. Nothing is looked for in it, but the line before it ends there. */
  edge?: boolean
}

export const LINES = {
  /** A line's first note is looked for this long before its start was tapped, and this long after (seconds). */
  before: 0.5,
  after: 0.3,
  /** A rest just before a note says a line begins there; longer than this says no more. */
  rest: 0.4,
  /** What each second away from the tap takes off that. */
  away: 0.5,
  /** This little before the line's start is only a late tap: the note is trimmed, and the rest stays in time with the music. */
  trim: 0.15,
  /** A note held from well before a line's start to this long after it is two: the last of one line and the first of the next, sung the same (seconds). */
  through: 0.2,
}

/**
 * The number of the note that begins the line tapped at `at`: near it, and after a rest if there is one. `sure` is
 * how much better it is than the next best.
 */
function firstNote(notes: readonly TuneNote[], at: number): { first: number; sure: number } {
  let first = notes.findIndex(([start]) => start - at >= -LINES.before)
  if (first < 0) return { first: notes.length, sure: Infinity }
  let most = -Infinity
  let second = -Infinity
  for (let i = first; i < notes.length && notes[i][0] - at <= LINES.after; i++) {
    const rest = i ? notes[i][0] - notes[i - 1][0] - notes[i - 1][1] : LINES.rest
    const worth = Math.min(LINES.rest, rest) - LINES.away * Math.abs(notes[i][0] - at)
    second = Math.max(second, Math.min(most, worth))
    if (worth <= most) continue
    most = worth
    first = i
  }
  return { first, sure: most - second }
}

/**
 * Counted from the line's start. A kept tune can't start before 0, so a line with a longer pick-up counts from its
 * own first note, which is `early` (seconds) before the line's start.
 */
function fromLine(notes: readonly TuneNote[], start: number): { notes: TuneNote[]; early: number } {
  if (!notes.length) return { notes: [], early: 0 }
  const [at, length, semitone] = notes[0]
  const before = Math.max(0, start - at)
  const trim = before <= LINES.trim && length - before >= NOTES.shortest
  const early = trim ? 0 : before
  const zero = start - early
  return {
    notes: [[tidy(Math.max(0, at - zero)), tidy(trim ? length - before : length), semitone], ...notes.slice(1).map(([s, l, m]): TuneNote => [tidy(s - zero), tidy(l), m])],
    early: tidy(early),
  }
}

/** The notes, with one that goes on through the starts of lines cut in two at each. `of` is its number before. */
function cutAtLines(notes: readonly TuneNote[], lines: readonly LineSpan[]): { note: TuneNote; of: number }[] {
  const starts = lines.map((l) => l.from).sort((a, b) => a - b)
  return notes.flatMap(([start, length, semitone], of) => {
    const end = start + length
    const cuts = [start, ...starts.filter((at) => start < at - LINES.before && end > at + LINES.through), end]
    return cuts.slice(1).map((to, i) => ({ note: [cuts[i], to - cuts[i], semitone] as TuneNote, of }))
  })
}

/** Which notes are which line's, by number: from `a` up to (not including) `b`; and whether its first and last could be another line's. */
function rangeOf(notes: readonly TuneNote[], line: LineSpan, lines: readonly LineSpan[]): { a: number; b: number; vague: [boolean, boolean] } {
  const after = notes.findIndex(([start]) => start >= line.to)
  const end = after < 0 ? notes.length : after
  const next = lines.find((o) => o.from > line.from && Math.abs(o.from - line.to) < LINES.before)
  const mine = firstNote(notes, line.from)
  const theirs = next ? firstNote(notes, next.from) : { first: notes.length, sure: Infinity }
  // The next line may begin a little after its tap; the end of a part is only an end.
  const b = next && Math.abs(next.from - line.to) < 0.05 ? theirs.first : Math.min(end, theirs.first)
  return { a: mine.first, b, vague: [mine.sure < UNSURE.start, b === theirs.first && theirs.sure < UNSURE.start] }
}

/**
 * Each line's own notes, counted from its start. A pick-up just before a line belongs to it, not to the line
 * before; so give it every line of the song at once.
 */
export function notesByLine(notes: readonly TuneNote[], lines: readonly LineSpan[]): Record<string, TuneNote[]> {
  const cut = cutAtLines(notes, lines).map((c) => c.note)
  return Object.fromEntries(
    lines.map((l) => {
      const { a, b } = rangeOf(cut, l, lines)
      return [l.id, fromLine(cut.slice(a, b), l.from).notes]
    }),
  )
}

/** When a voice was clearly heard that is in no note. */
function missed(heard: readonly Heard[], hop: number, notes: readonly Sung[]): number[] {
  const s = voiceIn(heard, NOTES)?.s ?? []
  const loud = loudestAround(levels(heard), Math.round(NOTES.around / hop))
  let i = 0
  return heard.flatMap((h, k) => {
    while (i < notes.length && h.at >= notes[i].start + notes[i].length - hop / 2) i++
    const noted = i < notes.length && h.at >= notes[i].start - hop / 2
    return !noted && !Number.isNaN(s[k]) && h.level > loud[k] - NOTES.tail ? [h.at] : []
  })
}

/** What was found for one line. */
export interface LineFound {
  /** Its tune; empty when there is none to offer, and a grown-up has to tap it or sing it in. */
  notes: TuneNote[]
  /** False when it was heard and is rapped or talked: any notes it has are guesses, to be left out unless a grown-up knows better. */
  sung: boolean
  /** The numbers of the notes it isn't sure of: the ones a grown-up should listen to. */
  unsure: number[]
  /** Its first note is this long before the line's own start, and the notes are counted from there (seconds). */
  early?: number
}

/** The tunes of a song's lines (not of its edges), from what was heard of its voice. `clear` says whether the voice can be trusted during a line. */
export function tunesOf(heard: readonly Heard[], hop: number, lines: readonly LineSpan[], clear: (l: LineSpan) => boolean = () => true): Record<string, LineFound> {
  const without = (some: readonly LineSpan[]) => heard.map((h) => (some.some((l) => h.at >= l.from && h.at < l.to) ? { ...h, hz: 0 } : h))
  const lost = lines.filter((l) => !clear(l))
  const talked = lines.filter((l) => {
    const x = steadiness(heard, l.from, l.to)
    return !lost.includes(l) && x.heard >= SUNG.least && !steady(x)
  })
  // Rap has no notes, and would only blur the song's own tuning and scale: the sung lines are read without it.
  const song = sungNotes(without([...lost, ...talked]), hop, NOTES)
  const guesses = talked.length ? sungNotes(without(lost), hop, NOTES) : song
  const most = song.filter(isUnsure).length > song.length * UNSURE.song ? 0 : UNSURE.line
  const loose = missed(heard, hop, song)
  return Object.fromEntries(
    lines.filter((l) => !l.edge).map((l): [string, LineFound] => {
      const sung = !talked.includes(l)
      const from = sung ? song : guesses
      const cut = cutAtLines(from.map(plain), lines)
      const notes = cut.map((c) => c.note)
      const { a, b, vague } = rangeOf(notes, l, lines)
      const unsure = cut.slice(a, b).flatMap((c, i) => (isUnsure(from[c.of]) || (vague[0] && !i) || (vague[1] && i === b - a - 1) ? [i] : []))
      const whole = loose.filter((t) => t >= l.from && t < l.to).length * hop < UNSURE.missed
      const good = !lost.includes(l) && (!sung || (looksSung(heard, l.from, l.to) && whole && unsure.length <= (b - a) * most))
      const own = fromLine(good ? notes.slice(a, b) : [], l.from)
      return [l.id, { notes: own.notes, sung, unsure: good ? unsure : [], ...(own.early ? { early: own.early } : {}) }]
    }),
  )
}

// ---- Sung in twice -------------------------------------------------------------------------------

/** At least this much of two goes must agree for them to count. */
export const AGREE = 0.8
const GOES = {
  /** How much slower or faster the second go may be, and the steps tried between. */
  slower: 1.4,
  step: 1.03,
  /** Whole octaves apart, up or down, and a semitone either side: nobody starts twice on quite the same note. */
  octaves: [0, -12, 12, -24, 24].flatMap((o) => [o, o - 1, o + 1]),
  /** A note counts when the other go is on it for this share of its time. */
  on: 0.5,
}

/** The notes of `a` that `b` is on for enough of their time. */
const shared = (a: readonly TuneNote[], b: readonly TuneNote[]): TuneNote[] =>
  a.filter(([start, length, semitone]) => {
    let on = 0
    for (const [s, l, m] of b) if (m === semitone) on += Math.max(0, Math.min(start + length, s + l) - Math.max(start, s))
    return on >= length * GOES.on
  })
const seconds = (notes: readonly TuneNote[]): number => notes.reduce((t, n) => t + n[1], 0)

/**
 * Two goes at a line by a grown-up, with no music: the notes both have, and how much of the two that is. The
 * second go may be slower or later, whole octaves away, or a semitone off. The notes are the first go's,
 * counted from its start.
 */
export function agreed(a: readonly TuneNote[], b: readonly TuneNote[]): { notes: TuneNote[]; share: number } {
  let notes: TuneNote[] = []
  let share = 0
  const tried = new Set<string>()
  for (let speed = 1 / GOES.slower; speed <= GOES.slower * 1.001; speed *= GOES.step)
    for (const octave of GOES.octaves)
      for (const [start, , m] of a)
        for (const [s, , k] of b) {
          if (k + octave !== m) continue
          const shift = start - s * speed
          const way = `${speed.toFixed(3)} ${octave} ${shift.toFixed(2)}`
          if (tried.has(way)) continue
          tried.add(way)
          const other = b.map(([from, length, q]): TuneNote => [from * speed + shift, length * speed, q + octave])
          const both = shared(a, other)
          const now = (seconds(both) + seconds(shared(other, a))) / (seconds(a) + seconds(other))
          if (now <= share + 1e-9) continue
          share = now
          notes = both
        }
  return { notes: notes.map(([s, l, m]) => [tidy(s - a[0][0]), tidy(l), m]), share }
}

// ---- Tapped on the keys, and put right by hand ---------------------------------------------------

/** A key pressed for less than this (seconds) was brushed by mistake. */
export const BRUSHED = 0.06

/**
 * A line tapped on the keys. `down` and `up` are seconds: from the line's start when it was tapped with the
 * music, from anywhere when not. One key at a time: the next one ends the one before. Without music it starts
 * at 0, and if it took longer than the line does it is brought down to the line's own length.
 */
export function fromKeys(taps: readonly { down: number; up: number; semitone: number }[], line: { seconds: number | null; withMusic: boolean }): TuneNote[] {
  const meant = taps.filter((t) => t.up - t.down >= BRUSHED).sort((a, b) => a.down - b.down)
  const end = line.withMusic && line.seconds ? line.seconds : Infinity
  const notes = meant
    .map((t, i): TuneNote => {
      const from = line.withMusic ? Math.max(0, t.down) : t.down
      return [from, Math.min(t.up, meant[i + 1]?.down ?? Infinity, end) - from, t.semitone]
    })
    .filter(([, length]) => length >= BRUSHED)
  if (!notes.length) return []
  const last = notes[notes.length - 1]
  const zero = line.withMusic ? 0 : notes[0][0]
  const speed = !line.withMusic && line.seconds ? Math.min(1, line.seconds / (last[0] + last[1] - zero)) : 1
  return notes.map(([s, l, m]) => [tidy((s - zero) * speed), tidy(l * speed), m])
}

/** A key only tapped, not held (seconds): the note is meant to last until the next one, for up to `ring`. */
const TAPPED = { brief: 0.25, ring: 0.6, last: 0.4 }

/** A line whose keys were only tapped: each such note rings on to the next, as it does when sung. Held notes stay as they are. */
export function ringOn(notes: readonly TuneNote[]): TuneNote[] {
  const out = notes.map(([start, length, semitone], i): TuneNote => {
    const next = notes[i + 1]?.[0]
    return [start, length >= TAPPED.brief || next == null ? length : tidy(Math.max(length, Math.min(TAPPED.ring, next - start))), semitone]
  })
  const last = out[out.length - 1]
  if (last && last[1] < TAPPED.brief) {
    const others = out.slice(0, -1).map((n) => n[1]).sort((a, b) => a - b)
    last[1] = Math.max(last[1], others[Math.floor(others.length / 2)] ?? TAPPED.last)
  }
  return out
}

/** One note moved up or down by whole semitones. */
export function moveNote(notes: readonly TuneNote[], i: number, by: number): TuneNote[] {
  return notes.map(([start, length, semitone], k) => [start, length, k === i ? semitone + by : semitone])
}

/** The tune without one of its notes; the others stay where they are. */
export function dropNote(notes: readonly TuneNote[], i: number): TuneNote[] {
  return notes.filter((_, k) => k !== i).map(([start, length, semitone]) => [start, length, semitone])
}

/** Only the letters, the marks that belong to them, and the numbers. */
const bare = (words: string): string => words.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '')

/** The same words, whatever the capitals, spaces and punctuation: a chorus that comes round again. */
export function sameWords(a: string, b: string): boolean {
  return bare(a) !== '' && bare(a) === bare(b)
}
