/**
 * Where the song was at each moment of a recording (version 1.20), so the words follow her when she hears it back:
 * also at 75% speed, and when a video waited half way.
 */
import { describe, expect, it } from 'vitest'
import { Went } from '../../src/model/went'

describe('where the song was', () => {
  it('follows the song at any speed', () => {
    const w = new Went()
    for (let at = 0; at <= 10; at += 0.05) w.add(at, 30 + at * 0.75)
    expect(w.when(0)).toBeCloseTo(30, 2)
    expect(w.when(4)).toBeCloseTo(33, 2)
    expect(w.when(4.123)).toBeCloseTo(33.09, 2)
  })

  it('waits where the video waited, and goes on with it', () => {
    const w = new Went()
    for (let at = 0; at <= 2; at += 0.05) w.add(at, at)
    for (let at = 2; at <= 5; at += 0.05) w.add(at, 2)
    for (let at = 5; at <= 8; at += 0.05) w.add(at, at - 3)
    expect(w.when(1)).toBeCloseTo(1, 1)
    expect(w.when(3.5)).toBeCloseTo(2, 1)
    expect(w.when(7)).toBeCloseTo(4, 1)
  })

  it('goes on at the song’s own speed after the last look, for her last note', () => {
    const w = new Went()
    for (let at = 0; at <= 4; at += 0.05) w.add(at, 10 + at)
    expect(w.when(4.6)).toBeCloseTo(14.6, 1)
    expect(new Went().when(3)).toBe(3)
  })

  it('keeps few enough places for a whole song', () => {
    const w = new Went()
    for (let i = 0; i < 600 * 60; i++) w.add(i / 60, i / 60)
    expect(w.size).toBeLessThanOrEqual(3001)
  })
})
