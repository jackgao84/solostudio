/**
 * Moments to watch again (version 1.15): where her dancing and the dance she copies differ, from the
 * two bodies the tracker followed (see media/watch-along.ts). The tracker is sometimes wrong and sure of
 * itself, bodies and cameras differ, and everyone is a little uneven, so this looks for what stands out
 * from how the two usually compare, and says nothing when it can't tell. It never says how well she did.
 * Pure, so the checks can read it.
 */
import type { Pair } from './in-time'

/** The points that matter, as the tracker numbers them. */
const P = { ls: 11, rs: 12, le: 13, re: 14, lw: 15, rw: 16, lh: 23, rh: 24, lk: 25, rk: 26, la: 27, ra: 28 } as const
/** Each limb in two pieces: [from, to, the same piece on the other side]; then across the shoulders and the hips. */
const PIECES = [
  [P.ls, P.le, 1], [P.rs, P.re, 0], [P.le, P.lw, 3], [P.re, P.rw, 2],
  [P.lh, P.lk, 5], [P.rh, P.rk, 4], [P.lk, P.la, 7], [P.rk, P.ra, 6],
  [P.rs, P.ls, 8], [P.rh, P.lh, 9],
] as const
const EVERY = [0, 1, 2, 3, 4, 5, 6, 7]
const [ARMS, LEGS, ACROSS] = [[0, 1, 2, 3], [4, 5, 6, 7], [8, 9]]
/** One limb at a time, left and right next to each other: a leg that does something else would be lost in the middle of the two. */
const LIMBS = [
  ['arms', [0, 2]], ['arms', [1, 3]],
  ['legs', [4, 6]], ['legs', [5, 7]],
] as const

/** One picture's 33 points: x and y as shares of the picture, and how sure the tracker says it is. */
export type Points = readonly (readonly number[])[]
/** One picture of a video, looked at twice: as it is, and the other way round (and turned back). */
export interface Look {
  /** Seconds into the video. */
  t: number
  /** The body, or null when there isn't exactly one to follow. */
  at: Points | null
  again: Points | null
}
export interface Track {
  /** The picture's shape (any unit). */
  w: number
  h: number
  /** In the order of the video; a slow iPad looks less often. */
  looks: readonly Look[]
}

export type Part = 'arms' | 'legs' | 'timing'
export interface Moment {
  part: Part
  /** In the demo's own time (seconds). */
  from: number
  to: number
  /** How far it stands out (1 is just enough). For choosing only: nobody is shown it. */
  weight: number
}
/**
 * What came of it, for the grown-ups: something was found; both were followed and nothing stood out; one of
 * the two couldn't be followed; they weren't alike enough to compare; too little was watched.
 */
export type Why = 'found' | 'nothing' | 'dance' | 'hers' | 'unlike' | 'short'
export interface Found {
  moments: Moment[]
  why: Why
  /** The stretch of the demo it is about (seconds). */
  from: number
  to: number
  /** Her picture is the other way round from the dance's; null when that isn't settled. */
  turned: boolean | null
  /** How the two compare at the right place in the song, against wrong places (well under 1: the same dance). */
  same?: number
}

/** Surer than this, or the point isn't used. */
const SURE = 0.6

/** The pieces of one body at one instant, each as an arrow against its own longest length; null: not known. */
type Shape = ([number, number] | null)[]

const middle = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? s[s.length >> 1] : 0
}
const share = (xs: number[], p: number): number => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : 0
}

/** Looks this close together (seconds) can be checked against each other. */
const NEAR_S = 0.35
/** A look this close (seconds) says where the body is at a moment. */
const CLOSE_S = 0.13
/** Moments compared, a second. */
const EACH_S = 10
/** The two looks may differ by this much of a limb's length and still agree. */
const AGREE = 0.4
/** An arrow shorter than this points at the camera, or its far end wasn't found: which way it goes isn't known. */
const SHORT = 0.35

/** A track as arrows: jumps, impossible bodies and what the two looks don't agree on are dropped, so what is left can be believed. */
export function shapes(t: Track): (Shape | null)[] {
  const times = t.looks.map((l) => l.t)
  const one = arrowsOf(t.looks.map((l) => l.at), times, t.w / t.h)
  const two = arrowsOf(t.looks.map((l) => l.again), times, t.w / t.h)
  return one.map((s, i) => {
    const o = two[i]
    return s && o && s.map((a, j) => {
      const b = o[j]
      return a && b && Math.hypot(a[0] - b[0], a[1] - b[1]) < AGREE ? ([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as [number, number]) : null
    })
  })
}

function arrowsOf(at: readonly (Points | null)[], times: readonly number[], k: number): (Shape | null)[] {
  const xy = at.map((p) => p && p.map((q) => [q[0] * k, q[1], q[2]] as const))
  const mid = (p: readonly (readonly [number, number, number])[], a: number, b: number) => [(p[a][0] + p[b][0]) / 2, (p[a][1] + p[b][1]) / 2]
  const torso = xy.map((p) => {
    if (!p || [P.ls, P.rs, P.lh, P.rh].some((i) => p[i][2] < SURE)) return null
    const [a, b] = [mid(p, P.ls, P.rs), mid(p, P.lh, P.rh)]
    return { size: Math.hypot(a[0] - b[0], a[1] - b[1]), x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 }
  })
  const size = middle(torso.filter((x) => x != null).map((x) => x.size))
  if (!size) return at.map(() => null)
  const near = (i: number, j: number) => j >= 0 && j < times.length && Math.abs(times[i] - times[j]) <= NEAR_S
  const body = torso.map((x, i) => {
    if (!x || x.size < size * 0.55 || x.size > size * 1.6) return false
    const was = near(i, i - 1) ? torso[i - 1] : null
    // Someone else, or a wild guess: a body doesn't move its own length in a tenth of a second.
    return !was || Math.hypot(x.x - was.x, x.y - was.y) < size * Math.max(0.8, 8 * (times[i] - times[i - 1]))
  })
  // Each point against the middle of itself and its neighbours: a single wild one is dropped.
  const clean = xy.map((p, i) => {
    if (!p || !body[i]) return null
    return p.map((q, j) => {
      if (q[2] < SURE) return null
      const around = [near(i, i - 1) ? xy[i - 1]?.[j] : null, q, near(i, i + 1) ? xy[i + 1]?.[j] : null].filter((x) => x != null)
      const m = [middle(around.map((x) => x[0])), middle(around.map((x) => x[1]))]
      return around.length < 3 || Math.hypot(q[0] - m[0], q[1] - m[1]) < size * 0.45 ? m : null
    })
  })
  const arrows = clean.map((p) => p && PIECES.map(([a, b]) => (p[a] && p[b] ? ([(p[b]![0] - p[a]![0]) / size, (p[b]![1] - p[a]![1]) / size] as [number, number]) : null)))
  const long = PIECES.map((_, i) => share(arrows.map((s) => s?.[i]).filter((x) => x != null).map((x) => Math.hypot(...x)), 0.9))
  // The two sides of a body are the same length, so the longer says what both are.
  const full = PIECES.map(([, , other], i) => Math.max(long[i], long[other]))
  return arrows.map(
    (s) =>
      s &&
      s.map((a, i) => {
        const l = a ? Math.hypot(...a) / full[i] : 0
        return a && full[i] > 0.1 && l > SHORT && l < 1.5 ? [a[0] / full[i], a[1] / full[i]] : null
      }),
  )
}

/** The body at a moment: the nearest look, when there is one close enough. */
function finder(track: Track): (t: number) => Shape | null {
  const s = shapes(track)
  const looks = track.looks
  return (t) => {
    let lo = 0
    let hi = looks.length
    while (lo < hi) {
      const m = (lo + hi) >> 1
      if (looks[m].t < t) lo = m + 1
      else hi = m
    }
    const i = lo > 0 && (lo === looks.length || t - looks[lo - 1].t < looks[lo].t - t) ? lo - 1 : lo
    return looks[i] && Math.abs(looks[i].t - t) <= CLOSE_S ? s[i] : null
  }
}

/** The other arm and leg: what is her left in the picture is taken for her right. */
const swapped = (s: Shape | null): Shape | null =>
  s && PIECES.map(([, , other], i) => (other === i && s[i] ? [-s[i][0], -s[i][1]] : s[other]))
/** The picture the other way round, with left still left. */
const negated = (s: Shape | null): Shape | null => s && s.map((a) => a && [-a[0], a[1]])

/** How differently some pieces point (0: the same way, 2: opposite); null when too few are known in both. */
function apart(a: Shape | null, b: Shape | null, pieces: readonly number[], least: number): number | null {
  if (!a || !b) return null
  let sum = 0
  let n = 0
  for (const i of pieces) {
    const x = a[i]
    const y = b[i]
    if (!x || !y) continue
    sum += Math.hypot(x[0] - y[0], x[1] - y[1])
    n++
  }
  return n >= least ? sum / n : null
}
const mean = (xs: (number | null)[], least: number): number | null => {
  const s = xs.filter((x) => x != null)
  return s.length >= least ? s.reduce((a, b) => a + b, 0) / s.length : null
}

/** At the right place the two are at most this much as different as at wrong places, or it isn't the same dance. */
const SAME = 0.62
/** Shifts looked at, in seconds. */
const MOST_LATE = 1
/** The two may be lined up this far out, by a match by hand. */
const LINED = 0.6
/** Everyone is this uneven. */
const EVEN = 0.2

/** How far back and ahead it is looked how long she has been standing, and how long something goes on (tenths of a second). */
const STANDS = 30
const LONG = 60
/** A limb out of sight in the middle of it for this long (tenths of a second) doesn't end it: about half a second, and the windows it is in. */
const UNSEEN = 17
/** This different from how someone stood at first is another pose, not only breathing or a shift of weight. */
const ELSE = 0.4

/** What counts as standing out. Set from made-up dances through the real tracker: see "Version 1.15" in PROGRESS.md. */
export interface Tuning {
  /** A hand or foot this far from where the other's is (in lengths of the limb) for most of a second and more. */
  shape: number
  /** And this many times what is usual between the two. */
  usual: number
  /** How much being further out or in counts, against being higher or lower. */
  side: number
  /** Higher (or lower) by at least this much of the limb, and this much of it the same way all along. */
  up: number
  oneWay: number
  /** Before it and after it, this share of the time all that is seen of her goes along, and what alike is. */
  around: number
  alike: number
  /** Moving less than this much of what is usual is standing still. */
  still: number
  /** Early or late: at least this long (seconds), and this much more alike that much later. */
  lateBy: number
  lateGain: number
}
export const TUNING: Tuning = { shape: 0.75, usual: 2.2, side: 0.5, up: 0.6, oneWay: 0.8, around: 0.6, alike: 0.3, still: 0.4, lateBy: 0.22, lateGain: 0.5 }

/** Less than this in one go is too little to say anything about (seconds). */
export const LEAST_S = 6
/** No look for longer than this is a gap (seconds). */
const GAP_S = 1
/** A body has to be known in this much of it. */
const KNOWN = 0.6
/** More different than this, whatever the rest: the two aren't doing the same. */
const UNLIKE = 0.75
/** Which way round she dances it, or is seen, is only settled when the others are this much worse. */
const SETTLED = 0.8
/** Lined up by sound, the two are at most this far out (seconds); more, and "when" may only be the line-up. */
const IN_TIME = 0.15

/** The longest stretch of a part that was watched in one go in both videos (the demo's seconds). */
export function stretch(demo: Track, hers: Track, pair: Pair, part: { from: number; to: number }): { from: number; to: number } | null {
  const step = 1 / EACH_S
  const n = Math.floor((part.to - part.from) / step + 1e-6)
  const watched = (times: number[]) => {
    const out = new Array<boolean>(Math.max(0, n)).fill(false)
    for (const t of times) for (let i = Math.max(0, Math.ceil((t - GAP_S / 2 - part.from) / step)); i < n && part.from + i * step <= t + GAP_S / 2; i++) out[i] = true
    return out
  }
  const [a, b] = [watched(demo.looks.map((l) => l.t)), watched(hers.looks.map((l) => (l.t - pair.shift) / pair.rate))]
  let best: { from: number; to: number } | null = null
  for (let i = 0; i < n; i++) {
    if (!a[i] || !b[i]) continue
    let j = i
    while (j < n && a[j] && b[j]) j++
    if (!best || (j - i) * step > best.to - best.from + 1e-6) best = { from: part.from + i * step, to: part.from + j * step }
    i = j
  }
  return best
}

export interface How {
  /** Where both are in the song is known by sound, or by the app having started the music: then "when" means something. */
  timed?: boolean
  tune?: Tuning
}

/** What stands out between the dance and hers. `pair`: where hers is for a moment of the dance. */
export function findMoments(demo: Track, hers: Track, pair: Pair, whole: { from: number; to: number }, { timed = false, tune = TUNING }: How = {}): Found {
  const part = stretch(demo, hers, pair, whole) ?? { from: whole.from, to: whole.from }
  const none = { moments: [], ...part, turned: null }
  if (part.to - part.from < LEAST_S) return { ...none, why: 'short' }
  const step = 1 / EACH_S
  const D = finder(demo)
  const H = finder(hers)
  const n = Math.floor((part.to - part.from) / step + 1e-6)
  const a = Array.from({ length: n }, (_, i) => D(part.from + i * step))
  const L = Math.round(MOST_LATE / step)
  const b = Array.from({ length: n + 2 * L }, (_, i) => H((part.from + (i - L) * step) * pair.rate + pair.shift))
  const [mine, both] = [b.slice(L, L + n).filter(Boolean).length / n, a.filter((s, i) => s && b[i + L]).length / n]
  if (both < KNOWN) return { ...none, why: a.filter(Boolean).length / n < mine ? 'dance' : 'hers' }

  /** How far apart over the whole stretch, at one shift. */
  const overall = (h: (Shape | null)[], late: number) => mean(a.map((s, i) => apart(s, h[i + L + late], EVERY, 5)), n * 0.4) ?? 9
  const shifts = Array.from({ length: 2 * L + 1 }, (_, i) => i - L)
  const small = shifts.filter((s) => Math.abs(s * step) <= LINED + 0.01)
  /**
   * She may dance it as it is or as in a mirror, and the dance may be filmed from behind: four ways to lay
   * one body on the other. Left and right in the picture and left and right of the body turn separately.
   */
  const ways = [
    { h: b, turned: false },
    { h: b.map(swapped).map(negated), turned: true },
    { h: b.map(negated), turned: true },
    { h: b.map(swapped), turned: false },
  ]
    .map(({ h, turned }) => {
      const usual = small.reduce((o, s) => (overall(h, s) < overall(h, o) - 1e-9 ? s : o), 0)
      return { h, turned, usual, cost: overall(h, usual) }
    })
    .sort((x, y) => x.cost - y.cost)
  const { h, usual, cost } = ways[0]
  // The same dance is much more alike at its own place than a second or more away; anything else isn't it,
  // or isn't in time, or can't be followed.
  const away = [-3, -2.5, -2, -1.5, 1.5, 2, 2.5, 3]
    .map((s) => usual + Math.round(s / step))
    .map((late) => mean(a.map((x, i) => apart(x, h[i + L + late] ?? null, EVERY, 5)), n * 0.3))
    .filter((x) => x != null)
  const same = away.length >= 4 ? cost / middle(away) : 9
  if (cost > UNLIKE || same > SAME) return { ...none, why: 'unlike', same }

  const kept = ways.filter((w) => w.cost <= cost / SETTLED)
  const [first, ...rest] = kept.map((w) => standsOut(a, w.h, w.usual, L, tune).filter((m) => m.part !== 'timing' || (timed && Math.abs(w.usual * step) <= IN_TIME + 0.01)))
  // Different only one way round, with that not settled, is no difference.
  const all = first
    .filter((m) => rest.every((others) => others.some((o) => o.part === m.part && o.from < m.to && o.to > m.from)))
  const best: Place[] = []
  for (const x of all.sort((p, q) => q.weight - p.weight)) {
    if (best.length === 3) break
    // One thing that went on for long is one moment.
    const again = (y: Place) => x.part === y.part && !!y.all && x.from >= y.all[0] - step / 2 && x.to <= y.all[1] + step / 2
    if (best.every((y) => (x.from >= y.to + 0.5 || x.to <= y.from - 0.5) && !again(y))) best.push(x)
  }
  const moments = best.sort((p, q) => p.from - q.from).map(({ part: name, from, to, weight }): Moment => ({ part: name, from: part.from + from, to: part.from + to, weight }))
  return { moments, ...part, why: moments.length ? 'found' : 'nothing', turned: kept.every((w) => w.turned === kept[0].turned) ? kept[0].turned : null, same }
}

/** `all`: from where to where that limb was elsewhere, when it went on for longer. */
type Place = Moment & { all?: [number, number] }

/** Every place where the two differ, laid on each other one way (from and to in seconds from the start of `a`; `h` starts `L` earlier). */
function standsOut(a: (Shape | null)[], h: (Shape | null)[], usual: number, L: number, tune: Tuning): Place[] {
  const step = 1 / EACH_S
  const n = a.length
  const W = Math.round(1.2 / step)
  const shifts = Array.from({ length: 2 * L + 1 }, (_, i) => i - L)
  const cost = (i: number, late: number, pieces: readonly number[], least: number, len = W, of = h) =>
    mean(Array.from({ length: len }, (_, j) => apart(a[i + j] ?? null, of[i + j + L + late] ?? null, pieces, least)), len * 0.6)
  const slack = Math.round(EVEN / step)
  const near = shifts.filter((s) => Math.abs(s - usual) <= slack)
  const starts = Array.from({ length: Math.max(0, n - W) }, (_, i) => i)
  const found: Place[] = []
  const time = (i: number) => i * step

  // Early or late: the same moves, a little after (or before) the dance, for a couple of seconds.
  const V = Math.round(2 / step)
  const lates = Array.from({ length: Math.max(0, n - V) }, (_, i) => {
    const now = cost(i, usual, EVERY, 5, V)
    if (now == null || now < 0.22) return null
    let o = { s: usual, c: now }
    for (const s of shifts) {
      const c = cost(i, s, EVERY, 5, V)
      if (c != null && c < o.c) o = { s, c }
    }
    const by = (o.s - usual) * step
    return Math.abs(by) >= tune.lateBy && Math.abs(o.s) < L && o.c < now * tune.lateGain ? { by, gain: (now * tune.lateGain) / Math.max(o.c, 0.05) } : null
  })
  for (let i = 0; i < lates.length; i++) {
    const x = lates[i]
    if (!x) continue
    let j = i
    while (lates[j + 1] && Math.abs(lates[j + 1]!.by - x.by) <= 0.15) j++
    // Seen in one place only, it is as likely to be luck.
    if (j - i >= 0.4 / step) {
      const top = lates.slice(i, j + 1).reduce((o, y, k) => (y!.gain > lates[i + o]!.gain ? k : o), 0) + i
      found.push({ part: 'timing', from: time(top), to: time(top + V), weight: lates[top]!.gain })
    }
    i = j
  }

  // Somewhere else: a hand or a foot at another height for a second and more, even allowing for a little
  // early or late. How high it is looks the same from any side; how far out it is doesn't.
  /** How much a body moves around each window: for this share of it at most. */
  const moves = (of: (Shape | null)[], first: number, most = 0.5): number[] =>
    starts.map((i) => share(Array.from({ length: W + 10 }, (_, j) => apart(of[first + i + j - 5] ?? null, of[first + i + j - 2] ?? null, EVERY, 5)).filter((x) => x != null), most))
  const [danceMoves, sheMoves] = [moves(a, 0), moves(h, L + usual)]
  // One measure for both: someone who stands for half her video would else seem to move when she only breathes.
  const stands = tune.still * Math.max(middle(danceMoves), middle(sheMoves))
  /** She stands there, for as long as it lasts, while the dance goes on. (Both still is a pose they hold.) */
  const waits = (i: number): boolean => {
    let [from, to] = [i, i]
    while (sheMoves[from] < stands && i - from < STANDS) from--
    while (sheMoves[to] < stands && to - i < STANDS) to++
    return danceMoves.slice(from + 1, to).filter((x) => x >= stands).length >= 0.5 / step
  }
  /** How long one of the two only stands there at the start, while the other dances: not joined in yet (or, `back` from the end, done). */
  const alone = (back: boolean): number => {
    const both = ([[a, 0], [h, L + usual]] as const).map(([of, first]) => {
      const at = (i: number) => first + (back ? starts.length - 1 - i : i)
      // In a slow dance a pose is held for most of a second: what counts is whether anything moves.
      const moving = moves(of, first, 0.8)
      const other = starts.map((i) => mean(Array.from({ length: W }, (_, j) => apart(of[at(i) + j] ?? null, of[at(0) + j] ?? null, EVERY, 5)), W * 0.3) ?? 0)
      return { moving: back ? moving.reverse() : moving, other }
    })
    const still = tune.still * Math.max(...both.map((x) => share(x.moving, 0.8)))
    return Math.max(...both.map((one, k) => {
      // Someone who moves, or stands otherwise than at first: a calm verse before a lively chorus is dancing too.
      const n = one.moving.findIndex((x, i) => x >= still || one.other[i] >= ELSE)
      const until = n < 0 ? starts.length : n
      return both[1 - k].moving.slice(0, until).filter((x) => x >= still).length >= 0.5 / step ? until + W / 2 : 0
    }))
  }
  const [joined, done] = [alone(false), starts.length - alone(true)]

  type Ends = ([number, number] | null)[]
  type Apart = { d: number; up: number } | null
  /** For a second and a bit from `i`: how far a limb of the dance is from one of hers, and how much higher or lower hers is. */
  const compare = (A: Ends, B: Ends, i: number): Apart => {
    /** Each picture may slip a tenth of a second by itself: a fast arm is somewhere else by then. */
    const slip = (j: number, s: number): Apart => {
      const x = A[j]
      if (!x) return null
      let o: Apart = null
      for (const e of [-1, 0, 1]) {
        const y = B[j + L + s + e]
        if (!y) continue
        const [side, up] = [(y[0] - x[0]) * tune.side, y[1] - x[1]]
        const d = Math.hypot(side, up)
        if (!o || d < o.d) o = { d, up }
      }
      return o
    }
    let o: Apart = null
    for (const s of near) {
      const w = Array.from({ length: W }, (_, j) => slip(i + j, s)).filter((x) => x != null)
      if (w.length < W * 0.7) continue
      const d = share(w.map((x) => x.d), 0.3)
      // One way all along: up for a while and down for a while is a slip in time, or the tracker's.
      const [sum, sizes] = [w.reduce((n, x) => n + x.up, 0), w.reduce((n, x) => n + Math.abs(x.up), 0)]
      const up = sizes && Math.abs(sum) / sizes >= tune.oneWay ? Math.abs(sum) / w.length : 0
      if (!o || d < o.d) o = { d, up }
    }
    return o
  }
  /** Where a hand is from its shoulder, or a foot from its hip. */
  const ends = (of: (Shape | null)[], upper: number, lower: number): Ends =>
    of.map((x) => {
      const [u, l] = [x?.[upper], x?.[lower]]
      return u && l ? [(u[0] + l[0]) / 2, (u[1] + l[1]) / 2] : null
    })
  const limbs = LIMBS.map(([name, [upper, lower]]) => {
    const [A, B] = [ends(a, upper, lower), ends(h, upper, lower)]
    const costs = starts.map((i) => compare(A, B, i))
    const known = costs.filter((x) => x != null).map((x) => x.d)
    const usually = middle(known)
    return { name, A, B, costs, seen: known.length >= starts.length * 0.5, bar: Math.max(tune.shape, usually * tune.usual), /** This close to each other is alike. */ close: Math.max(tune.alike, usually * 1.5) }
  })
  /** Whatever is seen of her there goes along with the dance. */
  const dancing = (i: number) => limbs.every((l) => !l.costs[i] || l.costs[i]!.d <= l.close)
  const turnedRound = (e: Ends): Ends => e.map((x) => x && [-x[0], x[1]])
  /** Which side of her is taken for the left there, against the dance's: the same one, the other one (below 0), or it can't be seen (0). */
  const across = (i: number): number => {
    const same = Array.from({ length: W }, (_, j) => ACROSS.map((p) => (a[i + j]?.[p]?.[0] ?? 0) * (h[i + j + L + usual]?.[p]?.[0] ?? 0))).flat().filter((x) => x)
    return same.length < W * 0.6 ? 0 : Math.sign(same.filter((x) => x > 0).length - same.length / 2)
  }
  const [leftForRight, backForFront] = [h.map(swapped), h.map(swapped).map(negated)]
  for (const [k, { name, A, B, costs, seen, bar, close }] of limbs.entries()) {
    if (!seen) continue
    /** The same limb on the other side. */
    const other = limbs[k ^ 1]
    for (const i of starts) {
      const c = costs[i]
      if (!c || c.d < bar || c.up < tune.up) continue
      const around = costs.slice(Math.max(0, i - W), i + W + 1).filter((x) => x != null)
      if (c.d < Math.max(...around.map((x) => x.d))) continue
      if (i < joined || i >= done || waits(i)) continue
      // The tracker may take left for right in one of the videos for a while, in a turn. The shoulders and
      // hips say so; seen from the side they don't, and then each limb is where the other's other one is.
      const crossed = (turn: (e: Ends) => Ends) => {
        const [one, two] = [compare(A, turn(other.B), i), compare(other.A, turn(B), i)]
        return (one || two) && [one, two].every((x) => !x || x.d <= close)
      }
      const rest = (of: (Shape | null)[]) => Math.min(...near.map((s) => cost(i, s, k < 2 ? LEGS : ARMS, 2, W, of) ?? 9))
      const facing = across(i)
      if (facing < 0 || (!facing && crossed((e) => e) && !(rest(h) < rest(leftForRight) * SETTLED))) continue
      // A back taken for a front points each limb the other way as well, and the shoulders as they were. But
      // she may just as well have used her other arm, and that is one to watch again. Her legs tell.
      if (crossed(turnedRound) && rest(backForFront) < rest(h) * SETTLED) continue
      // Just before and just after she dances along: otherwise she is only joining in, or has stopped. When it
      // goes on for longer than this, a whole phrase, that is before it began and after it ended.
      const off = (j: number) => !!costs[j] && costs[j]!.d >= bar * 0.8
      /** A hand may be out of sight for a moment in the middle of it. */
      const end = (way: 1 | -1): number => {
        let j = i
        for (let k = 1; k <= UNSEEN; k++) {
          if (Math.abs(j + way * k - i) > LONG) break
          if (!costs[j + way * k]) continue
          if (!off(j + way * k)) break
          j += way * k
          k = 0
        }
        return j
      }
      const [from, to] = [end(-1), end(1)]
      const goesAlong = (first: number, last: number) =>
        [first - W, last + W].every((at, way) => {
          const by = Array.from({ length: V }, (_, j) => (way ? at + j : at - j)).filter((j) => costs[j])
          return by.length >= 0.5 / step && by.filter(dancing).length >= by.length * tune.around
        })
      if (!goesAlong(i, i) && !goesAlong(from, to)) continue
      found.push({ part: name, from: time(i), to: time(i + W), weight: c.d / bar, all: [time(from), time(to + W)] })
    }
  }
  return found
}

/** What is kept with her video, so the moments are there when she comes back: no pictures, and no body. */
export interface KeptMoments {
  /** When it was found out (ms). */
  when: number
  /** How the two were lined up then. Moved since, and it no longer counts. */
  shift: number
  rate: number
  /** The stretch of the demo it is about. */
  from: number
  to: number
  turned: boolean | null
  /** Or this iPad couldn't keep up, or the tracker wouldn't run. */
  why: Why | 'busy' | 'failed'
  /** `known`: she keeps doing it this way, so it is a choice, hers or her teacher's, and isn't shown. */
  list: (Pick<Moment, 'part' | 'from' | 'to'> & { known?: true })[]
}

/** This many of her other videos with the same limb kept at the same moment make it her way of dancing it. */
const HER_WAY = 2
export function herWay(m: Pick<Moment, 'part' | 'from' | 'to'>, others: readonly KeptMoments[]): boolean {
  return others.filter((k) => k.list.some((x) => x.part === m.part && x.from < m.to && x.to > m.from)).length >= HER_WAY
}

/** Lined up differently since by more than this (seconds), and what was found no longer counts. */
const MOVED = 0.25
export const stillGood = (k: Pick<KeptMoments, 'shift' | 'rate'> | null | undefined, p: Pair): boolean => !!k && Math.abs(k.shift - p.shift) <= MOVED && Math.abs(k.rate - p.rate) < 0.01
