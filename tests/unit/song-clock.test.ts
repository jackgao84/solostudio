/**
 * Version 1.19: YouTube's clock while it shows an ad. What the player says here is what real YouTube said on
 * the live site (2026-12-30): "not started" for the whole ad, with the ad's own clock running from 0, then
 * "loading" and "playing" at the place in the song it was sent to.
 */
import { describe, expect, it } from 'vitest'
import { SongClock } from '../../src/model/song-clock'

const [NOT_STARTED, PLAYING, PAUSED, LOADING] = [-1, 1, 2, 3]
/** The ad's clock, looked at five times a second. */
const watch = (c: SongClock, from: number, to: number) => {
  const times: number[] = []
  for (let t = from; t <= to; t = Math.round((t + 0.2) * 100) / 100) times.push(c.read(t))
  return times
}

describe('the song’s clock during an ad', () => {
  it('holds still at the place it was sent to, however long the ad runs, and says an ad is on', () => {
    const c = new SongClock()
    c.seek(20)
    for (const s of [NOT_STARTED, LOADING, NOT_STARTED]) c.to(s, 20)
    expect(c.read(20)).toBe(20)
    expect(c.ad).toBe(false)
    expect(new Set(watch(c, 0, 30))).toEqual(new Set([20]))
    expect(c.ad).toBe(true)
    c.to(LOADING, 20)
    expect(c.ad).toBe(false)
    c.to(PLAYING, 20.07)
    expect(c.read(20.5)).toBe(20.5)
  })

  it('a slow connection is not an ad', () => {
    const c = new SongClock()
    c.seek(20)
    c.to(NOT_STARTED, 0)
    // Its clock stands still, then jumps to where it was sent.
    for (const t of [0, 0, 0, 20, 20, 20, 20]) expect(c.read(t)).toBe(20)
    expect(c.ad).toBe(false)
  })

  it('finding its place near the start of the video is not an ad', () => {
    const c = new SongClock()
    c.seek(0.6)
    c.to(NOT_STARTED, 0)
    for (const t of [0, 0, 0.6, 0.6, 0.6]) expect(c.read(t)).toBe(0.6)
    expect(c.ad).toBe(false)
  })

  it('a paused ad is still an ad, and a jump asked for during it counts from then on', () => {
    const c = new SongClock()
    c.seek(20)
    c.to(NOT_STARTED, 20)
    watch(c, 0, 3)
    for (let i = 0; i < 10; i++) c.read(3)
    expect(c.ad).toBe(true)
    c.seek(40)
    expect(c.read(3.2)).toBe(40)
    c.to(PLAYING, 40.09)
    expect(c.read(40.3)).toBe(40.3)
    expect(c.ad).toBe(false)
  })

  it('an ad in the middle holds the last moment of the song', () => {
    const c = new SongClock()
    c.to(PLAYING, 0)
    for (const t of [58, 59, 60]) expect(c.read(t)).toBe(t)
    c.to(NOT_STARTED, 60)
    expect(new Set(watch(c, 0, 6))).toEqual(new Set([60]))
    expect(c.ad).toBe(true)
  })

  it('without an ad it is YouTube’s own clock: playing, paused, and where a video starts', () => {
    const c = new SongClock(12)
    expect(c.read(0)).toBe(12)
    c.to(PLAYING, 12)
    expect(c.read(13.4)).toBe(13.4)
    c.to(PAUSED, 14)
    expect(c.read(14)).toBe(14)
    expect(c.ad).toBe(false)
  })
})
