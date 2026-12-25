/**
 * Version 1.16: a line's tune. What is promised, on made-up voices whose every note is known:
 *  - The notes are the ones sung, whatever the singer's own tuning, vibrato, slides and slips of the tracker.
 *  - A note it isn't sure of is said to be unsure, and a line with too many of those, or with a voice in it that is in
 *    none of its notes, is left without a tune: a wrong note here would tell her that a right one is wrong.
 *  - Rap and talk are never made into a tune she has to sing.
 *  - Every note belongs to one line, counted from its start, and what comes out can always be kept. The first note
 *    of the next part, sung a little early, is not the last line's, also when that part's lines aren't timed.
 *  - Two goes by a grown-up count only where they agree; the keys give what was tapped.
 */
import { describe, expect, it } from 'vitest'
import { hzOf } from '../../src/model/dsp'
import { hearAll, type Heard } from '../../src/model/pitch'
import { AGREE, agreed, dropNote, fromKeys, looksSung, LOW_VOICE, moveNote, notesByLine, ringOn, sameWords, tuneNotes, tunesOf, type LineSpan } from '../../src/model/tune'
import { cleanTune } from '../../src/model/tunes-kept'
import type { TuneNote } from '../../src/storage/schema'
import { KIDS, rng, speak, SR, voice } from '../fixtures/made-up-singer'
import { madeUpSong, RATE, type Song } from '../fixtures/made-up-song'

const HOP = 0.01
/** What the tracker would say for these notes: `bend` moves each reading (semitones), given the time into the note and its number. */
function heardOf(notes: readonly TuneNote[], seconds: number, bend: (t: number, i: number) => number = () => 0): Heard[] {
  return Array.from({ length: Math.round(seconds / HOP) }, (_, k) => {
    const at = k * HOP
    const i = notes.findIndex(([start, length]) => at >= start - 1e-9 && at < start + length - 1e-9)
    if (i < 0) return { at, hz: 0, level: -70 }
    return { at, hz: hzOf(notes[i][2] + bend(at - notes[i][0], i)), level: -20 }
  })
}
const semitonesOf = (notes: readonly TuneNote[]): number[] => notes.map((n) => n[2])
/** Notes one after another, half a second each, from `start`. */
const steps = (start: number, ...semitones: number[]): TuneNote[] => semitones.map((s, i) => [start + i * 0.5, 0.5, s])
const span = (id: string, from: number, to: number): LineSpan => ({ id, from, to })
/** How many of the boxes are over a note that was sung at that pitch. */
function rightBoxes(notes: readonly TuneNote[], truth: readonly TuneNote[]): number {
  return notes.filter(([start, length, semitone]) => {
    let on = 0
    for (const [s, l, m] of truth) if (m === semitone) on += Math.max(0, Math.min(start + length, s + l + 0.05) - Math.max(start, s - 0.05))
    return on >= length / 2
  }).length
}
const kept = new Map<string, Heard[]>()
const heardIn = (name: string, s: Song): Heard[] => {
  if (!kept.has(name)) kept.set(name, hearAll(s.voice, RATE, LOW_VOICE))
  return kept.get(name)!
}

describe('from a voice to notes', () => {
  it('gives the notes as they were sung, with their times', () => {
    const sung: TuneNote[] = [[0.5, 0.5, 60], [1, 0.3, 64], [1.6, 0.8, 62], [2.4, 0.4, 67]]
    const found = tuneNotes(heardOf(sung, 3.5), HOP)
    expect(semitonesOf(found)).toEqual([60, 64, 62, 67])
    found.forEach((n, i) => {
      expect(Math.abs(n[0] - sung[i][0])).toBeLessThan(0.03)
      expect(Math.abs(n[1] - sung[i][1])).toBeLessThan(0.05)
    })
  })

  it.each([-0.45, -0.3, 0.3, 0.45])('finds the singer’s own tuning first (%f of a semitone out)', (out) => {
    const sung = steps(0.2, 60, 64, 62, 67, 65, 62, 64, 60)
    expect(semitonesOf(tuneNotes(heardOf(sung, 5, () => out), HOP))).toEqual(semitonesOf(sung))
  })

  it('keeps a wide vibrato one note', () => {
    const wave = (t: number) => 0.7 * Math.sin(2 * Math.PI * 5.5 * t)
    expect(semitonesOf(tuneNotes(heardOf([[0.2, 1.5, 65], [1.7, 1.5, 62]], 3.5, wave), HOP))).toEqual([65, 62])
  })

  it('takes a slide up into a note as part of it, but a short note of its own as a note', () => {
    const up = (t: number) => (t < 0.12 ? -2 : 0)
    const slid = tuneNotes(heardOf([[0.2, 0.7, 65], [1.2, 0.7, 67]], 2.5, up), HOP)
    expect(semitonesOf(slid)).toEqual([65, 67])
    expect(slid[0][0]).toBeCloseTo(0.2, 1)
    expect(semitonesOf(tuneNotes(heardOf([[0.2, 0.5, 65], [0.7, 0.2, 67], [0.9, 0.5, 65]], 2), HOP))).toEqual([65, 67, 65])
    // Short, but not a slide up: it comes from above, or what follows is as short.
    expect(semitonesOf(tuneNotes(heardOf([[0.2, 0.14, 67], [0.34, 0.5, 65]], 2), HOP))).toEqual([67, 65])
    expect(semitonesOf(tuneNotes(heardOf([[0.2, 0.14, 64], [0.34, 0.15, 66], [0.49, 0.5, 64]], 2), HOP))).toEqual([64, 66, 64])
  })

  it('is not led astray by the tracker’s slips: an octave out, a wild reading, a hole', () => {
    const slips = (t: number, i: number) => (i === 1 && t > 0.2 && t < 0.3 ? 12 : i === 2 && t > 0.2 && t < 0.24 ? 5 : 0)
    const heard = heardOf(steps(0.2, 60, 64, 62, 65), 3, slips).map((h) => (h.at > 1.9 && h.at < 1.94 ? { ...h, hz: 0 } : h))
    expect(semitonesOf(tuneNotes(heard, HOP))).toEqual([60, 64, 62, 65])
  })

  it('puts back what the tracker heard whole octaves outside the voice', () => {
    const slips = (t: number, i: number) => (i === 2 && t > 0.1 && t < 0.25 ? -24 : i === 5 && t > 0.35 ? 24 : 0)
    const found = tuneNotes(heardOf(steps(0.2, 60, 64, 62, 65, 67, 65, 64, 60), 5, slips), HOP)
    expect(semitonesOf(found)).toEqual([60, 64, 62, 65, 67, 65, 64, 60])
    for (const [, length] of found) expect(length).toBeCloseTo(0.5, 1)
  })

  it('is not led astray by a broken reading', () => {
    const heard = heardOf(steps(0.2, 60, 64, 62, 65), 3)
    heard[5].level = NaN
    heard[100].level = NaN
    heard[101].hz = NaN
    expect(semitonesOf(tuneNotes(heard, HOP))).toEqual([60, 64, 62, 65])
  })

  it('hears a full low voice at its own height, though its second tone is far louder than its first', () => {
    const sung: TuneNote[] = [[0.3, 0.7, 45], [1, 0.7, 52], [1.7, 0.7, 48], [2.4, 0.7, 57]]
    let turn = 0
    const full = Float32Array.from({ length: 3.4 * RATE }, (_, i) => {
      const n = sung.find(([start, length]) => i / RATE >= start && i / RATE < start + length)
      if (!n) return 0
      turn += (2 * Math.PI * hzOf(n[2])) / RATE
      const soft = Math.min(1, (i / RATE - n[0]) / 0.03, (n[0] + n[1] - i / RATE) / 0.03)
      return 0.2 * soft * (0.22 * Math.sin(turn) + Math.sin(2 * turn) + 0.09 * Math.sin(3 * turn) + 0.3 * Math.sin(4 * turn))
    })
    expect(semitonesOf(tuneNotes(hearAll(full, RATE, LOW_VOICE), HOP))).toEqual([45, 52, 48, 57])
  })

  it('does not take what is left in the room for a note', () => {
    const heard = heardOf([[0.2, 0.6, 64], [0.8, 0.6, 60]], 2).map((h) => (h.at >= 0.8 ? { ...h, level: -52 } : h))
    expect(semitonesOf(tuneNotes(heard, HOP))).toEqual([64])
  })

  it('makes nothing of silence', () => {
    expect(tuneNotes([], HOP)).toEqual([])
    expect(tuneNotes(heardOf([], 2), HOP)).toEqual([])
    expect(tuneNotes(heardOf([[0, 0.01, 60]], 0.02), HOP)).toEqual([])
  })
})

describe('sung, or rapped', () => {
  it('tells singing from rap and talk', () => {
    const songs = [1, 2].map((seed) => ({ name: `song ${seed}`, song: madeUpSong(seed) }))
    const sung = songs.flatMap(({ name, song }) => song.lines.map((l) => looksSung(heardIn(name, song), l.from, l.to)))
    expect(sung.filter(Boolean).length).toBe(sung.length)
    let called = 0
    let all = 0
    for (const rate of [3.5, 5, 6]) {
      const r = rng(rate * 10)
      const heard = hearAll(voice(speak(r, { from: 0.2, to: 16, rate }), KIDS[0], r, 16.5).pcm, SR, LOW_VOICE)
      for (let from = 0.2; from + 4 <= 16.2; from += 4, all++) if (looksSung(heard, from, from + 4)) called++
    }
    expect(all).toBe(12)
    expect(called).toBeLessThanOrEqual(1)
  })

  it('says no where there is hardly a voice', () => {
    expect(looksSung(heardOf([[1, 0.2, 60]], 3), 0, 3)).toBe(false)
    expect(looksSung([], 0, 3)).toBe(false)
  })
})

describe('line by line', () => {
  const lines = [span('Line 1 of Verse 1', 1, 4), span('Line 2 of Verse 1', 4, 7)]
  it('counts each line from its own start', () => {
    const got = notesByLine([[1.2, 0.5, 60], [2, 1, 62], [4.1, 0.5, 64], [5, 1, 65]], lines)
    expect(got['Line 1 of Verse 1']).toEqual([[0.2, 0.5, 60], [1, 1, 62]])
    expect(got['Line 2 of Verse 1']).toEqual([[0.1, 0.5, 64], [1, 1, 65]])
  })

  it('gives a pick-up to the line it leads into', () => {
    const got = notesByLine([[1, 1, 60], [2, 1, 62], [3.7, 0.3, 64], [4, 1, 65]], lines)
    expect(semitonesOf(got['Line 1 of Verse 1'])).toEqual([60, 62])
    expect(got['Line 2 of Verse 1']).toEqual([[0, 0.3, 64], [0.3, 1, 65]])
  })

  it('says how long before its line a longer pick-up starts, so the tune is played in the right place', () => {
    const notes: TuneNote[] = [[0.6, 0.35, 62], [1, 0.4, 64], [1.45, 0.5, 62], [3.05, 0.45, 60], [3.55, 0.6, 62]]
    const found = tunesOf(heardOf(notes, 5), HOP, [span('a', 1, 3), span('b', 3, 5)])
    expect(found.a.early).toBeCloseTo(0.4, 1)
    expect(found.a.notes[0][0]).toBe(0)
    expect(found.b).not.toHaveProperty('early')
  })

  it('ends the last line where a part begins whose lines aren’t timed, and looks for nothing in that', () => {
    const notes: TuneNote[] = [[1, 0.4, 62], [1.5, 0.4, 66], [2, 0.6, 64], [3, 0.4, 67], [3.5, 0.4, 64], [4, 0.6, 66], [4.8, 0.4, 69], [5.3, 0.4, 67], [5.8, 0.8, 66]]
    const lines = [span('a', 1, 3), span('b', 3, 5)]
    const found = tunesOf(heardOf(notes, 8), HOP, [...lines, { ...span('next', 5, 7), edge: true }])
    expect(Object.keys(found)).toEqual(['a', 'b'])
    expect(semitonesOf(found.b.notes)).toEqual([67, 64, 66])
    expect(semitonesOf(tunesOf(heardOf(notes, 8), HOP, lines).b.notes)).toEqual([67, 64, 66, 69])
  })

  it('leaves the end of a line alone when the next one was tapped early', () => {
    const got = notesByLine([[1, 1, 60], [2, 1.85, 62], [4.2, 0.5, 64], [4.7, 1, 65]], lines)
    expect(semitonesOf(got['Line 1 of Verse 1'])).toEqual([60, 62])
    expect(semitonesOf(got['Line 2 of Verse 1'])).toEqual([64, 65])
  })

  it('takes the note near the tap, not a later one after a rest', () => {
    const got = notesByLine([[3.35, 0.84, 64], [4.25, 0.2, 60], [4.9, 1, 62]], lines)
    expect(semitonesOf(got['Line 1 of Verse 1'])).toEqual([64])
    expect(semitonesOf(got['Line 2 of Verse 1'])).toEqual([60, 62])
  })

  it('trims a note tapped a little late, and leaves the rest in time with the music', () => {
    const got = notesByLine([[0.9, 0.5, 60], [1.5, 0.5, 62]], lines)
    expect(got['Line 1 of Verse 1']).toEqual([[0, 0.4, 60], [0.5, 0.5, 62]])
  })

  it('cuts a note that one line ends on and the next begins on', () => {
    const got = notesByLine([[1, 1, 60], [2.5, 2, 64], [4.5, 1, 65]], lines)
    expect(got['Line 1 of Verse 1']).toEqual([[0, 1, 60], [1.5, 1.5, 64]])
    expect(got['Line 2 of Verse 1']).toEqual([[0, 0.5, 64], [0.5, 1, 65]])
  })

  it('cuts one held through three lines at each of them, in whatever order they are given', () => {
    const three = [...lines, span('Line 3 of Verse 1', 7, 10)]
    for (const given of [three, [...three].reverse()]) {
      const got = notesByLine([[2, 6, 60], [8, 1, 62]], given)
      expect(got).toEqual({ 'Line 1 of Verse 1': [[1, 2, 60]], 'Line 2 of Verse 1': [[0, 3, 60]], 'Line 3 of Verse 1': [[0, 1, 60], [1, 1, 62]] })
    }
  })

  it('keeps a short last note at the end of a part, and gives no note to two lines', () => {
    const last = [span('Line 1 of Verse 1', 1, 4), span('Line 1 of Chorus', 4.3, 7)]
    const got = notesByLine([[1, 2.5, 60], [3.8, 0.15, 62], [4.3, 1, 64]], [last[0]])
    expect(semitonesOf(got['Line 1 of Verse 1'])).toEqual([60, 62])
    const both = notesByLine([[1, 2, 60], [3.9, 0.35, 62], [4.3, 1, 64]], last)
    expect(semitonesOf([...both['Line 1 of Verse 1'], ...both['Line 1 of Chorus']])).toEqual([60, 62, 64])
  })

  it('always gives something that can be kept: in order, and never before the line', () => {
    const r = rng(5)
    for (let go = 0; go < 200; go++) {
      const notes: TuneNote[] = []
      for (let t = r.range(0, 1); t < 12; ) {
        const length = r.range(0.09, 1.2)
        notes.push([t, length, 55 + Math.floor(r() * 20)])
        t += length + (r() < 0.3 ? r.range(0, 0.8) : 0)
      }
      const taps = [1, 4, 7, 10].map((t) => t + r.range(-0.4, 0.4))
      const spans = taps.map((t, i) => span(`l${i}`, t, taps[i + 1] ?? 12))
      for (const got of Object.values(notesByLine(notes, spans))) if (got.length) expect(cleanTune({ by: 'voice', notes: got, at: 0, on: '' })?.notes).toEqual(got)
    }
  })

  it('gives nothing for a line where nothing was sung', () => {
    expect(notesByLine([[1, 1, 60]], lines)['Line 2 of Verse 1']).toEqual([])
    expect(notesByLine([], lines)).toEqual({ 'Line 1 of Verse 1': [], 'Line 2 of Verse 1': [] })
  })
})

describe('a whole song', () => {
  it('finds the tunes of made-up songs, whatever the singer’s tuning', () => {
    let offered = 0
    let boxes = 0
    let right = 0
    let clean = 0
    let marked = 0
    const songs = ([[1, 0], [2, 0.3], [3, -0.4]] as const).map(([seed, out]) => ({ name: `song ${seed} ${out}`, song: madeUpSong(seed, { out }) }))
    for (const { name, song } of songs) {
      const found = tunesOf(heardIn(name, song), HOP, song.lines)
      for (const l of song.lines) {
        const { notes, sung, unsure } = found[l.id]
        expect(sung, `${name}, ${l.id}`).toBe(true)
        if (!notes.length) continue
        const good = rightBoxes(notes, song.truth[l.id].map(([s, d, m]) => [s - l.from, d, m]))
        offered++
        boxes += notes.length
        marked += unsure.length
        right += good
        if (good === notes.length) clean++
      }
    }
    expect(offered).toBeGreaterThanOrEqual(15) // of 18
    expect(right / boxes).toBeGreaterThan(0.97)
    expect(clean / offered).toBeGreaterThan(0.85)
    expect(marked / boxes).toBeLessThan(0.05) // a grown-up has few to listen to
  })

  it('leaves rap out, and still reads the sung lines beside it', () => {
    const song = madeUpSong(4, { rapped: [1, 3] })
    const found = tunesOf(heardIn('rapped', song), HOP, song.lines)
    expect(song.lines.map((l) => found[l.id].sung)).toEqual([true, false, true, false, true, true])
    const offered = [0, 2, 4, 5].map((i) => song.lines[i]).filter((l) => found[l.id].notes.length)
    expect(offered.length).toBeGreaterThanOrEqual(3) // one has two unsure notes of seven, and is left without
    for (const l of offered) {
      const { notes } = found[l.id]
      expect(rightBoxes(notes, song.truth[l.id].map(([s, d, m]) => [s - l.from, d, m]))).toBeGreaterThanOrEqual(notes.length - 1)
    }
  })

  /** Four lines of eight notes; `bend` as in heardOf, by the number of the note. */
  const four = (bend: (i: number) => number): Record<string, ReturnType<typeof tunesOf>[string]> => {
    const notes = [0, 1, 2, 3].flatMap((l) => steps(1 + l * 5, 60, 64, 62, 65, 67, 65, 64, 62))
    const lines = [0, 1, 2, 3].map((l) => span(`Line ${l + 1}`, 1 + l * 5, 6 + l * 5))
    return tunesOf(heardOf(notes, 22, (_, i) => bend(i)), HOP, lines)
  }
  it('says which note it isn’t sure of', () => {
    const found = four((i) => (i === 10 ? 0.4 : 0))
    expect(found['Line 2'].unsure).toEqual([2])
    expect(found['Line 2'].notes).toHaveLength(8)
    expect([found['Line 1'], found['Line 3'], found['Line 4']].map((l) => l.unsure)).toEqual([[], [], []])
  })

  it('isn’t sure of a note outside the song’s scale, or one far from both its neighbours', () => {
    const outside = four((i) => (i === 10 ? 1 : 0))
    expect(outside['Line 2'].notes[2][2]).toBe(63)
    expect(outside['Line 2'].unsure).toEqual([2])
    const leap = four((i) => (i === 12 ? -12 : 0))
    expect(leap['Line 2'].notes[4][2]).toBe(55)
    expect(leap['Line 2'].unsure).toEqual([4])
  })

  it('isn’t sure of a note that wobbles too far, or is very short', () => {
    const wide = (t: number, i: number) => (i === 10 ? 1.1 * Math.sin(2 * Math.PI * 6 * t) : 0)
    const notes = [0, 1].flatMap((l) => steps(1 + l * 5, 60, 64, 62, 65, 67, 65, 64, 62))
    const lines = [span('Line 1', 1, 6), span('Line 2', 6, 11)]
    expect(tunesOf(heardOf(notes, 12, wide), HOP, lines)['Line 2']).toMatchObject({ unsure: [2] })
    const quick = notes.map(([start, length, m], i): TuneNote => (i === 11 ? [start, 0.11, m] : [start, length, m]))
    const found = tunesOf(heardOf(quick, 12), HOP, lines)['Line 2']
    expect(found.notes).toHaveLength(8)
    expect(found.unsure).toEqual([3])
  })

  it('has no doubts about a tune that uses all twelve notes', () => {
    const lines = [span('Line 1', 1, 6), span('Line 2', 6, 11)]
    const found = tunesOf(heardOf([...steps(1, 60, 61, 62, 63, 64, 65, 66, 67), ...steps(6, 71, 70, 69, 68, 67, 66, 65, 64)], 12), HOP, lines)
    expect([found['Line 1'], found['Line 2']].map((l) => [l.notes.length, l.unsure])).toEqual([[8, []], [8, []]])
  })

  it('isn’t sure whose note it is when the tap is between two that run on', () => {
    const heard = heardOf(steps(1, 60, 64, 62, 65, 67, 65, 64, 62, 60, 62, 64, 65, 67, 65, 64, 60), 10)
    const tapped = (at: number) => Object.values(tunesOf(heard, HOP, [span('Line 1', 1, at), span('Line 2', at, 9)])).map((l) => [l.notes.length, l.unsure])
    expect(tapped(5.2)).toEqual([[8, [7]], [8, [0]]])
    expect(tapped(4.97)).toEqual([[8, []], [8, []]])
  })

  it('offers nothing for a line where a voice is heard that is in none of its notes', () => {
    const notes = [0, 1].flatMap((l) => steps(1 + l * 5, 60, 64, 62, 65, 67, 65, 64, 62))
    const lines = [span('Line 1', 1, 6), span('Line 2', 6, 11)]
    const heard = (seconds: number) => heardOf(notes, 12).map((h, k) => (h.at >= 5.2 && h.at < 5.2 + seconds ? { ...h, hz: hzOf([56, 63, 58, 66, 61, 70][Math.floor(((k * HOP - 5.2) / 0.08) % 6)]), level: -20 } : h))
    expect(tunesOf(heard(0.1), HOP, lines)['Line 1'].notes).toHaveLength(8)
    expect(tunesOf(heard(0.5).map((h) => (h.at >= 5.2 && h.at < 5.7 ? { ...h, level: -45 } : h)), HOP, lines)['Line 1'].notes).toHaveLength(8) // only the room
    const found = tunesOf(heard(0.5), HOP, lines)
    expect(found['Line 1']).toEqual({ notes: [], sung: true, unsure: [] })
    expect(found['Line 2'].notes).toHaveLength(8)
  })

  it('leaves a line without a tune when too much of it is unsure', () => {
    const found = four((i) => ([8, 10, 13].includes(i) ? 0.4 : 0))
    expect(found['Line 2']).toEqual({ notes: [], sung: true, unsure: [] })
    expect(found['Line 1'].notes).toHaveLength(8)
  })

  it('is stricter with a voice that isn’t clear: then one unsure note is enough', () => {
    const found = four((i) => ([1, 8, 10, 13, 19].includes(i) ? 0.4 : 0))
    expect(['Line 1', 'Line 2', 'Line 3'].map((id) => found[id].notes.length)).toEqual([0, 0, 0])
    expect(found['Line 4'].notes).toHaveLength(8)
  })

  it('offers nothing for a line where the voice can’t be trusted, or isn’t there', () => {
    const lines = [span('Line 1', 1, 5), span('Line 2', 5, 9), span('Line 3', 9, 12)]
    const heard = heardOf([...steps(1, 60, 64, 62, 65), ...steps(5, 67, 65, 64, 60)], 12)
    const found = tunesOf(heard, HOP, lines, (l) => l.id !== 'Line 2')
    expect(found['Line 1'].notes).toHaveLength(4)
    expect(found['Line 2']).toEqual({ notes: [], sung: true, unsure: [] })
    expect(found['Line 3']).toEqual({ notes: [], sung: true, unsure: [] })
  })
})

describe('sung in twice by a grown-up', () => {
  const line: TuneNote[] = [[0.4, 0.5, 60], [0.9, 0.5, 64], [1.4, 0.25, 62], [1.8, 1, 67], [2.8, 0.6, 65]]
  /** The same line again: later, slower, by octaves. */
  const again = (notes: readonly TuneNote[], shift: number, slower: number, octave = 0): TuneNote[] => notes.map(([s, l, m]) => [s * slower + shift, l * slower, m + octave])

  it('counts when both goes are the same, from the first note on', () => {
    const got = agreed(line, line)
    expect(got.share).toBeCloseTo(1)
    expect(semitonesOf(got.notes)).toEqual([60, 64, 62, 67, 65])
    expect(got.notes[0][0]).toBe(0)
    expect(got.notes[3]).toEqual([1.4, 1, 67])
  })

  it.each([[1.3, 1, 0], [0.2, 1.25, 0], [0.7, 0.8, 0], [0, 1, 12], [0.5, 1.1, -12], [0.3, 1, 24]])('%f s later, %f times as slow, %i semitones away: still the same', (shift, slower, octave) => {
    const got = agreed(line, again(line, shift, slower, octave))
    expect(got.share).toBeGreaterThan(0.95)
    expect(semitonesOf(got.notes)).toEqual([60, 64, 62, 67, 65])
  })

  it('counts when the second go starts a semitone off, as people do, and keeps the first go’s notes', () => {
    for (const off of [1, -1, 11, 13, -13]) {
      const got = agreed(line, again(line, 0.4, 1.1, off))
      expect(got.share, `${off}`).toBeGreaterThan(0.95)
      expect(semitonesOf(got.notes)).toEqual([60, 64, 62, 67, 65])
    }
  })

  it('leaves out a note the two don’t agree on', () => {
    const other = again(line, 0.3, 1.1).map(([s, l, m], i): TuneNote => [s, l, i === 2 ? m + 1 : m])
    const got = agreed(line, other)
    expect(semitonesOf(got.notes)).toEqual([60, 64, 67, 65])
    expect(got.share).toBeGreaterThan(AGREE)
    expect(got.share).toBeLessThan(0.95)
  })

  it('does not count another tune, the same in another key, or one go only', () => {
    const other: TuneNote[] = [[0, 0.5, 67], [0.5, 0.5, 60], [1, 0.5, 65], [1.5, 0.8, 62], [2.4, 0.6, 69]]
    expect(agreed(line, other).share).toBeLessThan(AGREE)
    expect(agreed(line, again(line, 0, 1, 2)).share).toBeLessThan(AGREE)
    expect(agreed(line, again(line, 0, 1, 7)).share).toBeLessThan(AGREE)
    expect(agreed(line, [])).toEqual({ notes: [], share: 0 })
    expect(agreed([], line)).toEqual({ notes: [], share: 0 })
  })
})

describe('tapped on the keys', () => {
  const free = { seconds: null, withMusic: false }
  it('starts at the first key when there is no music', () => {
    expect(fromKeys([{ down: 100.2, up: 100.7, semitone: 60 }, { down: 100.9, up: 101.3, semitone: 64 }], free)).toEqual([[0, 0.5, 60], [0.7, 0.4, 64]])
  })

  it('stays in time with the music when there is some, and inside the line', () => {
    const taps = [{ down: -0.1, up: 0.4, semitone: 60 }, { down: 0.6, up: 1.1, semitone: 64 }, { down: 2.5, up: 4, semitone: 62 }, { down: 3.2, up: 3.6, semitone: 65 }]
    expect(fromKeys(taps, { seconds: 3, withMusic: true })).toEqual([[0, 0.4, 60], [0.6, 0.5, 64], [2.5, 0.5, 62]])
  })

  it('has one key at a time, in the order they went down, without the ones brushed by mistake', () => {
    const taps = [{ down: 1.5, up: 2, semitone: 64 }, { down: 1, up: 1.7, semitone: 60 }, { down: 1.2, up: 1.25, semitone: 61 }]
    expect(fromKeys(taps, free)).toEqual([[0, 0.5, 60], [0.5, 0.5, 64]])
    expect(fromKeys([{ down: 1, up: 1.05, semitone: 60 }], free)).toEqual([])
    expect(fromKeys([], free)).toEqual([])
  })

  it('a key only tapped rings on to the next one; a key held stays as it was held', () => {
    expect(ringOn([[0, 0.1, 60], [0.5, 0.1, 62], [2, 0.12, 64]])).toEqual([[0, 0.5, 60], [0.5, 0.6, 62], [2, 0.6, 64]])
    expect(ringOn([[0, 0.4, 60], [0.6, 0.3, 62]])).toEqual([[0, 0.4, 60], [0.6, 0.3, 62]])
    expect(ringOn([[0, 0.1, 60]])).toEqual([[0, 0.4, 60]])
    expect(ringOn([])).toEqual([])
  })

  it('brings a line tapped slowly down to the line’s own length, and leaves a shorter one', () => {
    const taps = [{ down: 5, up: 7, semitone: 60 }, { down: 7, up: 9, semitone: 64 }]
    expect(fromKeys(taps, { seconds: 2, withMusic: false })).toEqual([[0, 1, 60], [1, 1, 64]])
    expect(fromKeys(taps, { seconds: 8, withMusic: false })).toEqual([[0, 2, 60], [2, 2, 64]])
  })
})

describe('put right by hand', () => {
  const notes: TuneNote[] = [[0, 0.5, 60], [0.5, 0.5, 64], [1, 1, 62]]
  it('moves or drops one note, and leaves the others and what it was given alone', () => {
    const was = structuredClone(notes)
    expect(moveNote(notes, 1, -1)).toEqual([[0, 0.5, 60], [0.5, 0.5, 63], [1, 1, 62]])
    expect(dropNote(notes, 1)).toEqual([[0, 0.5, 60], [1, 1, 62]])
    expect(moveNote(notes, 7, 1)).toEqual(notes)
    expect(notes).toEqual(was)
  })

  it('knows the same words in another chorus', () => {
    expect(sameWords('Line 3 of the Chorus!', '  line 3, of the CHORUS ')).toBe(true)
    expect(sameWords('Line 3 of the Chorus', 'Line 2 of the Chorus')).toBe(false)
    expect(sameWords('Cafe\u0301', 'café')).toBe(true)
    expect(sameWords('...', '!')).toBe(false)
    expect(sameWords('', '')).toBe(false)
  })
})
