/**
 * A made-up dancer for the checks (never a real person): every joint is known, so what the app says can
 * be held against what was really different. `looksOf` gives what the body tracker would say of them, with
 * its kinds of mistakes; `theDance` and `herArms` are what the two test films show (make-dance-video.mjs).
 * Angles are in degrees: 0 straight down, 90 out to the side, 180 straight up. Lengths are in metres.
 */
import type { Look, Track } from '../../src/model/moments'
import { seeded } from './made-up-music'

export interface Pose {
  la: number
  le: number
  ra: number
  re: number
  ll: number
  lk: number
  rl: number
  rk: number
  lean: number
  hx: number
  dip: number
}
export interface Body {
  h?: number
  arm?: number
  leg?: number
  wide?: number
}
/** Where the camera is: her feet's place in the picture, metres to picture heights, turned and tilted. */
export interface Camera {
  x?: number
  y?: number
  s?: number
  yaw?: number
  roll?: number
  /** She dances it as in a mirror (or the video is mirrored: it looks the same). */
  mirror?: boolean
}
type XY = [number, number]
export interface Joints extends Record<'lh' | 'rh' | 'ls' | 'rs' | 'le' | 're' | 'lw' | 'rw' | 'lk' | 'rk' | 'la' | 'ra' | 'head' | 'neck' | 'hip', XY> {
  L: number
}

/** A routine: one pose for each count; some are held. */
export function routine(seed: number, counts: number): Pose[] {
  const r = seeded(seed * 7919 + 13)
  for (let i = 0; i < 5; i++) r()
  const pick = (xs: number[]) => xs[Math.floor(r() * xs.length)]
  const out: Pose[] = []
  for (let i = 0; i < counts; i++) {
    const last = out[i - 1]
    if (last && r() < 0.25) {
      out.push(last)
      continue
    }
    const p = {
      la: pick([15, 45, 90, 135, 170]), le: pick([0, 0, 40, 90, 130]), ra: pick([15, 45, 90, 135, 170]), re: pick([0, 0, 40, 90, 130]),
      ll: pick([4, 4, 20, 35, 60]), lk: pick([0, 0, 30, 80]), rl: pick([4, 4, 20, 35]), rk: pick([0, 0, 20]),
      lean: pick([0, 0, -12, 12]), hx: pick([0, 0, -0.12, 0.12]), dip: pick([0, 0, 0.06]),
    }
    if (p.ll > 30 && p.rl > 30) p.rl = 4
    out.push(p)
  }
  return out
}

/** The dance in the two test films, 104 counts a minute: the left arm stays up and out from 12.1 to 16.2 seconds of the song (straight
 * up, beside the head, the tracker isn't sure of it). */
export const theDance = (): Pose[] => routine(11, 48).map((p, i) => (i >= 21 && i < 28 ? { ...p, la: 135, le: 0 } : p))
/** In hers it is down for four of those counts, 13.3 to 15.6 seconds. */
export const herArms = (count: number): Partial<Pose> | null => (count >= 23 && count < 27 ? { la: 10, le: 0 } : null)

export interface How {
  /** Seconds to a count, and to get into a pose. */
  count?: number
  move?: number
  /** Seconds after the count she moves. */
  late?: (count: number) => number
  /** Something else on a count. */
  change?: (count: number) => Partial<Pose> | null
  /** How big she dances (1: all the way). */
  size?: number
}
const REST: Partial<Pose> = { la: 15, ra: 15, ll: 4, rl: 4 }
const ease = (x: number) => {
  const y = Math.min(1, Math.max(0, x))
  return y * y * (3 - 2 * y)
}

export function poseAt(dance: Pose[], t: number, { count = 0.5, move = 0.3, late = () => 0, change = () => null, size = 1 }: How = {}): Pose {
  const on = (i: number, k: keyof Pose) => {
    const j = Math.max(0, Math.min(dance.length - 1, i))
    return change(j)?.[k] ?? dance[j][k]
  }
  const u = t - late(Math.floor(t / count))
  const i = Math.floor(u / count)
  const f = ease((u - i * count) / move)
  const out = {} as Pose
  for (const k of Object.keys(dance[0]) as (keyof Pose)[]) {
    const v = on(i - 1, k) + (on(i, k) - on(i - 1, k)) * f
    const rest = REST[k] ?? 0
    out[k] = rest + (v - rest) * size
  }
  return out
}

const D = Math.PI / 180

export function joints(p: Pose, { h = 1.7, arm = 1, leg = 1, wide = 1 }: Body = {}): Joints {
  const L = h / 1.7
  const [thigh, shin, torso] = [0.42 * L * leg, 0.42 * L * leg, 0.5 * L]
  const [sh, hipw, upper, fore] = [0.19 * L * wide, 0.11 * L * wide, 0.28 * L * arm, 0.26 * L * arm]
  const down = (a: number): XY => [Math.sin(a * D), -Math.cos(a * D)]
  const add = (a: XY, v: XY, k: number): XY => [a[0] + v[0] * k, a[1] + v[1] * k]
  const reach = (a: number, bend: number) => thigh * Math.cos(a * D) + shin * Math.cos(Math.max(0, a - bend) * D)
  const hip: XY = [p.hx * L, Math.max(reach(p.ll, p.lk), reach(p.rl, p.rk)) + 0.08 * L - p.dip * L]
  const up: XY = [Math.sin(p.lean * D), Math.cos(p.lean * D)]
  const side: XY = [Math.cos(p.lean * D), -Math.sin(p.lean * D)]
  const neck = add(hip, up, torso)
  const limb = (from: XY, a: number, bend: number, s: 1 | -1, one: number, two: number, turn: 1 | -1): [XY, XY] => {
    const v = down(a)
    const w = down(a + turn * bend)
    const mid: XY = [from[0] + s * v[0] * one, from[1] + v[1] * one]
    return [mid, [mid[0] + s * w[0] * two, mid[1] + w[1] * two]]
  }
  const [ls, rs, lh, rh] = [add(neck, side, sh), add(neck, side, -sh), add(hip, side, hipw), add(hip, side, -hipw)]
  const [le, lw] = limb(ls, p.la, p.le, 1, upper, fore, 1)
  const [re, rw] = limb(rs, p.ra, p.re, -1, upper, fore, 1)
  const [lk, la] = limb(lh, p.ll, p.lk, 1, thigh, shin, -1)
  const [rk, ra] = limb(rh, p.rl, p.rk, -1, thigh, shin, -1)
  return { ls, rs, lh, rh, le, lw, re, rw, lk, la, rk, ra, neck, hip, head: add(neck, up, 0.24 * L), L }
}

/** The tracker's numbers for them. */
const NUMBER = { ls: 11, rs: 12, le: 13, re: 14, lw: 15, rw: 16, lh: 23, rh: 24, lk: 25, rk: 26, la: 27, ra: 28 } as const

export interface Seen {
  seconds: number
  /** Where in the dance the video starts, and how fast the dance runs in it. */
  from?: number
  speed?: number
  /** Pictures looked at a second. */
  fps?: number
  body?: Body
  camera?: Camera
  /** How shaky the points are, in shoulder-to-hip lengths. */
  shake?: number
  /** A point somewhere else entirely, though the tracker is sure of it: this share of the pictures. */
  wild?: number
  /** Nobody found, or more than one body, in this share of the pictures. */
  lost?: number
  seed?: number
}

/** What the tracker would say of a video of this dance, 4 by 3. */
export function looksOf(dance: Pose[], how: How, { seconds, from = 0, speed = 1, fps = 8, body, camera = {}, shake = 0.03, wild = 0.03, lost = 0.02, seed = 1 }: Seen): Track {
  const r = seeded(seed * 104729 + 7)
  for (let i = 0; i < 5; i++) r()
  const { x = 0.5, y = 0.93, s = 0.42, yaw = 0, roll = 0, mirror = false } = camera
  const looks: Look[] = []
  for (let i = 0; i < seconds * fps; i++) {
    const t = (i + 0.4 * r()) / fps
    const J = joints(poseAt(dance, from + t * speed, how), body)
    const torso = 0.5 * J.L * s
    const [c, z] = [Math.cos(roll * D), Math.sin(roll * D)]
    const seen = () => {
      const p = Array.from({ length: 33 }, () => [0.5, 0.5, 0])
      for (const [k, n] of Object.entries(NUMBER)) {
        const [a, b] = J[k as keyof typeof NUMBER]
        const [px, py] = [a * Math.cos(yaw * D) * s * (mirror ? -1 : 1), -b * s]
        const off = () => (r() + r() + r() - 1.5) * shake * 2 * torso
        // In a mirror a left arm looks like a right one, and the tracker says so.
        p[mirror ? (n % 2 ? n + 1 : n - 1) : n] = [x + (px * c - py * z + off()) * 0.75, y + px * z + py * c + off(), 0.9]
      }
      return p
    }
    const [at, again] = [seen(), seen()]
    if (r() < wild) {
      // Both looks agree on it, so only what is before and after it can tell.
      const n = Object.values(NUMBER)[Math.floor(r() * 12)]
      at[n] = again[n] = [r(), r(), 0.95]
    }
    looks.push(r() < lost ? { t, at: null, again: null } : { t, at, again })
  }
  return { w: 4, h: 3, looks }
}
