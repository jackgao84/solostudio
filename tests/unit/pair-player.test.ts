/**
 * Two videos as one (version 1.14), with players that behave as badly as real ones: slow to start, an
 * advert first, and jumps that take a moment. Time here is counted by hand, a sixtieth at a time.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pairPlayer } from '../../src/media/pair-player'
import type { Player } from '../../src/media/player'

let clock = 0
let frames: (() => void)[] = []
let every: { f: () => void; ms: number; next: number }[] = []
beforeEach(() => {
  clock = 1000
  frames = []
  every = []
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => frames.push(f))
  vi.stubGlobal('cancelAnimationFrame', () => undefined)
  vi.stubGlobal('window', { setInterval: (f: () => void, ms: number) => every.push({ f, ms, next: clock + ms }), clearInterval: (i: number) => (every[i - 1].next = Infinity) })
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

interface Fake extends Player {
  at: number
  state: 'stopped' | 'playing'
  /** Its time doesn't move before this moment. */
  holdUntil: number
  jumps: number
  muted: boolean
}

function fake(kind: Player['kind'], length: number, opts: { startsAfter?: number; jumpTakes?: number; tells?: number } = {}): Fake {
  let rate = 1
  let told = 0
  let toldAt = -Infinity
  const p: Fake = {
    kind,
    at: 0,
    state: 'stopped',
    holdUntil: 0,
    jumps: 0,
    muted: false,
    ready: Promise.resolve(),
    play: () => {
      if (p.state === 'playing') return
      p.state = 'playing'
      p.holdUntil = clock + (opts.startsAfter ?? 0)
    },
    pause: () => (p.state = 'stopped'),
    seek: (t) => {
      p.at = t
      p.jumps++
      toldAt = -Infinity
      if (p.state === 'playing') p.holdUntil = clock + (opts.jumpTakes ?? 0)
    },
    time: () => {
      // YouTube tells its time only a few times a second.
      if (clock - toldAt >= (opts.tells ?? 0)) {
        told = p.at
        toldAt = clock
      }
      return told
    },
    setRate: (r) => (rate = r),
    rate: () => rate,
    duration: () => length,
    playing: () => p.state === 'playing',
    setMuted: (m) => (p.muted = m),
    onEnded: null,
    destroy: () => undefined,
  }
  return p
}

function run(seconds: number, ...players: Fake[]): void {
  for (let i = 0; i < seconds * 60; i++) {
    clock += 1000 / 60
    for (const p of players) if (p.state === 'playing' && clock >= p.holdUntil) p.at = Math.min(p.duration()!, p.at + p.rate() / 60)
    for (const f of frames.splice(0)) f()
    for (const t of every) if (clock >= t.next) {
      t.next += t.ms
      t.f()
    }
  }
}
const pair = { shift: -10.5, rate: 1 }
const part = { from: 10.5, to: 22.5 }
const apart = (d: Fake, m: Fake) => Math.abs(m.at - (d.at * pair.rate + pair.shift))

describe('two videos as one', () => {
  it('come together within three seconds, however late hers starts, and stay together', () => {
    for (const startsAfter of [0, 120, 300, 600]) {
      const [d, m] = [fake('local', 26.5), fake('local', 12, { startsAfter })]
      const both = pairPlayer(d, m, pair, part)
      both.play()
      run(3, d, m)
      for (let i = 0; i < 20; i++) {
        run(0.2, d, m)
        expect(apart(d, m), `${startsAfter} ms late`).toBeLessThan(0.05)
      }
    }
  })

  it('stay together with a YouTube video that tells its time four times a second', () => {
    const [d, m] = [fake('youtube', 240, { tells: 250 }), fake('local', 12, { startsAfter: 200 })]
    const both = pairPlayer(d, m, pair, part)
    both.play()
    run(4, d, m)
    let worst = 0
    for (let i = 0; i < 25; i++) {
      run(0.2, d, m)
      worst = Math.max(worst, apart(d, m))
    }
    expect(worst).toBeLessThan(0.09)
  })

  it('hers waits while an advert plays or the demo loads, then they start together', () => {
    const [d, m] = [fake('youtube', 240, { startsAfter: 6000 }), fake('local', 12)]
    const both = pairPlayer(d, m, pair, part)
    both.play()
    run(5, d, m)
    expect([m.state, Math.round(m.at * 10)]).toEqual(['stopped', 0])
    run(4, d, m)
    expect(m.state).toBe('playing')
    expect(apart(d, m)).toBeLessThan(0.05)
  })

  it('never jumps a YouTube video that hasn’t been played yet, as that would start it by itself', () => {
    const [d, m] = [fake('youtube', 240), fake('local', 12)]
    const both = pairPlayer(d, m, pair, part, { joins: true })
    both.seek(12)
    run(1, d, m)
    expect([d.jumps, m.at, both.time()]).toEqual([0, 1.5, 12])
    both.play()
    run(2, d, m)
    expect([d.jumps, d.at > 13]).toEqual([1, true])
    expect(apart(d, m)).toBeLessThan(0.05)
  })

  it('stop at the end of her part, say so once, and Play starts it over', () => {
    const [d, m] = [fake('local', 26.5), fake('local', 12)]
    const both = pairPlayer(d, m, pair, part)
    const ended = vi.fn()
    both.onEnded = ended
    both.play()
    run(13, d, m)
    expect([d.state, m.state, both.playing(), ended.mock.calls.length]).toEqual(['stopped', 'stopped', false, 1])
    both.play()
    run(1, d, m)
    expect(d.at).toBeGreaterThan(11)
    expect(d.at).toBeLessThan(12)
  })

  it('her loop: a jump back brings both back, even when hers takes a moment to jump', () => {
    const [d, m] = [fake('local', 26.5), fake('local', 12, { jumpTakes: 250 })]
    const both = pairPlayer(d, m, pair, part)
    both.play()
    run(6, d, m)
    both.seek(12)
    run(3, d, m)
    expect(d.at).toBeGreaterThan(14)
    expect(apart(d, m)).toBeLessThan(0.05)
  })

  it('go at the speed she picks, also when hers was filmed at a slower one', () => {
    const slow = { shift: -14, rate: 4 / 3 }
    const [d, m] = [fake('local', 26.5), fake('local', 16)]
    const both = pairPlayer(d, m, slow, { from: 10.5, to: 22.5 })
    both.setRate(0.5)
    both.play()
    run(5, d, m)
    expect(d.at).toBeCloseTo(13, 0)
    expect(Math.abs(m.at - (d.at * slow.rate + slow.shift))).toBeLessThan(0.05)
    expect(m.rate()).toBeCloseTo(2 / 3, 1)
  })

  it('YouTube’s own buttons work on both: its play starts hers too, and its pause stops it', () => {
    const [d, m] = [fake('youtube', 240), fake('local', 12)]
    const both = pairPlayer(d, m, pair, part, { joins: true })
    both.seek(10.5)
    run(1, d, m)
    expect(m.state).toBe('stopped')
    d.play()
    run(3, d, m)
    expect([both.playing(), m.state]).toEqual([true, 'playing'])
    expect(apart(d, m)).toBeLessThan(0.05)
    d.pause()
    run(2, d, m)
    expect([both.playing(), m.state]).toEqual([false, 'stopped'])
    both.destroy()
  })
})
