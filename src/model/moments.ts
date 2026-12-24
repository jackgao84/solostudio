/**
 * Moments to look at again (version 1.15): where her dancing and the dance she copies differ, from the
 * two bodies the tracker followed (see media/track-body.ts). The tracker is sometimes wrong and sure of
 * itself, bodies and cameras differ, and everyone is a little uneven, so this looks for what stands out
 * from how the two usually compare, and says nothing when it can't tell. It never says how well she did.
 * Pure, so the checks can read it.
 */
import type { Pair } from './in-time'

/** The points that matter, as the tracker numbers them. */
const P = { ls: 11, rs: 12, le: 13, re: 14, lw: 15, rw: 16, lh: 23, rh: 24, lk: 25, rk: 26, la: 27, ra: 28 } as const
/** Each limb in two pieces: [from, to, the same piece on the other side]. */
const PIECES = [
  [P.ls, P.le, 1], [P.rs, P.re, 0], [P.le, P.lw, 3], [P.re, P.rw, 2],
  [P.lh, P.lk, 5], [P.rh, P.rk, 4], [P.lk, P.la, 7], [P.rk, P.ra, 6],
] as const
const EVERY = [0, 1, 2, 3, 4, 5, 6, 7]
/** One limb at a time: a leg that does something else would be lost in the middle of the two. */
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
  /** The clearest instant in it. */
  at: number
  /** Timing: how many seconds after the dance (minus: before it). */
  late?: number
  /** How far it stands out (1 is just enough). */
  weight: number
}
export interface Found {
  moments: Moment[]
  /** A stretch where the two move together, to start with. */
  together: { from: number; to: number } | null
  /** How much of the shared part both bodies could be followed in (0 to 1). */
  seen: number
  /** She dances it as in a mirror. */
  mirrored: boolean
  /** How the two compare at the right place in the song, against wrong places (under 1: the same dance). */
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

const mirror = (s: Shape | null): Shape | null =>
  s && PIECES.map(([, , other]) => {
    const a = s[other]
    return a ? [-a[0], a[1]] : null
  })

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
  /** Before and after it, this share of the pictures has that limb alike in both, and what alike is. */
  around: number
  alike: number
  /** Early or late: at least this long (seconds), and this much more alike that much later. */
  lateBy: number
  lateGain: number
}
export const TUNING: Tuning = { shape: 0.55, usual: 2.2, side: 0.5, up: 0.45, oneWay: 0.8, around: 0.5, alike: 0.3, lateBy: 0.22, lateGain: 0.5 }

/** What stands out between the dance and hers. `pair`: where hers is for a moment of the dance. */
export function findMoments(demo: Track, hers: Track, pair: Pair, part: { from: number; to: number }, tune: Tuning = TUNING): Found {
  const none: Found = { moments: [], together: null, seen: 0, mirrored: false }
  const step = 1 / EACH_S
  const D = finder(demo)
  const H = finder(hers)
  const n = Math.floor((part.to - part.from) / step)
  if (n < 2 / step) return none
  const a = Array.from({ length: n }, (_, i) => D(part.from + i * step))
  const L = Math.round(MOST_LATE / step)
  const b = Array.from({ length: n + 2 * L }, (_, i) => H((part.from + (i - L) * step) * pair.rate + pair.shift))
  const m = b.map(mirror)
  const seen = a.filter((s, i) => s && b[i + L]).length / n
  if (seen < 0.6) return { ...none, seen }
  const all = EVERY
  /** How far apart over the whole part, at one shift. */
  const whole = (h: (Shape | null)[], late: number) => mean(a.map((s, i) => apart(s, h[i + L + late], all, 5)), n * 0.4) ?? 9
  const shifts = Array.from({ length: 2 * L + 1 }, (_, i) => i - L)
  const small = shifts.filter((s) => Math.abs(s * step) <= LINED + 0.01)
  const best = (h: (Shape | null)[]) => small.reduce((o, s) => (whole(h, s) < whole(h, o) - 1e-9 ? s : o), 0)
  const [sa, sm] = [best(b), best(m)]
  const mirrored = whole(m, sm) < whole(b, sa)
  const h = mirrored ? m : b
  const usual = mirrored ? sm : sa
  // Two dances that hardly meet anywhere: not the same moves, or not followed well enough to say.
  const here = whole(h, usual)
  // The same dance is much more alike at its own place than a second or more away; anything else isn't it,
  // or isn't in time, or can't be followed.
  const away = [-3, -2.5, -2, -1.5, 1.5, 2, 2.5, 3]
    .map((s) => usual + Math.round(s / step))
    .map((late) => mean(a.map((x, i) => apart(x, h[i + L + late] ?? null, all, 5)), n * 0.3))
    .filter((x) => x != null)
  const same = away.length >= 4 ? here / middle(away) : 9
  if (here > 0.75 || same > SAME) return { ...none, seen, mirrored, same }

  const W = Math.round(1.2 / step)
  const gaps = (i: number, late: number, pieces: readonly number[], least: number, len: number) => Array.from({ length: len }, (_, j) => apart(a[i + j] ?? null, h[i + j + L + late] ?? null, pieces, least))
  const cost = (i: number, late: number, pieces: readonly number[], least: number, len = W) => mean(gaps(i, late, pieces, least, len), len * 0.6)
  const slack = Math.round(EVEN / step)
  const near = shifts.filter((s) => Math.abs(s - usual) <= slack)
  const starts = Array.from({ length: Math.max(0, n - W) }, (_, i) => i)
  const found: Moment[] = []
  const time = (i: number) => part.from + i * step

  // Early or late: the same moves, a little after (or before) the dance, for a couple of seconds.
  const V = Math.round(2 / step)
  const lates = Array.from({ length: Math.max(0, n - V) }, (_, i) => {
    const now = cost(i, usual, all, 5, V)
    if (now == null || now < 0.22) return null
    let o = { s: usual, c: now }
    for (const s of shifts) {
      const c = cost(i, s, all, 5, V)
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
      found.push({ part: 'timing', from: time(top), to: time(top + V), at: time(top + (V >> 1)), late: lates[top]!.by * pair.rate, weight: lates[top]!.gain })
    }
    i = j
  }

  // Somewhere else: a hand or a foot at another height for a second and more, even allowing for a little
  // early or late. How high it is looks the same from any side; how far out it is doesn't.
  for (const [name, [upper, lower]] of LIMBS) {
    const end = (x: Shape | null): [number, number] | null => {
      const [u, l] = [x?.[upper], x?.[lower]]
      return u && l ? [(u[0] + l[0]) / 2, (u[1] + l[1]) / 2] : null
    }
    const A = a.map(end)
    const B = h.map(end)
    /** Each picture may slip a tenth of a second by itself: a fast arm is somewhere else by then. */
    const slip = (i: number, s: number): { d: number; up: number } | null => {
      const x = A[i]
      if (!x) return null
      let o: { d: number; up: number } | null = null
      for (const e of [-1, 0, 1]) {
        const y = B[i + L + s + e]
        if (!y) continue
        const [side, up] = [(y[0] - x[0]) * tune.side, y[1] - x[1]]
        const d = Math.hypot(side, up)
        if (!o || d < o.d) o = { d, up }
      }
      return o
    }
    const all = near.map((s) => A.map((_, i) => slip(i, s)))
    const costs = starts.map((i) => {
      let o: { d: number; up: number } | null = null
      for (const g of all) {
        const w = g.slice(i, i + W).filter((x) => x != null)
        if (w.length < W * 0.7) continue
        const d = share(w.map((x) => x.d), 0.3)
        // One way all along: up for a while and down for a while is a slip in time, or the tracker's.
        const [sum, sizes] = [w.reduce((n, x) => n + x.up, 0), w.reduce((n, x) => n + Math.abs(x.up), 0)]
        const up = sizes && Math.abs(sum) / sizes >= tune.oneWay ? Math.abs(sum) / w.length : 0
        if (!o || d < o.d) o = { d, up }
      }
      return o
    })
    const known = costs.filter((x) => x != null).map((x) => x.d)
    if (known.length < starts.length * 0.5) continue
    const usually = middle(known)
    const bar = Math.max(tune.shape, usually * tune.usual)
    /** Close to each other here: what is seen of this limb can be believed around then. */
    const alike = (i: number) => costs[i] != null && costs[i]!.d <= Math.max(tune.alike, usually * 1.5)
    for (const i of starts) {
      const c = costs[i]
      if (!c || c.d < bar || c.up < tune.up) continue
      const around = costs.slice(Math.max(0, i - W), i + W + 1).filter((x) => x != null)
      if (c.d < Math.max(...around.map((x) => x.d))) continue
      const by = Array.from({ length: 2 * V }, (_, j) => (j < V ? i - W - j : i + W + j - V)).filter((j) => j >= 0 && j < costs.length && costs[j])
      if (by.filter(alike).length < Math.max(4, by.length * tune.around)) continue
      found.push({ part: name, from: time(i), to: time(i + W), at: time(i + (W >> 1)), weight: c.d / bar })
    }
  }
  const moments: Moment[] = []
  for (const x of found.sort((p, q) => q.weight - p.weight)) {
    if (moments.length === 3) break
    if (moments.every((y) => x.from >= y.to + 0.5 || x.to <= y.from - 0.5)) moments.push(x)
  }
  moments.sort((p, q) => p.from - q.from)
  // Together: the best couple of seconds, with something going on in them.
  let together: Found['together'] = null
  let low = 0.3
  for (let i = 0; i + V <= n; i++) {
    const c = cost(i, usual, all, 5, V)
    const moves = mean(Array.from({ length: V - 3 }, (_, j) => apart(a[i + j], a[i + j + 3], all, 5)), V * 0.6) ?? 0
    if (c != null && c < low && moves > 0.12 && moments.every((y) => time(i) >= y.to || time(i + V) <= y.from)) {
      low = c
      together = { from: time(i), to: time(i + V) }
    }
  }
  return { moments, together, seen, mirrored, same }
}
