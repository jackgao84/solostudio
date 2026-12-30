/**
 * The one-button page (version 1.20): her whole song as one list of lines, where a go starts when she taps a line,
 * and which part a saved recording is put under in My clips.
 */
import { describe, expect, it } from 'vitest'
import { goFrom, LONGEST_GO, partSung, songLines } from '../../src/model/song-lines'
import type { Section } from '../../src/storage/schema'
import { lyricLine } from '../fixtures/placeholders'

const line = (id: string, n: number, time: number | null) => ({ id, lyric: lyricLine(n, 'Verse 1'), lang: 'en' as const, meaning: '', breaths: [], time })
const section = (id: string, start: number | null, end: number | null, times: (number | null)[]): Section => ({
  id,
  name: id,
  lines: times.map((t, i) => line(`${id}-${i + 1}`, i + 1, t)),
  track: { start, end },
  refs: {},
  createdAt: '2030-01-01T00:00:00.000Z',
})

describe('the whole song', () => {
  it('is every line, in the order it is sung, whatever order the parts were added in', () => {
    const s = songLines({ sections: [section('chorus', 20, 28, [20, 24]), section('verse', 8, 16, [8, 12])] })
    expect(s.lines.map((l) => l.id)).toEqual(['verse-1', 'verse-2', 'chorus-1', 'chorus-2'])
    expect(s.starts).toEqual([8, 12, 20, 24])
    expect(s.parts).toEqual(['verse', 'verse', 'chorus', 'chorus'])
  })

  it('ends a line with its own part, so its words don’t crawl through the music between two parts', () => {
    const s = songLines({ sections: [section('verse', 8, 16, [8, 12]), section('chorus', 40, 48, [40, 44])] })
    expect(s.ends).toEqual([12, 16, 44, 48])
  })

  it('shows a part with no place in the song yet at the end, and never lights it', () => {
    const s = songLines({ sections: [section('new', null, null, [null, null]), section('verse', 8, 16, [8, 12])] })
    expect(s.lines.map((l) => l.id)).toEqual(['verse-1', 'verse-2', 'new-1', 'new-2'])
    expect(s.starts).toEqual([8, 12])
  })

  it('has no times when nobody has set any, and nothing at all for a song with no words', () => {
    expect(songLines({ sections: [section('new', null, null, [null, null])] })).toMatchObject({ starts: null, ends: null })
    expect(songLines({ sections: [] })).toEqual({ lines: [], starts: null, ends: null, parts: [] })
  })
})

describe('a go', () => {
  it('starts a moment before the line she taps, never before the song', () => {
    expect(goFrom(12)).toBe(10.5)
    expect(goFrom(0.4)).toBe(0)
  })

  it('has no length to choose: only a limit far past any song, for the iPad’s sake', () => {
    expect(LONGEST_GO).toBeGreaterThanOrEqual(480)
  })
})

describe('where a saved go is put', () => {
  const d = { sections: [section('verse', 8, 28, []), section('chorus', 28, 48, []), section('new', null, null, [])] }

  it('is the part she sang, also when she stopped early or sang one line of it', () => {
    expect(partSung(d, 6, 28)).toBe('verse')
    expect(partSung(d, 6, 14)).toBe('verse')
    expect(partSung(d, 30, 36)).toBe('chorus')
    // From the very start of the song, with a long beginning.
    expect(partSung(d, 0, 27)).toBe('verse')
  })

  it('isn’t the next part for a second or two of it', () => {
    expect(partSung(d, 6, 30)).toBe('verse')
    expect(partSung(d, 26.5, 34)).toBe('chorus')
  })

  it('is the whole song when she sang more than one part, or none', () => {
    expect(partSung(d, 0, 48)).toBe('run')
    expect(partSung(d, 6, 40)).toBe('run')
    expect(partSung(d, 0, 5)).toBe('run')
    expect(partSung({ sections: [] }, 0, 60)).toBe('run')
  })
})
