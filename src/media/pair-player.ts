/**
 * Two videos as one (version 1.14): the demo leads, and her video keeps to the same moment of the song.
 * It has the same shape as any other player, so play, speed and her loop work on both together. When
 * the demo waits (an advert, a slow connection), hers waits too.
 */
import { follow, type Pair } from '../model/in-time'
import type { Player } from './player'

export interface PairPlayer extends Player {
  /** Line them up differently, from now on. */
  setPair(pair: Pair, part: { from: number; to: number }): void
}

/** The demo's clock has stood still this long: it is waiting for something. */
const WAITING_MS = 600
/** A video started or stopped with its own button is noticed after this long. */
const OWN_BUTTON_MS = 800
/** Her video is given this long after a jump before it is judged again. */
const SETTLE_MS = 500
/** The most a jump is allowed for. */
const MOST_LATE = 0.6

export function pairPlayer(demo: Player, mine: Player, firstPair: Pair, firstPart: { from: number; to: number }, opts: { joins?: boolean } = {}): PairPlayer {
  let pair = firstPair
  let part = firstPart
  let on = false
  let raf = 0
  let speed = 1
  let late = 0
  let ended: (() => void) | null = null
  let last = -1
  let changedAt = 0
  let moved = false
  let jumpedAt = -Infinity
  let judged = true
  let stoppedAt = -Infinity
  /** YouTube plays by itself when told to jump before its first play, so the jump waits for that. */
  let fresh = demo.kind === 'youtube' && !demo.playing()
  let startAt: number | null = null

  const place = (t: number) => mine.seek(Math.max(0, t * pair.rate + pair.shift))

  const stop = () => {
    on = false
    stoppedAt = performance.now()
    cancelAnimationFrame(raf)
    demo.pause()
    mine.pause()
  }
  const finish = () => {
    if (!on) return
    stop()
    ended?.()
  }

  const tick = () => {
    if (!on) return
    const now = performance.now()
    const t = demo.time()
    if (t !== last) {
      moved = moved || last >= 0
      last = t
      changedAt = now
    }
    if (t >= part.to) return finish()
    // Stopped with YouTube's own button (loading counts as playing).
    if (moved && !demo.playing() && now - changedAt > OWN_BUTTON_MS) return stop()
    const moving = moved && demo.playing() && now - changedAt < WAITING_MS
    // YouTube tells its time a few times a second: between those, count on.
    const demoNow = moving ? t + ((now - changedAt) / 1000) * speed : t
    const clip = mine.time()
    const off = clip - (demoNow * pair.rate + pair.shift)
    if (!judged && moving && now - jumpedAt > SETTLE_MS) {
      judged = true
      late = Math.max(0, Math.min(MOST_LATE, late - off))
    }
    const move = follow(pair, { demo: demoNow, moving, clip, clipMoving: mine.playing(), clipLength: mine.duration(), speed, late })
    if (Math.abs(mine.rate() - move.rate) > 0.005) mine.setRate(move.rate)
    if (move.seek != null && now - jumpedAt > SETTLE_MS) {
      mine.seek(move.seek)
      jumpedAt = now
      judged = !moving
    }
    if (move.play && !mine.playing()) mine.play()
    else if (!move.play && mine.playing()) mine.pause()
    raf = requestAnimationFrame(tick)
  }

  const start = () => {
    if (startAt != null) demo.seek(startAt)
    startAt = null
    fresh = false
    on = true
    last = -1
    moved = false
    jumpedAt = -Infinity
    demo.play()
    // Started by her own tap, as iPadOS wants; it waits for the demo from the next frame on.
    mine.play()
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
      last = -1
      moved = false
      jumpedAt = performance.now()
    },
    time: () => startAt ?? demo.time(),
    setRate: (r) => {
      speed = demo.setRate(r)
      mine.setRate(speed * pair.rate)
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
  return player
}
