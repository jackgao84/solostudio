/**
 * Two videos as one (version 1.14): the demo leads, and her video keeps to the same moment of the song.
 * It has the same shape as any other player, so play, speed and her loop work on both together. When
 * the demo waits (an advert, a slow connection), hers waits too.
 */
import { follow, TOGETHER_S, type Pair } from '../model/in-time'
import type { Player } from './player'

export interface PairPlayer extends Player {
  /** Line them up differently, from now on. */
  setPair(pair: Pair, part: { from: number; to: number }): void
  /** They started (true) or stopped (false), whichever button did it. */
  onChange: ((on: boolean) => void) | null
}

/** The demo's clock has stood still this long: it is waiting for something. */
const WAITING_MS = 600
/** A video started or stopped with its own button is noticed after this long. */
const OWN_BUTTON_MS = 800
/** Her video is given this long after a jump before it is judged again. */
const SETTLE_MS = 400
/** A small slip is judged over this long: YouTube tells its time in steps, and a frame can be late. */
const JUDGE_MS = 400
/** The most a jump is allowed for. */
const MOST_LATE = 0.6
/** Further behind than this after a jump isn't what the jump cost: someone moved the demo. */
const MOST_BEHIND = 1.5
/** On a slow iPad, further apart is let be rather than jumping about; this long without a jump forgets that. */
const MOST_APART = 0.25
const CALM_MS = 10_000
/** A bigger step than this in the demo's time is a jump, not playing. */
const STEP_S = 1.5
/** YouTube takes a moment to say it has jumped: until then, or this long, it is taken to be where it was sent. */
const ASKED_S = 0.5
const ASKED_MS = 3000

export function pairPlayer(demo: Player, mine: Player, firstPair: Pair, firstPart: { from: number; to: number }, opts: { joins?: boolean } = {}): PairPlayer {
  let pair = firstPair
  let part = firstPart
  let on = false
  let raf = 0
  let speed = 1
  let ended: (() => void) | null = null
  let stoppedAt = -Infinity
  /** YouTube plays by itself when told to jump before its first play, so the jump waits for that. */
  let fresh = demo.kind === 'youtube' && !demo.playing()
  let startAt: number | null = null

  // The demo's clock: where it was last, since when, and how many steps on it has played.
  let last = -1
  let changedAt = 0
  let steps = 0
  let asked: { at: number; since: number } | null = null

  // Hers: how far off it has been lately, and what a jump costs it.
  let offs: number[] = []
  let offsFrom = 0
  let jumpedAt = -Infinity
  let jumps = 0
  let judged = true
  let late = 0
  /** Hers was told to play, and has been seen playing since. */
  let told = false
  let seen = false

  const place = (t: number) => mine.seek(Math.max(0, t * pair.rate + pair.shift))
  const afresh = () => {
    last = -1
    steps = 0
    offs = []
  }

  const stop = () => {
    const was = on
    on = false
    stoppedAt = performance.now()
    cancelAnimationFrame(raf)
    demo.pause()
    mine.pause()
    if (was) player.onChange?.(false)
  }
  const finish = () => {
    if (!on) return
    stop()
    ended?.()
  }
  const jump = (to: number, now: number, learns: boolean) => {
    mine.seek(to)
    if (now - jumpedAt > CALM_MS) jumps = 0
    jumps++
    jumpedAt = now
    judged = !learns
    offs = []
  }

  /** A slip too small to see at once: the middle of the last moment decides, and one jump puts it right. */
  const settle = (off: number, want: number, now: number) => {
    if (now - jumpedAt < SETTLE_MS) return
    if (!offs.length) offsFrom = now
    offs.push(off)
    if (now - offsFrom < JUDGE_MS) return
    const slip = [...offs].sort((a, b) => a - b)[offs.length >> 1]
    offs = []
    if (!judged) {
      judged = true
      late = Math.max(0, Math.min(MOST_LATE, late - slip))
    }
    if (now - jumpedAt > CALM_MS) jumps = 0
    const near = Math.min(MOST_APART, TOGETHER_S * (1 + Math.max(0, jumps - 2) / 2))
    const to = want + late
    if (Math.abs(slip) > near && to < (mine.duration() ?? Infinity) - 0.1) jump(to, now, true)
  }

  const tick = () => {
    if (!on) return
    const now = performance.now()
    let t = demo.time()
    if (asked) {
      if (Math.abs(t - asked.at) < ASKED_S || now - asked.since > ASKED_MS) asked = null
      else t = asked.at
    }
    if (t !== last) {
      if (last >= 0 && t > last && t - last < STEP_S && demo.playing()) steps++
      last = t
      changedAt = now
    }
    if (t >= part.to) return finish()
    // Stopped with YouTube's own button (loading counts as playing, and an advert comes before any step).
    if (steps > 1 && !demo.playing() && now - changedAt > OWN_BUTTON_MS) return stop()
    const moving = steps > 0 && demo.playing() && now - changedAt < WAITING_MS
    // YouTube tells its time a few times a second: between those, count on.
    const demoNow = moving ? t + ((now - changedAt) / 1000) * speed : t
    const clip = mine.time()
    const want = demoNow * pair.rate + pair.shift
    const move = follow(pair, { demo: demoNow, moving, clip, clipMoving: mine.playing(), clipLength: mine.duration(), speed, late })
    if (Math.abs(mine.rate() - move.rate) > 0.005) mine.setRate(move.rate)
    if (move.seek != null && now - jumpedAt > SETTLE_MS) {
      let to = move.seek
      // Far behind again straight after a jump: the jump itself cost that much, so the next one allows for it.
      if (!judged && moving && want > clip && want - clip < MOST_BEHIND) {
        late = Math.min(MOST_LATE, late + want - clip)
        if (want + late < (mine.duration() ?? Infinity) - 0.1) to = want + late
      }
      jump(to, now, moving)
    }
    if (move.play) {
      if (mine.playing()) {
        seen = true
        if (move.seek == null) settle(clip - want, want, now)
      } else if (told && seen) {
        // Paused with its own button, or by the iPad.
        return stop()
      } else if (!told) {
        mine.play()
        told = true
      }
    } else {
      if (mine.playing()) mine.pause()
      told = false
      seen = false
    }
    raf = requestAnimationFrame(tick)
  }

  const start = () => {
    afresh()
    if (startAt != null) {
      demo.seek(startAt)
      asked = { at: startAt, since: performance.now() }
    }
    startAt = null
    fresh = false
    on = true
    jumpedAt = -Infinity
    jumps = 0
    if (Math.abs(mine.rate() - speed * pair.rate) > 0.005) mine.setRate(speed * pair.rate)
    demo.play()
    // Started by her own tap, as iPadOS wants; it waits for the demo from the next frame on.
    mine.play()
    told = true
    seen = false
    player.onChange?.(true)
    raf = requestAnimationFrame(tick)
  }
  const watch = opts.joins
    ? window.setInterval(() => {
        if (on || !demo.playing() || performance.now() - stoppedAt <= OWN_BUTTON_MS) return
        start()
      }, 250)
    : 0

  const player: PairPlayer = {
    kind: demo.kind,
    ready: Promise.all([demo.ready, mine.ready]).then(() => undefined),
    onChange: null,
    play: () => {
      if (on) return
      const t = player.time()
      if (t < part.from - 0.05 || t > part.to - 0.1) player.seek(part.from)
      start()
    },
    pause: stop,
    seek: (t) => {
      const to = Math.max(part.from, Math.min(part.to, t))
      place(to)
      if (fresh) {
        startAt = to
        return
      }
      demo.seek(to)
      afresh()
      asked = { at: to, since: performance.now() }
      jumpedAt = performance.now()
      jumps = 0
      judged = true
    },
    time: () => startAt ?? (asked && performance.now() - asked.since < ASKED_MS ? asked.at : demo.time()),
    setRate: (r) => {
      speed = demo.setRate(r)
      mine.setRate(speed * pair.rate)
      offs = []
      return speed
    },
    rate: () => speed,
    duration: () => demo.duration(),
    playing: () => on,
    setMuted: (m) => demo.setMuted(m),
    get onEnded() {
      return ended
    },
    set onEnded(f) {
      ended = f
    },
    setPair: (p, where) => {
      pair = p
      part = where
      jumpedAt = -Infinity
      jumps = 0
      judged = true
      offs = []
      if (!on) place(Math.max(part.from, Math.min(part.to, player.time())))
    },
    destroy: () => {
      if (watch) window.clearInterval(watch)
      stop()
      demo.onEnded = null
    },
  }
  player.ready.catch(() => undefined)
  demo.onEnded = finish
  // Hers may still be playing from before (matching a move): both stand still until Play.
  if (!demo.playing()) mine.pause()
  return player
}
