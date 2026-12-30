/**
 * Hear the singer (version 1.20): which singer she hears, the moment of her song for a moment of that video (so the
 * right words light up, or none), and where one part of the song starts on it.
 */
import { describe, expect, it } from 'vitest'
import { singer, singerFrom, songMoment } from '../../src/model/sing-with'
import { defaultSave, type Reference, type SaveData, type Section } from '../../src/storage/schema'

const section = (id: string, start: number | null, end: number | null): Section => ({ id, name: id, lines: [], track: { start, end }, refs: {}, createdAt: '2030-01-01T00:00:00.000Z' })

/** Two parts of a karaoke video for her music, 10 to 18 and 18 to 26 seconds. */
function song(): SaveData {
  const d = defaultSave()
  d.sections = [section('s1', 10, 18), section('s2', 18, 26)]
  d.track = { mediaId: null, fileName: '', duration: null, standInYoutubeId: d.refs.find((r) => r.role === 'karaoke')!.youtubeId }
  return d
}
const ref = (d: SaveData, id: string): Reference => d.refs.find((r) => r.id === id)!

describe('who she hears', () => {
  it('is her track with the singer turned up when there is a guide file for it', () => {
    const d = song()
    d.track.mediaId = 'track-1'
    d.guide = { ...d.guide, mediaId: 'guide-1', kind: 'mix', mixId: 'mix-1', forTrack: 'track-1' }
    expect(singer(d)).toEqual({ kind: 'track' })
  })

  it('is a video with the singer, before one with another use', () => {
    expect(singer(song())).toMatchObject({ kind: 'video', ref: { id: 'ref-listen' } })
  })

  it('is one with her parts marked before one without, so the words can light up', () => {
    const d = song()
    d.sections[0].refs['ref-original'] = { start: 40, end: 48 }
    expect(singer(d)).toMatchObject({ kind: 'video', ref: { id: 'ref-original' } })
  })

  it('is nobody when no video has the singer in it: the karaoke never stands in', () => {
    const d = song()
    d.refs = d.refs.filter((r) => r.role === 'karaoke')
    expect(singer(d)).toBeNull()
  })
})

describe('the moment of her song', () => {
  it('is worked out from her part’s own place on the video', () => {
    const d = song()
    d.sections[1].refs['ref-listen'] = { start: 30, end: 38 }
    expect(songMoment(d, ref(d, 'ref-listen'), 30)).toBeCloseTo(18, 5)
    expect(songMoment(d, ref(d, 'ref-listen'), 34)).toBeCloseTo(22, 5)
  })

  it('isn’t known between the marked parts, nor on a video nobody has marked: no line pretends to be sung', () => {
    const d = song()
    expect(songMoment(d, ref(d, 'ref-listen'), 12)).toBeNull()
    d.sections[1].refs['ref-listen'] = { start: 30, end: 38 }
    expect(songMoment(d, ref(d, 'ref-listen'), 5)).toBeNull()
    expect(songMoment(d, ref(d, 'ref-listen'), 50)).toBeNull()
  })

  it('is the same moment when that video is her music', () => {
    const d = song()
    d.track.standInYoutubeId = ref(d, 'ref-original').youtubeId
    expect(songMoment(d, ref(d, 'ref-original'), 12.5)).toBe(12.5)
  })
})

describe('where a part starts', () => {
  it('is its own place on what she hears, with a moment of music before it', () => {
    const d = song()
    d.sections[1].refs['ref-listen'] = { start: 30, end: 38 }
    expect(singerFrom(d, { kind: 'video', ref: ref(d, 'ref-listen') }, 's2')).toBe(28)
    expect(singerFrom(d, { kind: 'track' }, 's2')).toBe(16)
  })

  it('is the top of the song for the whole of it, for a part that is gone, and for one that isn’t marked', () => {
    const d = song()
    const who = { kind: 'video', ref: ref(d, 'ref-listen') } as const
    for (const id of [null, 'gone', 's1']) expect(singerFrom(d, who, id)).toBe(0)
  })
})
