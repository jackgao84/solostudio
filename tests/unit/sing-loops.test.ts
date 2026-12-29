/**
 * Singing in steps (version 1.18): the steps of a part, the loops she makes from its lines, which of her loops
 * belong to which part, and what she sings along with. Nothing new is kept in the save: a loop is one of her
 * parts, as the practice room has made them since version 1.3.
 */
import { describe, expect, it } from 'vitest'
import { LOOP_LEAD, linesIn, loopOfLines, loopsFor, loopName, musicSource, nextLoop, singWith, singSteps, whenSung } from '../../src/model/sing-loops'
import { defaultSave, type MyPart, type SaveData, type Section } from '../../src/storage/schema'
import { lyricLine } from '../fixtures/placeholders'

const line = (n: number, time: number | null) => ({ id: `l${n}`, lyric: lyricLine(n, 'Verse 1'), lang: 'en' as const, meaning: '', breaths: [], time })
const section = (id: string, start: number | null, end: number | null, lines = [1, 2, 3, 4].map((n) => line(n, start == null ? null : start + (n - 1) * 2))): Section => ({
  id,
  name: id === 's1' ? 'Verse 1' : 'Chorus',
  lines,
  track: { start, end },
  refs: {},
  createdAt: '2030-01-01T00:00:00.000Z',
})
const loop = (id: string, source: string, from: number, to: number): MyPart => ({ id, name: id, source, from, to, done: [], createdAt: '2030-01-01T00:00:00.000Z' })

function song(): SaveData {
  const d = defaultSave()
  d.sections = [section('s1', 10, 18), section('s2', 18, 26)]
  d.track = { mediaId: null, fileName: '', duration: null, standInYoutubeId: d.refs.find((r) => r.role === 'karaoke')!.youtubeId }
  return d
}

describe('the steps of a part', () => {
  it('are always the same three, in order', () => {
    expect(singSteps(section('s1', 10, 18)).map((s) => [s.id, s.to])).toEqual([
      ['along', '/sing/s1/along'],
      ['loops', '/sing/s1/loops'],
      ['all', '/sing/s1/record'],
    ])
  })

  it('begin with the tune when a grown-up has kept one for a line', () => {
    const s = section('s1', 10, 18)
    s.lines[1].tune = { by: 'keys', notes: [[0, 1, 62]], at: 12, on: 'x' }
    expect(singSteps(s).map((x) => [x.id, x.to])).toEqual([
      ['tune', '/sing/s1'],
      ['along', '/sing/s1/along'],
      ['loops', '/sing/s1/loops'],
      ['all', '/sing/s1/record'],
    ])
  })
})

describe('a loop from her lines', () => {
  const starts = [10, 12, 14, 16]

  it('goes from the first line to where the line after the last one starts', () => {
    expect(loopOfLines(starts, 18, 1, 2)).toEqual({ from: 12, to: 16 })
    expect(loopOfLines(starts, 18, 0, 3)).toEqual({ from: 10, to: 18 })
  })

  it('can be one line, and can be tapped from the end', () => {
    expect(loopOfLines(starts, 18, 1, 1)).toEqual({ from: 12, to: 14 })
    expect(loopOfLines(starts, 18, 2, 1)).toEqual({ from: 12, to: 16 })
  })

  it('is never shorter than a second', () => {
    expect(loopOfLines([10, 10.4, 14], 18, 0, 0)).toEqual({ from: 10, to: 11 })
  })

  it('knows its lines again, also after a nudge at either end', () => {
    expect(linesIn(starts, { from: 12, to: 16 })).toEqual([1, 2])
    expect(linesIn(starts, { from: 11.8, to: 16.2 })).toEqual([1, 2])
    expect(linesIn(starts, { from: 12.2, to: 15.8 })).toEqual([1, 2])
    expect(linesIn(starts, { from: 12, to: 14 })).toEqual([1])
    expect(linesIn(null, { from: 12, to: 14 })).toEqual([])
  })

  it('is named by its lines, so she never has to type', () => {
    expect(loopName('Verse 1', [1])).toBe('Verse 1, line 2')
    expect(loopName('Verse 1', [1, 2, 3])).toBe('Verse 1, lines 2 to 4')
    expect(loopName('A very long name for a part of a song', [1, 2, 3])!.length).toBeLessThanOrEqual(40)
    expect(loopName('A very long name for a part of a song', [1, 2, 3])).toMatch(/lines 2 to 4$/)
    expect(loopName('Verse 1', [])).toBeNull()
  })

  it('is sung with a moment of music before it, never from before the start', () => {
    expect(whenSung({ from: 12, to: 16 })).toEqual({ from: 12 - LOOP_LEAD, to: 16 })
    expect(whenSung({ from: 0.5, to: 3 })).toEqual({ from: 0, to: 3 })
    expect(LOOP_LEAD).toBeGreaterThanOrEqual(1)
    expect(LOOP_LEAD).toBeLessThanOrEqual(2)
  })

  it('is recorded for two minutes at most, as a whole part is', () => {
    expect(whenSung({ from: 11.5, to: 400 })).toEqual({ from: 10, to: 130 })
    expect(whenSung({ from: 11.5, to: 100 })).toEqual({ from: 10, to: 100 })
  })
})

describe('which loops belong to a part', () => {
  it('are the ones on her music whose middle is in it, in the order they are sung', () => {
    const d = song()
    const music = musicSource(d)
    expect(music).toBe('ref-karaoke')
    d.parts = [loop('b', music, 14, 17), loop('a', music, 9.8, 12), loop('other video', 'ref-mirrored', 12, 14), loop('next part', music, 17.5, 22)]
    expect(loopsFor(d, d.sections[0]).map((p) => p.id)).toEqual(['a', 'b'])
    expect(loopsFor(d, d.sections[1]).map((p) => p.id)).toEqual(['next part'])
  })

  it('are the ones in no other part when this one has no place yet', () => {
    const d = song()
    d.sections.push(section('s3', null, null, []))
    d.parts = [loop('in s1', 'ref-karaoke', 12, 14), loop('elsewhere', 'ref-karaoke', 40, 44)]
    expect(loopsFor(d, d.sections[2]).map((p) => p.id)).toEqual(['elsewhere'])
  })

  it('follow her music: her track as a file has its own', () => {
    const d = song()
    d.track.mediaId = 'track-1'
    expect(musicSource(d)).toBe('track')
    d.track = { mediaId: null, fileName: '', duration: null, standInYoutubeId: 'xxxxxxxxxxx' }
    expect(musicSource(d)).toBe('track')
  })

  it('go round: after the last comes the first, and one by itself has no next', () => {
    const all = ['a', 'b', 'c'].map((id, i) => loop(id, 'track', i * 4, i * 4 + 3))
    expect(nextLoop(all, 'a')!.id).toBe('b')
    expect(nextLoop(all, 'c')!.id).toBe('a')
    expect(nextLoop([all[0]], 'a')).toBeNull()
  })
})

describe('what she sings along with', () => {
  it('is her track with the singer in it when there is a guide file', () => {
    const d = song()
    d.track.mediaId = 'track-1'
    d.guide = { ...d.guide, mediaId: 'guide-1', kind: 'mix', mixId: 'mix-1', forTrack: 'track-1' }
    expect(singWith(d, d.sections[0])).toMatchObject({ kind: 'track', singer: true })
  })

  it('is a video with the singer, in its place and in time when it is marked', () => {
    const d = song()
    d.sections[0].refs['ref-listen'] = { start: 30, end: 38 }
    expect(singWith(d, d.sections[0])).toMatchObject({ kind: 'video', ref: { id: 'ref-listen' }, from: 28, to: 38, inTime: true })
  })

  it('is that same video, in time, when her music is a video with the singer', () => {
    const d = song()
    d.track.standInYoutubeId = d.refs.find((r) => r.role === 'original')!.youtubeId
    expect(singWith(d, d.sections[0])).toMatchObject({ kind: 'video', ref: { id: 'ref-original' }, from: 8, to: 18, inTime: true })
  })

  it('is a video with the singer from near her part when nobody has marked it, and it says so', () => {
    const d = song()
    const w = singWith(d, d.sections[1])
    expect(w).toMatchObject({ kind: 'video', ref: { id: 'ref-listen' }, to: null, inTime: false })
    expect((w as { from: number }).from).toBeGreaterThan(8)
    expect((w as { from: number }).from).toBeLessThanOrEqual(16)
  })

  it('is her own music when there is no video with the singer, and nothing when there is no music', () => {
    const d = song()
    d.refs = d.refs.filter((r) => r.role === 'karaoke')
    expect(singWith(d, d.sections[0])).toMatchObject({ kind: 'track', singer: false })
    d.track.standInYoutubeId = ''
    expect(singWith(d, d.sections[0])).toBeNull()
  })
})
