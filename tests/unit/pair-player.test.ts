/**
 * Two videos as one (version 1.14), with players that behave as badly as real ones: slow to start, an
 * advert first, jumps that take a moment, speed changes that cost time (150 ms in WebKit), and a video
 * that has ended starting over when it is told to play. Time here is counted by hand, a sixtieth at a time.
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
  /** Its clock tells the time from before a jump until this moment. */
  staleUntil: number
  jumps: number
  speedChanges: number
  muted: boolean
}

function fake(kind: Player['kind'], length: number, opts: { startsAfter?: number; jumpTakes?: number; tells?: number; saysLate?: number } = {}): Fake {
  let rate = 1
  let told = 0
  let toldAt = -Infinity
  const p: Fake = {
    kind,
    at: 0,
    state: 'stopped',
    holdUntil: 0,
    staleUntil: 0,
    jumps: 0,
    speedChanges: 0,
    muted: false,
    ready: Promise.resolve(),
    play: () => {
      if (p.state === 'playing') return
      p.state = 'playing'
      if (p.at >= length) p.at = 0
      p.holdUntil = clock + (opts.startsAfter ?? 0)
    },
    pause: () => (p.state = 'stopped'),
    seek: (t) => {
      p.at = t
      p.jumps++
      p.staleUntil = clock + (opts.saysLate ?? 0)
      toldAt = -Infinity
      if (p.state === 'playing') p.holdUntil = clock + (opts.jumpTakes ?? 0)
    },
    time: () => {
      // YouTube tells its time only a few times a second, and the old one for a moment after a jump.
      if (clock < p.staleUntil) return told
      if (clock - toldAt >= (opts.tells ?? 0)) {
        told = p.at
        toldAt = clock
      }
      return told
    },
    setRate: (r) => {
      if (r !== rate) {
        p.speedChanges++
        if (p.state === 'playing') p.holdUntil = Math.max(p.holdUntil, clock + 150)
      }
      return (rate = r)
    },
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
    for (const p of players) if (p.state === 'playing' && clock >= p.holdUntil) {
      p.at = Math.min(p.duration()!, p.at + p.rate() / 60)
      if (p.at >= p.duration()!) {
        p.state = 'stopped'
        p.onEnded?.()
      }
    }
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
  it('come together within two seconds, however late hers starts, and stay together', () => {
    for (const startsAfter of [0, 120, 300, 600]) {
      const [d, m] = [fake('local', 26.5), fake('local', 12, { startsAfter })]
      const both = pairPlayer(d, m, pair, part)
      both.play()
      run(2, d, m)
      for (let i = 0; i < 20; i++) {
        run(0.2, d, m)
        expect(apart(d, m), `${startsAfter} ms late`).toBeLessThan(0.07)
      }
      expect([m.jumps < 4, m.speedChanges], 'with a jump or two, never by changing speed').toEqual([true, 0])
    }
  })

  it('when jumps are slow, it learns how slow, and does not jump about for ever', () => {
    const [d, m] = [fake('local', 60), fake('local', 45, { startsAfter: 300, jumpTakes: 350 })]
    const both = pairPlayer(d, m, pair, { from: 10.5, to: 55 })
    both.play()
    run(6, d, m)
    const before = m.jumps
    run(20, d, m)
    expect(m.jumps - before).toBeLessThanOrEqual(1)
    expect(apart(d, m)).toBeLessThan(0.1)
  })

  it('at the end of her clip it stays at its last moment, and never starts over', () => {
    // Hers is a little behind as her clip runs out: a jump past its end would end it, and play would restart it.
    for (const startsAfter of [0, 200, 450]) {
      const [d, m] = [fake('local', 26.5), fake('local', 3, { startsAfter, jumpTakes: 300 })]
      const both = pairPlayer(d, m, pair, { from: 10.5, to: 13.5 })
      both.play()
      let most = 0
      for (let i = 0; i < 25; i++) {
        run(0.2, d, m)
        expect(m.at, `${startsAfter} ms late`).toBeGreaterThanOrEqual(most - 0.3)
        most = Math.max(most, m.at)
      }
      expect(both.playing()).toBe(false)
    }
  })

  it('her video’s own pause button stops both, and so does an iPad that pauses it', () => {
    const [d, m] = [fake('local', 26.5), fake('local', 12)]
    const both = pairPlayer(d, m, pair, part)
    const said: boolean[] = []
    both.onChange = (on) => said.push(on)
    both.play()
    run(2, d, m)
    m.pause()
    run(0.5, d, m)
    expect([d.state, m.state, both.playing(), said]).toEqual(['stopped', 'stopped', false, [true, false]])
  })

  it('an advert after the jump to her part isn’t taken for her stopping it', () => {
    const d = fake('youtube', 240, { tells: 250 })
    const m = fake('local', 12)
    const both = pairPlayer(d, m, pair, part)
    both.seek(part.from)
    // YouTube says where it is, then says it isn't playing for as long as the advert lasts.
    both.play()
    run(0.5, d, m)
    d.state = 'stopped'
    d.at = part.from
    run(4, d, m)
    expect(both.playing()).toBe(true)
    d.state = 'playing'
    run(3, d, m)
    expect([both.playing(), m.state]).toEqual([true, 'playing'])
    expect(apart(d, m)).toBeLessThan(0.09)
  })

  it('a loop to the very end goes round: the end is said, and starting again works from there', () => {
    const [d, m] = [fake('youtube', 240, { tells: 250 }), fake('local', 12)]
    const both = pairPlayer(d, m, pair, part)
    both.onEnded = () => {
      both.seek(20)
      both.play()
    }
    both.play()
    run(20, d, m)
    // One more time round: hers waits for the dance to get going, then plays the rest of it in time.
    let together = 0
    for (let i = 0; i < 14; i++) {
      run(0.2, d, m)
      expect(both.playing()).toBe(true)
      expect(d.at).toBeGreaterThanOrEqual(20)
      if (m.state === 'playing' && apart(d, m) < 0.09) together++
    }
    expect(together).toBeGreaterThan(7)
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
    expect(apart(d, m)).toBeLessThan(0.07)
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
    expect(apart(d, m)).toBeLessThan(0.07)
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

  it('Play starts it over with YouTube too, which says the old time for a moment after a jump', () => {
    const [d, m] = [fake('youtube', 60, { tells: 250, saysLate: 700 }), fake('local', 12)]
    const both = pairPlayer(d, m, pair, part)
    both.play()
    run(14, d, m)
    expect(both.playing()).toBe(false)
    for (let again = 0; again < 2; again++) {
      both.play()
      run(3, d, m)
      expect(both.playing()).toBe(true)
      expect(d.at).toBeLessThan(14)
      expect(apart(d, m)).toBeLessThan(0.12)
      run(11, d, m)
      expect(both.playing()).toBe(false)
    }
  })

  it('her loop: a jump back brings both back, even when hers takes a moment to jump', () => {
    const [d, m] = [fake('local', 26.5), fake('local', 12, { jumpTakes: 250 })]
    const both = pairPlayer(d, m, pair, part)
    both.play()
    run(6, d, m)
    both.seek(12)
    run(3, d, m)
    expect(d.at).toBeGreaterThan(14)
    expect(apart(d, m)).toBeLessThan(0.07)
  })

  it('stay together in her loop however often it goes round, and a nudge still counts', () => {
    const [d, m] = [fake('local', 26.5), fake('local', 12, { startsAfter: 150 })]
    const both = pairPlayer(d, m, pair, part)
    both.play()
    for (let round = 0; round < 12; round++) {
      both.seek(12)
      run(5, d, m)
      expect(apart(d, m), `round ${round + 1}`).toBeLessThan(0.07)
    }
    const nudged = { ...pair, shift: pair.shift + 0.1 }
    both.setPair(nudged, part)
    run(2, d, m)
    expect(Math.abs(m.at - (d.at + nudged.shift))).toBeLessThan(0.07)
  })

  it('on an iPad where a jump takes half a second, it learns that instead of jumping for ever', () => {
    for (const [jumpTakes, rate] of [[550, 1], [350, 4 / 3]]) {
      const p = { shift: -10.5 * rate, rate }
      const [d, m] = [fake('local', 60), fake('local', 60, { startsAfter: 700, jumpTakes })]
      const both = pairPlayer(d, m, p, { from: 10.5, to: 40 })
      both.play()
      run(8, d, m)
      const jumps = m.jumps
      run(10, d, m)
      expect(m.jumps - jumps, `${jumpTakes} ms`).toBeLessThanOrEqual(1)
      expect(Math.abs(m.at - (d.at * p.rate + p.shift)), `${jumpTakes} ms`).toBeLessThan(0.12)
    }
  })

  it('go at the speed she picks, also when hers was filmed at a slower one', () => {
    const slow = { shift: -14, rate: 4 / 3 }
    const [d, m] = [fake('local', 26.5), fake('local', 16)]
    const both = pairPlayer(d, m, slow, { from: 10.5, to: 22.5 })
    both.setRate(0.5)
    both.play()
    run(5, d, m)
    expect(d.at).toBeCloseTo(13, 0)
    expect(Math.abs(m.at - (d.at * slow.rate + slow.shift))).toBeLessThan(0.07)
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
    expect(apart(d, m)).toBeLessThan(0.07)
    d.pause()
    run(2, d, m)
    expect([both.playing(), m.state]).toEqual([false, 'stopped'])
    both.destroy()
  })
})
