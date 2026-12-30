/**
 * The loudness light while she records (version 1.20): it shows that the iPad hears her, against the room she is in,
 * and when to come closer. It is about the microphone, never about how she sings.
 */
import { describe, expect, it } from 'vitest'
import { gainOf } from '../../src/model/dsp'
import { BARS, loudLight } from '../../src/model/loud-light'

const RATE = 48_000
/** So many seconds of a hum this loud (dB), in the blocks the microphone gives. */
function hum(seconds: number, db: number): Float32Array[] {
  const top = gainOf(db) * Math.SQRT2
  return Array.from({ length: Math.round((seconds * RATE) / 1024) }, (_, b) => Float32Array.from({ length: 1024 }, (_x, i) => top * Math.sin((2 * Math.PI * 300 * (b * 1024 + i)) / RATE)))
}
function light(room: number) {
  const l = loudLight(RATE)
  for (const b of hum(1.2, room)) l.quiet(b)
  return l
}

describe('the light', () => {
  it('is out in a quiet room and well up when she sings, in a still room and in a noisy one', () => {
    for (const room of [-75, -55, -45]) {
      const l = light(room)
      for (const b of hum(1, room)) l.push(b, false)
      expect(l.bars(), `room ${room}`).toBe(0)
      for (const b of hum(1, room + 35)) l.push(b, false)
      expect(l.bars(), `singing, room ${room}`).toBeGreaterThanOrEqual(6)
      expect(l.bars()).toBeLessThanOrEqual(BARS)
    }
  })

  it('goes up at once and comes down softly', () => {
    const l = light(-60)
    for (const b of hum(0.1, -22)) l.push(b, false)
    const up = l.bars()
    expect(up).toBeGreaterThanOrEqual(6)
    for (const b of hum(0.15, -60)) l.push(b, false)
    expect(l.bars()).toBeGreaterThan(0)
    expect(l.bars()).toBeLessThanOrEqual(up)
    for (const b of hum(2.5, -60)) l.push(b, false)
    expect(l.bars()).toBe(0)
  })

  it('works when nothing was heard of the room first', () => {
    const l = loudLight(RATE)
    for (const b of hum(1, -20)) l.push(b, true)
    expect(l.bars()).toBeGreaterThanOrEqual(6)
    expect(l.far()).toBe(false)
  })
})

describe('come a bit closer', () => {
  it('only after some seconds of words that hardly reach the microphone', () => {
    const l = light(-60)
    for (const b of hum(3, -55)) l.push(b, true)
    expect(l.far()).toBe(false)
    for (const b of hum(4, -55)) l.push(b, true)
    expect(l.far()).toBe(true)
  })

  it('never while there are no words to sing', () => {
    const l = light(-60)
    for (const b of hum(20, -60)) l.push(b, false)
    expect(l.far()).toBe(false)
  })

  it('never when she is heard, even with rests between her lines', () => {
    const l = light(-60)
    for (let i = 0; i < 5; i++) {
      for (const b of hum(1.5, -28)) l.push(b, true)
      for (const b of hum(1.5, -60)) l.push(b, true)
    }
    expect(l.far()).toBe(false)
  })

  it('once in a go is enough', () => {
    const l = light(-60)
    for (const b of hum(8, -58)) l.push(b, true)
    expect(l.far()).toBe(true)
    for (const b of hum(20, -58)) l.push(b, true)
    expect(l.far()).toBe(false)
  })
})
