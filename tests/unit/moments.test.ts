/**
 * Moments to watch again (version 1.15): what the app may say about two videos of the same dance. The
 * dancer is made up, so what was really different is known. Saying nothing is always allowed; saying
 * something that isn't so is not.
 */
import { describe, expect, it } from 'vitest'
import { findMoments, herWay, stillGood, stretch, type KeptMoments, type Found, type Look, type Points, type Track } from '../../src/model/moments'
import { looksOf, routine, type How, type Pose, type Seen } from '../fixtures/made-up-dancer'
import { seeded } from '../fixtures/made-up-music'

const SECONDS = 16
const COUNTS = 34
const SAME = { shift: 0, rate: 1 }
const WHOLE = { from: 0, to: SECONDS }
const MANY = Array.from({ length: 40 }, (_, i) => i + 1)

const teacher = (seed: number, how: Partial<Seen> = {}) => looksOf(routine(seed, COUNTS), {}, { seconds: SECONDS, seed, ...how })

/** A child's body, another camera, and as uneven as anyone. */
function hers(seed: number, change: How['change'] = () => null, how: Partial<Seen> = {}, late: How['late'] = () => 0, dance = routine(seed, COUNTS)): Track {
  const r = seeded(seed + 4000)
  for (let i = 0; i < 5; i++) r()
  const by = (most: number) => (r() * 2 - 1) * most
  const uneven = dance.map(() => ({ t: by(0.07), la: by(10), ra: by(10), le: by(12), re: by(12), ll: by(4), rl: by(4) }))
  const own: How = {
    size: 0.9 + r() * 0.1,
    late: (i) => (uneven[Math.max(0, i)]?.t ?? 0) + late(i),
    change: (i) => {
      const c = change(i)
      const { t: _, ...u } = uneven[i]
      return { ...Object.fromEntries(Object.entries(u).map(([k, v]) => [k, dance[i][k as keyof Pose] + v])), ...c }
    },
  }
  return looksOf(dance, own, { seconds: SECONDS, seed: seed + 9000, body: { h: 1.28, arm: 0.95, leg: 0.93, wide: 0.95 }, camera: { x: 0.45, y: 0.95, s: 0.5, yaw: 15, roll: 2 }, ...how })
}

/** For some counts she keeps an arm down where the dance has it up (or up where it is down), or kicks where it doesn't. */
const other = (seed: number, part: 'arms' | 'legs', from: number, to: number): How['change'] => {
  const d = routine(seed, COUNTS).slice(from, to)
  const up = d.reduce((n, p) => n + p.la, 0) / d.length > 90
  return (i) => (i < from || i >= to ? null : part === 'arms' ? { la: up ? 10 : 172, le: 0 } : { ll: 95, lk: 0, rl: 4, rk: 0 })
}
/** Points nobody can see for a while. */
const without = (t: Track, points: number[], from: number, to: number): Track => {
  const hide = (p: Points | null) => p && p.map((q, j) => (points.includes(j) ? [q[0], q[1], 0.2] : q))
  return { ...t, looks: t.looks.map((l) => (l.t >= from && l.t < to ? { t: l.t, at: hide(l.at), again: hide(l.again) } : l)) }
}
/** The same dancer filmed from behind: left and right change places in the picture, and stay left and right. */
const behind = (t: Track): Track => {
  const turn = (p: Points | null) => p && p.map(([x, y, v]) => [1 - x, y, v])
  return { ...t, looks: t.looks.map((l) => ({ t: l.t, at: turn(l.at), again: turn(l.again) })) }
}
/** Looked at only at some moments. */
const only = (t: Track, keep: (l: Look, i: number) => boolean): Track => ({ ...t, looks: t.looks.filter(keep) })

const near = (f: Found, from: number, to: number) => f.moments.filter((m) => m.to > from + 0.3 && m.from < to - 0.3)

describe('what the app may point out', () => {
  it('the same dance, by another body in front of another camera: nothing to watch again', () => {
    const found = MANY.map((s) => findMoments(teacher(s), hers(s), SAME, WHOLE))
    expect(found.filter((f) => f.moments.length).length, 'something was said of the same dance').toBe(0)
    expect(found.every((f) => f.why === 'nothing' && f.turned === false)).toBe(true)
  })

  it.each(['arms', 'legs'] as const)('%s that go somewhere else for two seconds are found, where they are, and by name', (part) => {
    let found = 0
    let elsewhere = 0
    for (const s of MANY) {
      const at = 6 + (s % 18)
      const f = findMoments(teacher(s), hers(s, other(s, part, at, at + 4)), SAME, WHOLE)
      const right = near(f, at / 2, at / 2 + 2)
      if (right.some((m) => m.part === part)) found++
      elsewhere += f.moments.length - right.length
    }
    expect(found, 'found').toBeGreaterThanOrEqual(part === 'arms' ? 32 : 22)
    expect(elsewhere, 'said of another place').toBe(0)
  })

  // It doesn't matter which way round she dances it, how fast, or where her video starts.
  it.each<[string, boolean, (s: number) => Parameters<typeof findMoments>]>([
    ['as in a mirror', true, (s) => [teacher(s), hers(s, other(s, 'arms', 10, 14), { camera: { mirror: true } }), SAME, WHOLE]],
    // The teacher has their back to the camera, and she faces hers.
    ['with the teacher filmed from behind', true, (s) => [behind(teacher(s)), hers(s, other(s, 'arms', 10, 14)), SAME, WHOLE]],
    ['practised at 75%, from two seconds into the dance', false, (s) => [teacher(s), hers(s, other(s, 'arms', 10, 14), { from: 2, speed: 0.75, seconds: 14 / 0.75 }), { shift: -2 / 0.75, rate: 1 / 0.75 }, { from: 2, to: 16 }]],
  ])('%s, it is found as often', (_, turned, pair) => {
    const all = MANY.map((s) => findMoments(...pair(s)))
    expect(all.filter((f) => near(f, 5, 7).some((m) => m.part === 'arms')).length).toBeGreaterThanOrEqual(24)
    expect(all.flatMap((f) => f.moments.filter((m) => m.to < 5 || m.from > 7)), 'and nothing else').toEqual([])
    expect(new Set(all.map((f) => f.turned))).toEqual(new Set([turned]))
  })

  it('another dance, or two that aren’t in time: not a word', () => {
    for (const s of MANY) {
      expect(findMoments(teacher(s), hers(s + 100), SAME, WHOLE), `another dance ${s}`).toMatchObject({ moments: [], why: 'unlike' })
      expect(findMoments(teacher(s), hers(s), { shift: 3, rate: 1 }, { from: 0, to: SECONDS - 3 }), `three seconds out ${s}`).toMatchObject({ moments: [], why: 'unlike' })
    }
  })

  it('a match by hand can be half a second out: still nothing that isn’t so', () => {
    const said = MANY.filter((s) => findMoments(teacher(s), hers(s), { shift: 0.4, rate: 1 }, { from: 0, to: SECONDS - 1 }).moments.length)
    expect(said).toEqual([])
  })

  it('nobody to be seen, someone else in the picture half the time, or standing still: not a word', () => {
    for (const s of MANY.slice(0, 15)) {
      expect(findMoments(teacher(s), hers(s, () => null, { lost: 0.6 }), SAME, WHOLE).moments).toEqual([])
      const still = looksOf([routine(1, 1)[0], routine(1, 1)[0]], {}, { seconds: SECONDS, seed: s })
      expect(findMoments(teacher(s), still, SAME, WHOLE).moments).toEqual([])
      expect(findMoments(teacher(s), { w: 4, h: 3, looks: [] }, SAME, WHOLE)).toMatchObject({ moments: [], why: 'short' })
    }
  })

  /** Pairs of the many with anything said, when she does something else for some of the counts (two a second). */
  const said = (instead: (s: number) => (i: number) => Partial<Pose> | null) => MANY.filter((s) => findMoments(teacher(s), hers(s, instead(s)), SAME, WHOLE).moments.length).length
  const STANDING = { la: 12, le: 5, ra: 12, re: 5, ll: 4, lk: 0, rl: 4, rk: 0, lean: 0, hx: 0, dip: 0 }
  /** As a child stands who can't wait: a few degrees this way and that. */
  const restless = (s: number) => (i: number) => {
    const r = seeded(s * 31 + i * 977)
    for (let k = 0; k < 4; k++) r()
    const by = (most: number) => (r() * 2 - 1) * most
    return { ...STANDING, la: 18 + by(10), ra: 18 + by(10), le: 10 + by(8), re: 10 + by(8), ll: 6 + by(3), rl: 6 + by(3), hx: by(0.04), lean: by(3) }
  }

  it.each([2, 4, 6])('while she waits %i seconds before she joins in, or stops that much early, there is nothing to watch again', (seconds) => {
    expect(said(() => (i) => (i < seconds * 2 ? STANDING : null)), 'waits').toBe(0)
    expect(said(() => (i) => (i >= 32 - seconds * 2 ? STANDING : null)), 'stops').toBe(0)
  })

  it('nor when she waits and can’t stand still', () => {
    expect(said((s) => (i) => (i < 10 ? restless(s)(i) : null))).toBeLessThanOrEqual(1)
  })

  // Two of her own videos: then the one beside hers is the one that may wait, or stop early.
  it.each([3, 6])('nor when the other of her two videos waits %i seconds, or stops that much early', (seconds) => {
    const older = (s: number, on: (i: number) => boolean) => findMoments(hers(s + 500, (i) => (on(i) ? STANDING : null), {}, () => 0, routine(s, COUNTS)), hers(s), SAME, WHOLE).moments.length
    expect(MANY.filter((s) => older(s, (i) => i < seconds * 2)), 'waits').toEqual([])
    expect(MANY.filter((s) => older(s, (i) => i >= 32 - seconds * 2)), 'stops').toEqual([])
  })

  // She stands there while the dance has moved on: a button then plays that place, and never another one.
  it('when she stops for a few seconds in the middle, a button is rare, and about that', () => {
    for (const seconds of [3, 5]) {
      const found = MANY.map((s) => findMoments(teacher(s), hers(s, (i) => (i >= 12 && i < 12 + seconds * 2 ? STANDING : null)), SAME, WHOLE))
      expect(found.filter((f) => f.moments.length).length, `${seconds} seconds`).toBeLessThanOrEqual(4)
      expect(found.flatMap((f) => f.moments.filter((m) => m.to < 6 || m.from > 6 + seconds)), 'of another place').toEqual([])
    }
  })

  /** Every pose held for so many counts. */
  const slow = (s: number, counts = 2) => { const d = routine(s, COUNTS); return d.map((_, i) => d[Math.floor(i / counts)]) }

  // A film starts before the first move, and runs on after the last one.
  it.each([['a second', 2], ['a second and a half', 3]] as const)('nor in a dance that holds each pose for %s, when both stand there first, or at the end, and she for longer', (_, counts) => {
    const ends = (s: number, both: (i: number) => boolean, she: (i: number) => boolean) => {
      const d = slow(s, counts).map((p, i) => (both(i) ? { ...p, ...STANDING } : p))
      return findMoments(looksOf(d, {}, { seconds: SECONDS, seed: s }), hers(s, (i) => (she(i) ? STANDING : null), {}, () => 0, d), SAME, WHOLE).moments.length
    }
    for (const longer of [6, 8]) {
      expect(MANY.filter((s) => ends(s, (i) => i < 4, (i) => i < 4 + longer)).length, `starts ${longer / 2} seconds later`).toBeLessThanOrEqual(5)
      expect(MANY.filter((s) => ends(s, (i) => i >= 28, (i) => i >= 28 - longer)).length, `stops ${longer / 2} seconds sooner`).toBeLessThanOrEqual(2)
    }
  })

  it('nor when she waits and waves meanwhile', () => {
    const WAVING = { ...STANDING, la: 160, le: 20 }
    expect(said(() => (i) => (i < 4 ? STANDING : i < 12 ? WAVING : null)), 'after a while').toBeLessThanOrEqual(2)
    expect(said(() => (i) => (i < 4 ? WAVING : i < 12 ? STANDING : null)), 'at first').toBeLessThanOrEqual(2)
  })

  it('nor when she waits in a slow dance, that holds each pose for a second', () => {
    const waits = (s: number, counts: number) => findMoments(looksOf(slow(s), {}, { seconds: SECONDS, seed: s }), hers(s, (i) => (i < counts ? STANDING : null), {}, () => 0, slow(s)), SAME, WHOLE).moments.length
    expect(MANY.filter((s) => waits(s, 0)), 'the same dance').toEqual([])
    expect(MANY.filter((s) => waits(s, 6)).length, 'waits 3 seconds').toBeLessThanOrEqual(1)
    expect(MANY.filter((s) => waits(s, 8)).length, 'waits 4 seconds').toBeLessThanOrEqual(1)
  })

  it.each([2, 4])('a turn the tracker gets wrong for %i seconds, left for right or a back for a front, is no difference', (seconds) => {
    const swap = (t: Track, from: number, to: number, back = false): Track => {
      const other = (p: Points | null) => {
        const mid = p ? p[23][0] + p[24][0] : 0
        return p && p.map((_, j) => { const q = j >= 11 && j <= 28 ? p[j % 2 ? j + 1 : j - 1] : p[j]; return back ? [mid - q[0], q[1], q[2]] : q })
      }
      return { ...t, looks: t.looks.map((l) => (l.t >= from && l.t < to ? { t: l.t, at: other(l.at), again: other(l.again) } : l)) }
    }
    const [left, back] = [
      MANY.filter((s) => findMoments(teacher(s), swap(hers(s), 6, 6 + seconds), SAME, WHOLE).moments.length),
      MANY.filter((s) => findMoments(swap(teacher(s), 6, 6 + seconds, true), hers(s), SAME, WHOLE).moments.length),
    ]
    expect(left.length, 'left for right').toBeLessThanOrEqual(1)
    expect(back.length, 'a back for a front').toBeLessThanOrEqual(3)
    // And one of her arms can't be seen then, behind her or out of the picture.
    const armless = (back: boolean) => MANY.filter((s) => findMoments(teacher(s), without(swap(hers(s), 6, 6 + seconds, back), s % 2 ? [13, 15] : [14, 16], 6, 6 + seconds), SAME, WHOLE).moments.length)
    expect(armless(false).length, 'left for right, with an arm out of sight').toBeLessThanOrEqual(1)
    expect(armless(true).length, 'a back for a front, with an arm out of sight').toBeLessThanOrEqual(3)
  })

  /** A dance with the left arm up for some counts, and hers with something else then. */
  const instead = (s: number, from: number, to: number, dance: Partial<Pose>, she: Partial<Pose>, all: Partial<Pose> = {}) => {
    const d = routine(s, COUNTS).map((p, i) => ({ ...p, ...all, ...(i >= from && i < to ? dance : {}) }))
    return [looksOf(d, {}, { seconds: SECONDS, seed: s }), hers(s, (i) => (i >= from && i < to ? she : null), {}, () => 0, d)] as const
  }
  const arms = (found: Found[], from: number, to: number) => {
    expect(found.flatMap((f) => f.moments.filter((m) => m.to < from || m.from > to)), 'and nothing else').toEqual([])
    return found.filter((f) => near(f, from, to).some((m) => m.part === 'arms')).length
  }

  // What a turn looks like when the tracker gets it wrong; and the most ordinary mix-up there is.
  it.each([['out to the side', 90], ['up and out', 135], ['straight up', 170]] as const)('she lifts the other arm, %s: found, and by name', (_, up) => {
    const [one, other] = [{ la: up, le: 0, ra: 10, re: 0 }, { la: 10, le: 0, ra: up, re: 0 }]
    expect(arms(MANY.map((s) => findMoments(...instead(s, 12, 16, one, other), SAME, WHOLE)), 6, 8)).toBeGreaterThanOrEqual(34)
    const straight = { ll: 0, lk: 0, rl: 0, rk: 0 }
    expect(arms(MANY.map((s) => findMoments(...instead(s, 12, 16, one, other, straight), SAME, WHOLE)), 6, 8), 'standing on both feet').toBeGreaterThanOrEqual(32)
    const feetCutOff = MANY.map((s) => { const [d, h] = instead(s, 12, 16, one, other); return findMoments(d, without(h, [27, 28], 0, SECONDS), SAME, WHOLE) })
    expect(arms(feetCutOff, 6, 8), 'her feet out of the picture').toBeGreaterThanOrEqual(24)
  })

  it.each([1, 2, 3, 4, 5])('her arm down where it is up, for %i seconds: found', (seconds) => {
    const found = MANY.map((s) => findMoments(...instead(s, 10, 10 + seconds * 2, { la: 150, le: 0 }, { la: 10, le: 0 }), SAME, WHOLE))
    expect(arms(found, 5, 5 + seconds)).toBeGreaterThanOrEqual(seconds > 1 ? 34 : 26)
  })

  it('one that goes on for long is one moment, not two', () => {
    for (const seconds of [4, 5]) {
      const found = MANY.map((s) => findMoments(...instead(s, 10, 10 + seconds * 2, { la: 150, le: 0 }, { la: 10, le: 0 }), SAME, WHOLE))
      expect(found.filter((f) => f.moments.length > 1).length, `${seconds} seconds`).toBe(0)
    }
  })

  it.each([4, 5])('one of %i seconds is found with her hand, or the teacher’s, out of sight for a moment in the middle', (seconds) => {
    const half = 5 + seconds / 2
    const hidden = (t: Track) => without(t, [15], half - 0.3, half + 0.3)
    for (const whose of ['hers', 'the teacher’s']) {
      const found = MANY.map((s) => {
        const [d, h] = instead(s, 10, 10 + seconds * 2, { la: 150, le: 0 }, { la: 10, le: 0 })
        return whose === 'hers' ? findMoments(d, hidden(h), SAME, WHOLE) : findMoments(hidden(d), h, SAME, WHOLE)
      })
      expect(arms(found, 5, 5 + seconds), whose).toBeGreaterThanOrEqual(34)
    }
  })

  // Someone in a calm part is dancing too, not waiting to join in.
  it.each([['a calm verse before a full chorus', true], ['a calm ending after it', false]] as const)('her arm down in %s: found', (_, first) => {
    for (const counts of [2, 4]) {
      const found = MANY.map((s) => {
        const [calm, full] = [slow(s + 5000, counts), routine(s, COUNTS)]
        const on = (i: number) => (first ? i >= 8 && i < 13 : i >= 20 && i < 25)
        const d = full.map((p, i) => ({ ...(i < 16 === first ? calm[i] : p), ...(on(i) ? { la: 150, le: 0 } : {}) }))
        return findMoments(looksOf(d, {}, { seconds: SECONDS, seed: s }), hers(s, (i) => (on(i) ? { la: 10, le: 0 } : null), {}, () => 0, d), SAME, WHOLE)
      })
      expect(arms(found, first ? 4 : 10, first ? 6.5 : 12.5), `each pose held for ${counts / 2} seconds`).toBeGreaterThanOrEqual(32)
    }
  })

  it('and in one where only the arms move, and slowly', () => {
    const found = MANY.map((s) => {
      const [calm, full] = [slow(s + 5000, 4), routine(s, COUNTS)]
      const on = (i: number) => i >= 8 && i < 14
      const d = full.map((p, i) => ({ ...(i < 16 ? { ...calm[i], ll: 5, lk: 0, rl: 5, rk: 0, lean: 0, hx: 0, dip: 0 } : p), ...(on(i) ? { la: 150, le: 0 } : {}) }))
      return findMoments(looksOf(d, {}, { seconds: SECONDS, seed: s }), hers(s, (i) => (on(i) ? { la: 10, le: 0 } : null), {}, () => 0, d), SAME, WHOLE)
    })
    expect(arms(found, 4, 7)).toBeGreaterThanOrEqual(33)
  })

  it('two of them: both are found two seconds apart, and one of the two at least a second apart', () => {
    const two = (apart: number) => {
      const on = (i: number) => (i >= 8 && i < 12) || (i >= 12 + apart && i < 16 + apart)
      return MANY.map((s) => {
        const d = routine(s, COUNTS).map((p, i) => (on(i) ? { ...p, la: 150, le: 0 } : p))
        return findMoments(looksOf(d, {}, { seconds: SECONDS, seed: s }), hers(s, (i) => (on(i) ? { la: 10, le: 0 } : null), {}, () => 0, d), SAME, WHOLE)
      })
    }
    expect(two(4).filter((f) => near(f, 4, 6).length === 1 && near(f, 8, 10).length === 1 && f.moments.length === 2).length, 'both').toBeGreaterThanOrEqual(36)
    expect(arms(two(2), 4, 9), 'one of the two').toBeGreaterThanOrEqual(28)
  })

  it('a pose they both hold, with her arm somewhere else, is found', () => {
    const d = routine(3, COUNTS).map((p, i) => (i >= 12 && i < 17 ? { ...routine(3, COUNTS)[12], la: 135, le: 0 } : p))
    const f = findMoments(looksOf(d, {}, { seconds: SECONDS, seed: 3 }), looksOf(d, { change: (i) => (i >= 12 && i < 17 ? { la: 10, le: 0 } : null) }, { seconds: SECONDS, seed: 4, body: { h: 1.28 } }), SAME, WHOLE)
    expect(near(f, 6, 8.5).map((m) => m.part)).toEqual(['arms'])
  })

  it('what she does the same way in two other videos is her way of dancing it', () => {
    const kept = (part: 'arms' | 'legs', from: number): KeptMoments => ({ when: 0, shift: 0, rate: 1, from: 0, to: 16, turned: false, why: 'found', list: [{ part, from, to: from + 1.2 }] })
    const m = { part: 'arms' as const, from: 5, to: 6.2 }
    expect(herWay(m, [kept('arms', 5.3)])).toBe(false)
    expect(herWay(m, [kept('arms', 5.3), kept('arms', 9)])).toBe(false)
    expect(herWay(m, [kept('arms', 5.3), kept('legs', 5)])).toBe(false)
    expect(herWay(m, [kept('arms', 5.3), kept('arms', 4.6)])).toBe(true)
  })

  it('a slow iPad that looks four times a second, or now and then, says less, not something else', () => {
    const sometimes = (seed: number) => {
      const r = seeded(seed)
      return () => r() < 0.5
    }
    for (const s of MANY) {
      expect(findMoments(teacher(s, { fps: 4 }), hers(s, () => null, { fps: 4 }), SAME, WHOLE).moments, `four ${s}`).toEqual([])
      expect(findMoments(only(teacher(s), sometimes(s)), only(hers(s), sometimes(s + 50)), SAME, WHOLE).moments, `now and then ${s}`).toEqual([])
    }
  })

  it('"when the moves start" only when where they are in the song is known by sound, never after a match by hand', () => {
    const late = (s: number) => hers(s, () => null, {}, (i) => (i >= 10 && i < 15 ? 0.38 : 0))
    const heard = MANY.map((s) => findMoments(teacher(s), late(s), SAME, WHOLE, { timed: true }))
    expect(heard.filter((f) => near(f, 5, 7.5).some((m) => m.part === 'timing')).length).toBeGreaterThanOrEqual(28)
    expect(MANY.flatMap((s) => findMoments(teacher(s), hers(s), SAME, WHOLE, { timed: true }).moments)).toEqual([])
    const byHand = MANY.flatMap((s) => findMoments(teacher(s), late(s), SAME, WHOLE).moments)
    expect(byHand.filter((m) => m.part === 'timing')).toEqual([])
    // Heard, and yet a good way out all through: then it is the place that is in doubt, not her.
    const out = MANY.flatMap((s) => findMoments(teacher(s), late(s), { shift: 0.3, rate: 1 }, { from: 0, to: SECONDS - 1 }, { timed: true }).moments)
    expect(out.filter((m) => m.part === 'timing')).toEqual([])
  })

  it('it goes by the longest stretch watched in one go, and too little is too little', () => {
    const s = 5
    const gap = only(teacher(s), (l) => l.t < 4 || l.t > 6.5)
    expect(stretch(gap, hers(s), SAME, WHOLE)!.from).toBeCloseTo(6.1, 0)
    expect(stretch(gap, hers(s), SAME, WHOLE)!.to).toBeCloseTo(16, 1)
    // In her video's own time it is looked for where the dance has it.
    const slow = hers(s, () => null, { from: 2, speed: 0.75, seconds: 14 / 0.75 })
    const at = stretch(teacher(s), only(slow, (l) => l.t < 12), { shift: -2 / 0.75, rate: 1 / 0.75 }, WHOLE)!
    expect(at.from).toBeCloseTo(2, 0)
    expect(at.to).toBeCloseTo(2 + 12 * 0.75 + 0.5, 0)
    expect(findMoments(only(teacher(s), (l) => l.t < 4 || (l.t > 7 && l.t < 11)), hers(s), SAME, WHOLE)).toMatchObject({ moments: [], why: 'short' })
  })

  it('says which of the two couldn’t be followed', () => {
    const lost = (t: Track): Track => ({ ...t, looks: t.looks.map((l, i) => (i % 5 < 3 ? { ...l, at: null, again: null } : l)) })
    for (const s of [3, 4]) {
      expect(findMoments(lost(teacher(s)), hers(s), SAME, WHOLE)).toMatchObject({ moments: [], why: 'dance' })
      expect(findMoments(teacher(s), lost(hers(s)), SAME, WHOLE)).toMatchObject({ moments: [], why: 'hers' })
    }
  })

  it('what was found counts until the two are lined up differently', () => {
    const kept = { shift: 1, rate: 1 }
    expect(stillGood(kept, { shift: 1.2, rate: 1 })).toBe(true)
    expect(stillGood(kept, { shift: 1.3, rate: 1 })).toBe(false)
    expect(stillGood(kept, { shift: 1, rate: 0.75 })).toBe(false)
    expect(stillGood(null, kept)).toBe(false)
  })

  it('at most three, in the order of the song, never two of the same moment, and the same answer every time', () => {
    for (const s of MANY.slice(0, 12)) {
      const all: How['change'] = (i) => (Math.floor(i / 3) % 3 === 2 ? other(s, i % 2 ? 'arms' : 'legs', 0, COUNTS)!(i) : null)
      const f = findMoments(teacher(s), hers(s, all), SAME, WHOLE)
      expect(f.moments.length).toBeLessThanOrEqual(3)
      f.moments.slice(1).forEach((m, i) => expect(m.from).toBeGreaterThanOrEqual(f.moments[i].to))
      for (const m of f.moments) {
        expect(m.from).toBeGreaterThanOrEqual(0)
        expect(m.to).toBeLessThanOrEqual(SECONDS)
      }
      expect(findMoments(teacher(s), hers(s, all), SAME, WHOLE)).toEqual(f)
    }
  })
})
