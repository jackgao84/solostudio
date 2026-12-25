/**
 * Version 1.16, part 3: the microphone, the tones and where her singing is kept.
 *  - One file asks for the microphone on its own, and it always lets go: the iPad's orange dot must never
 *    stay on after she has left. (The camera pages ask for picture and sound together, as before.)
 *  - The tones she copies are the notes of the tune, in the octave a child sings, and they stop on time.
 *  - Her singing is kept like her clips: the newest 3 of each part, for each child.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { clipsOf, clipsToDelete, groupOf, KEEP_NEWEST } from '../../src/model/clips'
import { inHerOctave, TONE_HIGH, TONE_LOW } from '../../src/model/tunes-kept'
import { micResult } from '../../src/screens/grownups/mic-test'
import type { TuneNote } from '../../src/storage/schema'

const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]))

describe('the microphone', () => {
  it('is asked for in one place, and never with the voice processing that cuts holes in singing', () => {
    const asking = files('src').filter((f) => f.endsWith('.ts') && readFileSync(f, 'utf8').includes('getUserMedia'))
    expect(asking.sort()).toEqual(['src/media/ears.ts', 'src/screens/kid/record.ts', 'src/screens/kid/showtime.ts'])
    expect(readFileSync('src/media/ears.ts', 'utf8')).toContain('echoCancellation: false')
  })

  it('is never used for anything that could send her voice anywhere', () => {
    for (const f of files('src').filter((x) => /ears|tap\.worklet|take-store|studio|tune-finder|tune-worker/.test(x)))
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|RTCPeer|https?:\/\//)
  })
})

describe('the tones', () => {
  const at = (...semitones: number[]): TuneNote[] => semitones.map((s, i) => [i * 0.5, 0.5, s])
  it('stay where the tune is when a child can sing it there', () => {
    expect(inHerOctave(at(60, 64, 67))).toEqual(at(60, 64, 67))
    expect(inHerOctave([])).toEqual([])
  })

  it('move by whole octaves, all of them together, when a grown-up’s voice was lower or higher', () => {
    expect(inHerOctave(at(45, 48, 52))).toEqual(at(57, 60, 64))
    expect(inHerOctave(at(38, 40, 41))).toEqual(at(62, 64, 65))
    expect(inHerOctave(at(80, 81, 83))).toEqual(at(68, 69, 71))
    for (let s = 30; s < 100; s++) {
      const [[, , n]] = inHerOctave(at(s))
      expect(n % 12).toBe(s % 12)
      expect(n).toBeGreaterThanOrEqual(TONE_LOW)
      expect(n).toBeLessThan(TONE_HIGH)
    }
  })
})

describe('her singing is kept', () => {
  it('as the newest 3 of each part, for each child', () => {
    const takes = Array.from({ length: 5 }, (_, i) => ({ id: `t${i}`, group: groupOf('a'), createdAt: i, owner: 'p1' }))
    const other = { id: 'x', group: groupOf('b'), createdAt: 0, owner: 'p1' }
    const sister = { id: 'y', group: groupOf('a'), createdAt: 0, owner: 'p2' }
    expect(KEEP_NEWEST).toBe(3)
    expect(clipsToDelete(clipsOf([...takes, other, sister], 'p1'), groupOf('a')).map((t) => t.id)).toEqual(['t0', 't1'])
  })
})

describe('Test the microphone', () => {
  const heard = (voice: number, room: number, sung: number, all = 400) => Array.from({ length: all }, (_, i) => ({ at: i / 100, hz: i < sung ? 300 : 0, level: i < sung ? voice : room }))
  it('says plainly how well she is heard', () => {
    expect(micResult(heard(-25, -60, 200))).toBe('well')
    expect(micResult(heard(-48, -60, 200))).toBe('faint')
    expect(micResult(heard(-25, -60, 20))).toBe('nothing')
    expect(micResult([])).toBe('nothing')
  })
})
