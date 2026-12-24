/**
 * Watching two videos along (version 1.15), with stand-ins for the videos and the tracker: a hiccup is no
 * reason to stop, an iPad that can't keep up is left in peace, and what one time through missed the next
 * one fills in.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BodyTracker, Seen } from '../../src/media/body-tracker'
import { watchAlong } from '../../src/media/watch-along'

const SEEN: Seen = { at: [], again: [] }

/** A video of 30 pictures a second, as far as watching along can tell. */
class Video {
  videoWidth = 640
  videoHeight = 480
  paused = false
  playbackRate = 1
  private waiting = new Map<number, (now: number, m: { mediaTime: number }) => void>()
  private id = 0
  requestVideoFrameCallback(cb: (now: number, m: { mediaTime: number }) => void): number {
    this.waiting.set(++this.id, cb)
    return this.id
  }
  cancelVideoFrameCallback(id: number): void {
    this.waiting.delete(id)
  }
  picture(mediaTime: number): void {
    const all = [...this.waiting.values()]
    this.waiting.clear()
    for (const cb of all) cb(0, { mediaTime })
  }
}

function setUp(answerMs: (at: number) => number) {
  const [demo, mine] = [new Video(), new Video()]
  const ends: string[] = []
  let now = 0
  let open = 0
  let most = 0
  const tracker: BodyTracker = {
    look: () => {
      most = Math.max(most, ++open)
      return new Promise((resolve) => setTimeout(() => (open--, resolve(SEEN)), answerMs(now)))
    },
    close: () => undefined,
  }
  const along = watchAlong(tracker, demo as unknown as HTMLVideoElement, mine as unknown as HTMLVideoElement, (why) => ends.push(why))
  /** Play both from `from` to `to` seconds. */
  const play = async (from: number, to: number) => {
    for (let t = from; t < to; t += 1 / 30) {
      now = t
      demo.picture(t)
      mine.picture(t + 0.004)
      await vi.advanceTimersByTimeAsync(1000 / 30 / demo.playbackRate)
    }
  }
  return { demo, mine, ends, along, play, most: () => most }
}

describe('watching along', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('looks at both ten times a second, with one picture of each on its way at most', async () => {
    const w = setUp(() => 40)
    await w.play(0, 10)
    const { demo, mine } = w.along.tracks()
    for (const t of [demo, mine]) {
      expect(t.looks.length).toBeGreaterThan(90)
      expect(t.looks.length).toBeLessThanOrEqual(101)
      expect(t.looks.every((l, i) => !i || l.t > t.looks[i - 1].t)).toBe(true)
    }
    expect(w.most()).toBe(2)
    expect(w.ends).toEqual([])
  })

  it('a slow moment is no reason to stop; an iPad that stays too slow is left in peace', async () => {
    const hiccup = setUp((t) => (t > 3 && t < 4.5 ? 400 : 40))
    await hiccup.play(0, 12)
    expect(hiccup.ends).toEqual([])
    expect(hiccup.along.tracks().mine.looks.at(-1)!.t).toBeGreaterThan(11.5)

    const slow = setUp(() => 260)
    await slow.play(0, 12)
    expect(slow.ends).toEqual(['busy'])
    expect(slow.along.tracks().mine.looks.at(-1)!.t).toBeLessThan(8)
  })

  it('at half speed there is twice the time for each', async () => {
    const w = setUp(() => 260)
    w.demo.playbackRate = w.mine.playbackRate = 0.5
    await w.play(0, 12)
    expect(w.ends).toEqual([])
    expect(w.along.tracks().demo.looks.length).toBeGreaterThan(75)
  })

  it('a second time through fills in what the first one missed', async () => {
    const w = setUp(() => 180)
    await w.play(0, 8)
    const first = w.along.tracks().demo.looks.length
    expect(first).toBeLessThan(50)
    await w.play(0.1, 8)
    expect(w.along.tracks().demo.looks.length).toBeGreaterThan(first * 1.3)
    expect(w.ends).toEqual([])
  })

  it('looks at nothing while they are paused, nor once it was stopped', async () => {
    const w = setUp(() => 40)
    w.demo.paused = w.mine.paused = true
    await w.play(0, 2)
    expect(w.along.tracks().demo.looks).toEqual([])
    w.demo.paused = w.mine.paused = false
    w.along.stop()
    await w.play(0, 2)
    expect(w.along.tracks().demo.looks).toEqual([])
  })
})
