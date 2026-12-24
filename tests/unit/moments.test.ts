/**
 * Moments to look at again (version 1.15): what the app may say about two videos of the same dance. The
 * dancer is made up, so what was really different is known. Saying nothing is always allowed; saying
 * something that isn't so is not.
 */
import { describe, expect, it } from 'vitest'
import { findMoments, type Found, type Track } from '../../src/model/moments'
import { looksOf, routine, type How, type Pose, type Seen } from '../fixtures/made-up-dancer'
import { seeded } from '../fixtures/made-up-music'

const SECONDS = 16
const COUNTS = 34
const SAME = { shift: 0, rate: 1 }
const WHOLE = { from: 0, to: SECONDS }
const MANY = Array.from({ length: 40 }, (_, i) => i + 1)

const teacher = (seed: number, how: Partial<Seen> = {}) => looksOf(routine(seed, COUNTS), {}, { seconds: SECONDS, seed, ...how })

/** A child's body, another camera, and as uneven as anyone. */
function hers(seed: number, change: How['change'] = () => null, how: Partial<Seen> = {}, late: How['late'] = () => 0): Track {
  const r = seeded(seed + 4000)
  for (let i = 0; i < 5; i++) r()
  const by = (most: number) => (r() * 2 - 1) * most
  const dance = routine(seed, COUNTS)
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
const near = (f: Found, from: number, to: number) => f.moments.filter((m) => m.to > from + 0.3 && m.from < to - 0.3)

describe('what the app may point out', () => {
  it('the same dance, by another body in front of another camera: nothing to look at again, and a bit they do alike', () => {
    const found = MANY.map((s) => findMoments(teacher(s), hers(s), SAME, WHOLE))
    expect(found.filter((f) => f.moments.length).length, 'something was said of the same dance').toBe(0)
    expect(found.filter((f) => f.together).length).toBeGreaterThanOrEqual(38)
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
    expect(found, 'found').toBeGreaterThanOrEqual(32)
    expect(elsewhere, 'said of another place').toBe(0)
  })

  it('it doesn’t matter which way round she dances it, how fast, or where the video starts', () => {
    // Three dances where it is plain to see.
    for (const s of [2, 5, 9]) {
      const arms = other(s, 'arms', 10, 14)
      const plain = findMoments(teacher(s), hers(s, arms), SAME, WHOLE)
      expect(near(plain, 5, 7), `plain ${s}`).toHaveLength(1)
      expect(plain.mirrored).toBe(false)
      const mirrored = findMoments(teacher(s), hers(s, arms, { camera: { mirror: true } }), SAME, WHOLE)
      expect(near(mirrored, 5, 7), `mirrored ${s}`).toHaveLength(1)
      expect(mirrored.mirrored).toBe(true)
      // Practised at 75%, from two seconds into the dance.
      const slow = findMoments(teacher(s), hers(s, arms, { from: 2, speed: 0.75, seconds: 14 / 0.75 }), { shift: -2 / 0.75, rate: 1 / 0.75 }, { from: 2, to: 16 })
      expect(near(slow, 5, 7), `slower ${s}`).toHaveLength(1)
    }
  })

  it('another dance, or two that aren’t in time: not a word', () => {
    for (const s of MANY) {
      expect(findMoments(teacher(s), hers(s + 100), SAME, WHOLE), `another dance ${s}`).toMatchObject({ moments: [], together: null })
      expect(findMoments(teacher(s), hers(s), { shift: 3, rate: 1 }, { from: 0, to: SECONDS - 3 }), `three seconds out ${s}`).toMatchObject({ moments: [], together: null })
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
      expect(findMoments(teacher(s), still, SAME, WHOLE)).toMatchObject({ moments: [], together: null })
      expect(findMoments(teacher(s), { w: 4, h: 3, looks: [] }, SAME, WHOLE).moments).toEqual([])
    }
  })

  it('a slow iPad that looks four times a second says less, not something else', () => {
    const said = MANY.filter((s) => findMoments(teacher(s, { fps: 4 }), hers(s, () => null, { fps: 4 }), SAME, WHOLE).moments.length)
    expect(said.length).toBeLessThanOrEqual(1)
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
        expect(m.at).toBeGreaterThanOrEqual(m.from)
        expect(m.at).toBeLessThanOrEqual(m.to)
      }
      expect(findMoments(teacher(s), hers(s, all), SAME, WHOLE)).toEqual(f)
    }
  })
})
