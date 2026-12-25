/**
 * Version 1.16, part 2: a line's tune, kept.
 *  - A tune a grown-up has kept is there tomorrow: after loading, in a backup, in a song that is waiting, when
 *    the words are saved again unchanged, and when a line is tapped again. The save stays at version 7, and a
 *    save without tunes comes back exactly as it was.
 *  - A tune that makes no sense is dropped, never half used.
 *  - The chorus comes round again: a kept tune is kept for every line with the same words that has none of its
 *    own, and putting it right puts those right too.
 *  - Other music is noticed, so a grown-up can check the tunes still fit.
 *  - A chorus that ends its first and third line differently does so again when it comes back.
 *  - A comma put right in the words box never costs a tune; two lines never become the same line, and a line that
 *    comes twice keeps its own time and tune when others come and go around it.
 *  - Line times that are only spread evenly are known to be a guess, so no tune is cut at them.
 */
import { describe, expect, it } from 'vitest'
import { applySongText, fillWords, fitSection, lineUp, nudgeStart, onlyGuessed, parseSongText, rememberGuess, songText, spreadLines } from '../../src/model/setup'
import { addSong, pickSong } from '../../src/model/songs'
import { answerOthers, cleanTune, clearTune, keepTune, musicMoved, otherWords, takeMusicAsIs, tuneAt, tuneMusic, tuned } from '../../src/model/tunes-kept'
import { exportJson, parseImport } from '../../src/storage/backup'
import { normalize } from '../../src/storage/normalize'
import { CURRENT_SCHEMA_VERSION, defaultSave, type SaveData, type TuneNote } from '../../src/storage/schema'
import { lyricLine } from '../fixtures/placeholders'

const NOW = new Date('2031-03-03T10:00:00Z')
const NOTES: TuneNote[] = [
  [0, 0.5, 64],
  [0.5, 0.45, 66],
  [1.1, 0.9, 62],
]
const OTHER: TuneNote[] = [[0, 1, 60]]

/** Two verses and a chorus that comes twice, timed, with the first line of the first verse kept. */
function song(): SaveData {
  const d = defaultSave()
  const part = (name: string, words = name) => `[${name}]\n${lyricLine(1, words)}\n${lyricLine(2, words)}`
  d.sections = applySongText(d, parseSongText([part('Verse 1'), part('Chorus'), part('Verse 2'), part('Chorus 2', 'Chorus')].join('\n\n')).sections, NOW)
  d.sections.forEach((s, i) => {
    s.track = { start: i * 10, end: i * 10 + 10 }
    s.lines.forEach((l, k) => (l.time = i * 10 + k * 5))
  })
  d.track.standInYoutubeId = 'AAAAAAAAAAA'
  keepTune(d, d.sections[0].lines[0].id, 'keys', NOTES)
  return d
}
const kept = (d: SaveData) => d.sections.flatMap((s) => s.lines).filter((l) => l.tune).length

describe('a kept tune is still there', () => {
  it('after loading, in a backup, and in a song that is waiting', () => {
    const d = song()
    expect(kept(d)).toBe(1)
    expect(normalize(structuredClone(d))).toEqual(d)
    const back = parseImport(exportJson(d, NOW))
    expect(back.ok && back.data.sections[0].lines[0].tune).toEqual({ by: 'keys', notes: NOTES, at: 0, on: 'yt:AAAAAAAAAAA', words: lyricLine(1, 'Verse 1') })
    const other = addSong(d, 'Song B', NOW)
    pickSong(d, other.id, NOW)
    expect(kept(d)).toBe(0)
    const loaded = normalize(structuredClone(d))
    pickSong(loaded, 'song-1', NOW)
    expect(kept(loaded)).toBe(1)
  })

  it('when a grown-up saves the words again, as long as the line is still there', () => {
    const d = song()
    d.sections = applySongText(d, parseSongText(songText(d.sections)).sections, NOW)
    expect(kept(d)).toBe(1)
    d.sections = applySongText(d, parseSongText(songText(d.sections).replace(lyricLine(1, 'Verse 1'), lyricLine(9, 'Verse 1'))).sections, NOW)
    expect(kept(d)).toBe(0)
  })

  it('when only a comma, a capital or a space in its words was put right', () => {
    const d = song()
    const line = d.sections[0].lines[0]
    line.breaths = [1]
    for (const put of [(s: string) => s.replace(' ', ', '), (s: string) => s.toUpperCase(), (s: string) => `${s}!`]) {
      d.sections = applySongText(d, parseSongText(songText(d.sections).replace(d.sections[0].lines[0].lyric, put(d.sections[0].lines[0].lyric))).sections, NOW)
      expect(d.sections[0].lines[0]).toMatchObject({ id: line.id, time: line.time, breaths: [1], tune: { notes: NOTES } })
    }
    // Written as one word, there is no place left to breathe in it.
    d.sections = applySongText(d, parseSongText(songText(d.sections).replace(d.sections[0].lines[0].lyric, d.sections[0].lines[0].lyric.replaceAll(' ', ''))).sections, NOW)
    expect(d.sections[0].lines[0]).toMatchObject({ id: line.id, breaths: [], tune: { notes: NOTES } })
  })

  it('when a line is added above it, and never for two lines at once', () => {
    const d = song()
    const [a, b] = d.sections[0].lines
    const box = (...lyrics: string[]) => applySongText(d, [{ name: 'Verse 1', lines: lyrics.map((lyric) => ({ lyric, meaning: '' })) }], new Date('2031-03-04T10:00:00Z'))[0].lines
    expect(box('New words', a.lyric, b.lyric).map((l) => [l.id === a.id, l.id === b.id, !!l.tune])).toEqual([[false, false, false], [true, false, true], [false, true, false]])
    const twice = box(a.lyric, a.lyric)
    expect(twice.map((l) => !!l.tune)).toEqual([true, false])
    const swapped = box(b.lyric, b.lyric)
    expect(new Set(swapped.map((l) => l.id)).size).toBe(2)
  })

  it('when a line that comes twice has others put in or taken out around it: each keeps its own time and tune', () => {
    const [a, b, more] = [1, 2, 3].map((n) => lyricLine(n, 'Verse 1'))
    const part = (...lyrics: string[]) => {
      const d = defaultSave()
      d.sections = applySongText(d, [{ name: 'Verse 1', lines: lyrics.map((lyric) => ({ lyric, meaning: '' })) }], NOW)
      d.sections[0].lines.forEach((l, i) => (l.time = 2 + i))
      return d
    }
    const after = (d: SaveData, ...lyrics: string[]) => applySongText(d, [{ name: 'Verse 1', lines: lyrics.map((lyric) => ({ lyric, meaning: '' })) }], new Date('2031-03-04T10:00:00Z'))[0].lines
    const times = (lines: { time: number | null }[]) => lines.map((l) => l.time)
    const d = part(a, a, b)
    keepTune(d, d.sections[0].lines[0].id, 'keys', NOTES, 0, new Set([d.sections[0].lines[1].id]))
    keepTune(d, d.sections[0].lines[1].id, 'keys', OTHER)
    const added = after(d, more, a, a, b)
    expect(times(added)).toEqual([null, 2, 3, 4])
    expect(added.map((l) => l.tune?.notes)).toEqual([undefined, NOTES, OTHER, undefined])
    expect(times(after(part(a, b, a, b), more, more, a, b, a, b))).toEqual([null, null, 2, 3, 4, 5])
    expect(times(after(part(b, a, a, more), a, a, more))).toEqual([3, 4, 5])
    // A comma put right on one of them, and a line that was moved.
    expect(times(after(part(a, a, b), a, `${a}!`, b))).toEqual([2, 3, 4])
    expect(times(after(part(a, b, more), b, more, a))).toEqual([3, 4, 2])
  })

  it('when two parts have the same name: saved again, each is still itself', () => {
    const d = defaultSave()
    const box = [`[Chorus]\n${lyricLine(1, 'A')}`, `[Verse 1]\n${lyricLine(1, 'B')}`, `[Chorus]\n${lyricLine(2, 'A')}`].join('\n\n')
    d.sections = applySongText(d, parseSongText(box).sections, NOW)
    // In the save in any order: the box is written in the order of the song.
    d.sections.forEach((s, i) => (s.track = { start: i * 10, end: i * 10 + 10 }))
    d.sections.reverse()
    const was = new Map(d.sections.map((s) => [s.id, structuredClone(s)]))
    for (let i = 0; i < 3; i++) d.sections = applySongText(d, parseSongText(box).sections, NOW)
    expect(d.sections).toHaveLength(3)
    for (const s of d.sections) expect(s).toEqual(was.get(s.id))
  })

  it('when the line is tapped again: its notes count from where it was when it was kept', () => {
    const d = song()
    const line = d.sections[1].lines[0]
    keepTune(d, line.id, 'keys', NOTES)
    line.time = 10.4
    expect(line.tune).toMatchObject({ at: 10, notes: NOTES })
  })

  it('and moves with the whole song when it is lined up with other music', () => {
    const d = song()
    const line = d.sections[1].lines[0]
    keepTune(d, line.id, 'keys', NOTES)
    lineUp(d, 3, 60)
    expect(line.time).toBe(13)
    expect(line.tune!.at).toBe(13)
  })

  it('without the save changing its version, or a save without tunes changing at all', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(7)
    const d = song()
    for (const s of d.sections) for (const l of s.lines) delete l.tune
    const again = normalize(structuredClone(d))
    expect(again).toEqual(d)
    expect(JSON.stringify(again)).not.toContain('tune')
  })
})

describe('a tune that makes no sense', () => {
  it('is dropped whole', () => {
    const good = { by: 'voice', notes: NOTES, at: 3, on: 'x' }
    expect(cleanTune(good)).toEqual(good)
    expect(cleanTune({ ...good, at: 'soon' })).toEqual({ ...good, at: null })
    for (const bad of [
      null,
      7,
      { ...good, by: 'guessing' },
      { ...good, notes: [] },
      { ...good, notes: 'la' },
      { ...good, notes: [[0, 0.5]] },
      { ...good, notes: [[0, 0, 60]] },
      { ...good, notes: [[-1, 0.5, 60]] },
      { ...good, notes: [[0, 0.5, 60.5]] },
      { ...good, notes: [[0, 0.5, 300]] },
      { ...good, notes: [[0, Number.NaN, 60]] },
      { ...good, notes: [[2, 0.5, 60], [1, 0.5, 60]] },
      { ...good, notes: Array.from({ length: 500 }, (_, i) => [i, 0.5, 60]) },
    ])
      expect(cleanTune(bad), JSON.stringify(bad)?.slice(0, 60)).toBeNull()
    const d = song()
    ;(d.sections[0].lines[0] as { tune?: unknown }).tune = { ...good, by: 'guessing' }
    expect(kept(normalize(structuredClone(d)))).toBe(0)
  })
})

describe('the same words again', () => {
  it('a kept chorus is kept for the next chorus, and says which', () => {
    const d = song()
    const [first, second] = [d.sections[1], d.sections[3]]
    expect(keepTune(d, first.lines[0].id, 'keys', NOTES)).toEqual(['Chorus 2'])
    expect(second.lines[0].tune).toMatchObject({ notes: NOTES, at: 30 })
    expect(second.lines[1].tune).toBeUndefined()
    // Its own copy, not the same one.
    second.lines[0].tune!.notes[0][2] = 1
    expect(first.lines[0].tune!.notes[0][2]).toBe(64)
  })

  it('putting it right puts the copies right, but never a line that was given its own', () => {
    const d = song()
    const [a, b] = [d.sections[1].lines[0], d.sections[3].lines[0]]
    keepTune(d, a.id, 'keys', NOTES)
    keepTune(d, a.id, 'keys', OTHER)
    expect(b.tune!.notes).toEqual(OTHER)
    keepTune(d, b.id, 'keys', NOTES)
    // Keeping it for the second one also puts the first right, as they were the same until then.
    expect(a.tune!.notes).toEqual(NOTES)
    a.tune!.notes = OTHER
    expect(keepTune(d, b.id, 'keys', [[0, 2, 70]])).toEqual([])
    expect(a.tune!.notes).toEqual(OTHER)
  })

  it('is never copied over a line that has a tune of its own on the way', () => {
    const d = song()
    const part = d.sections[1]
    part.lines[1].lyric = part.lines[0].lyric
    const own = new Set(part.lines.map((l) => l.id))
    // The part is kept line by line: the last one's tune must not end up on the first.
    keepTune(d, part.lines[0].id, 'voice', NOTES, 0, own)
    keepTune(d, part.lines[1].id, 'voice', OTHER, 0, own)
    expect(part.lines.map((l) => l.tune!.notes)).toEqual([NOTES, OTHER])
    // Also when the first one had the same tune until now.
    keepTune(d, part.lines[1].id, 'voice', NOTES, 0, own)
    keepTune(d, part.lines[1].id, 'voice', OTHER, 0, own)
    expect(part.lines.map((l) => l.tune!.notes)).toEqual([NOTES, OTHER])
  })

  it('a chorus with a first and a second ending keeps both, here and when it comes back', () => {
    const d = song()
    const [one, two] = [d.sections[1], d.sections[3]]
    for (const s of [one, two]) s.lines[1].lyric = s.lines[0].lyric
    /** As the page does: a line of this part that has a tune, or one on the way, has its own. */
    const keep = (line: number, notes: TuneNote[], onTheWay: number[] = []) => {
      const own = new Set(one.lines.filter((l, i) => i === line || l.tune || onTheWay.includes(i)).map((l) => l.id))
      keepTune(d, one.lines[line].id, 'keys', notes, 0, new Set([...own, ...answerOthers(d, one.lines[line].id, own)]))
    }
    const tunes = () => [...one.lines, ...two.lines].map((l) => l.tune?.notes)
    keep(0, NOTES, [1])
    expect(tunes()).toEqual([NOTES, undefined, NOTES, undefined])
    // With nothing on the way, every line with the words gets it.
    for (const l of [...one.lines, ...two.lines]) delete l.tune
    keep(0, NOTES)
    expect(tunes()).toEqual([NOTES, NOTES, NOTES, NOTES])
    keep(1, OTHER)
    expect(tunes()).toEqual([NOTES, OTHER, NOTES, OTHER])
    // Put right later, only its partner follows.
    keep(0, [[0, 2, 70]])
    expect(tunes()).toEqual([[[0, 2, 70]], OTHER, [[0, 2, 70]], OTHER])
    // A part that has the words another number of times: nobody can say which is which, so it is as for any same words.
    two.lines[1].lyric = lyricLine(8, 'Chorus')
    expect(answerOthers(d, one.lines[1].id, new Set(one.lines.map((l) => l.id)))).toEqual([])
  })

  it('knows when a line has been given other words since', () => {
    const d = song()
    const line = d.sections[0].lines[0]
    line.lyric = `${line.lyric.toUpperCase()}!`
    expect(otherWords(line)).toBe(false)
    line.lyric = lyricLine(7, 'Verse 1')
    expect(otherWords(line)).toBe(true)
    keepTune(d, line.id, 'keys', NOTES)
    expect(otherWords(line)).toBe(false)
    expect(otherWords(d.sections[0].lines[1])).toBe(false)
  })

  it('sits in the music where its first note does, when that comes before the line’s own start', () => {
    const d = song()
    const [a, b] = [d.sections[1].lines[0], d.sections[3].lines[0]]
    keepTune(d, a.id, 'voice', NOTES, 0.3)
    expect([a.tune!.at, b.tune!.at]).toEqual([9.7, 29.7])
    d.sections[0].lines[0].time = 0.1
    keepTune(d, d.sections[0].lines[0].id, 'voice', NOTES, 0.3)
    expect(d.sections[0].lines[0].tune!.at).toBe(0)
  })

  it('clearing one clears its copies too, and says where', () => {
    const d = song()
    keepTune(d, d.sections[1].lines[0].id, 'keys', NOTES)
    expect(clearTune(d, d.sections[3].lines[0].id)).toEqual(['Chorus'])
    expect(clearTune(d, d.sections[3].lines[0].id)).toEqual([])
    expect(d.sections[1].lines[0].tune).toBeUndefined()
    expect(d.sections[3].lines[0].tune).toBeUndefined()
    expect(kept(d)).toBe(1)
  })
})

describe('which music it was', () => {
  it('is a video, or a file by its name and length, so the same file loaded again is the same music', () => {
    const d = song()
    expect(tuneMusic(d)).toBe('yt:AAAAAAAAAAA')
    d.track = { ...d.track, mediaId: 'track-1', fileName: 'song.m4a', duration: 181.234 }
    expect(tuneMusic(d)).toBe('file:song.m4a:181')
    d.track.mediaId = 'track-2'
    expect(tuneMusic(d)).toBe('file:song.m4a:181')
  })

  it('is noticed when it changes, until a grown-up says the tunes still fit', () => {
    const d = song()
    expect(musicMoved(d)).toBe(false)
    d.track.standInYoutubeId = 'BBBBBBBBBBB'
    expect(musicMoved(d)).toBe(true)
    takeMusicAsIs(d)
    expect(musicMoved(d)).toBe(false)
    expect(kept(d)).toBe(1)
    expect(musicMoved(defaultSave())).toBe(false)
  })

  it('a tune is played where it was heard; in other music, where its line is now', () => {
    const d = song()
    const line = d.sections[1].lines[0]
    keepTune(d, line.id, 'voice', NOTES, 0.3)
    line.time = 12
    // The same music, tapped along again: the notes were counted from the old place.
    expect(tuneAt(d, line)).toBe(9.7)
    d.track.standInYoutubeId = 'BBBBBBBBBBB'
    expect(tuneAt(d, line)).toBe(12)
    line.time = 10.1
    expect(tuneAt(d, line)).toBe(9.7)
    line.time = 12
    takeMusicAsIs(d)
    expect(line.tune).toMatchObject({ at: 12, on: 'yt:BBBBBBBBBBB' })
    expect(tuneAt(d, d.sections[1].lines[1])).toBe(15)
  })

  it('one from the keys, or sung in, was never heard in the music: it goes with its line', () => {
    const d = song()
    const line = d.sections[1].lines[0]
    for (const by of ['keys', 'sung'] as const) {
      line.time = 10
      keepTune(d, line.id, by, NOTES)
      line.time = 11.3
      expect(tuneAt(d, line)).toBe(11.3)
    }
  })

  it('says which of a part’s lines have a tune', () => {
    const d = song()
    expect(tuned(d.sections[0]).map((l) => l.id)).toEqual([d.sections[0].lines[0].id])
    expect(tuned(d.sections[1])).toEqual([])
  })
})

describe('line times that are only a guess', () => {
  const part = (n: number, start: number, end: number): SaveData['sections'][number] => ({
    id: 's', name: 'Part', refs: {}, createdAt: '', track: { start, end },
    lines: Array.from({ length: n }, (_, i) => ({ id: `l${i}`, lyric: lyricLine(i + 1, 'Part'), lang: 'en', meaning: '', breaths: [], time: null })),
  })
  const at = (n: number, start: number, end: number, times: number[], guessed?: boolean) => {
    const s = part(n, start, end)
    s.lines.forEach((l, i) => (l.time = times[i]))
    if (guessed !== undefined) s.guessed = guessed
    return s
  }

  it('the app writes it down when it spreads them, and keeps that through a nudge and a reload', () => {
    const s = part(4, 2, 10)
    fitSection(s)
    expect(s.lines.map((l) => l.time)).toEqual([2, 4, 6, 8])
    expect(s.guessed).toBe(true)
    s.track = { start: 2.2, end: 10.3 }
    fitSection(s)
    expect(s.lines.map((l) => l.time)).toEqual([2.2, 4, 6, 8])
    expect(onlyGuessed(s)).toBe(true)
    const d = defaultSave()
    d.sections = [s]
    expect(normalize(structuredClone(d)).sections[0].guessed).toBe(true)
  })

  it('tapped along they are not, even if they come out evenly; moved far away they are again', () => {
    const s = at(4, 2, 10, [2, 4, 6, 8], false)
    expect(onlyGuessed(s)).toBe(false)
    s.track = { start: 2.3, end: 10 }
    fitSection(s)
    expect(onlyGuessed(s)).toBe(false)
    s.track = { start: 40, end: 48 }
    fitSection(s)
    expect(onlyGuessed(s)).toBe(true)
  })

  it('an older save doesn’t say: evenly apart is a guess, whatever was nudged since; a singer’s own lines are not', () => {
    for (const n of [2, 3, 4, 6, 9]) {
      const even = spreadLines(n, { start: 3.1, end: 21.4 })
      expect(onlyGuessed(at(n, 3.1, 21.4, even)), `${n} lines`).toBe(true)
      if (n > 2) expect(onlyGuessed(at(n, 3.3, 21.4, [3.3, ...even.slice(1)])), `${n} lines, a later start`).toBe(true)
      if (n > 3) expect(onlyGuessed(at(n, 3.1, 21.7, even)), `${n} lines, a later end`).toBe(true)
    }
    expect(onlyGuessed(at(4, 2, 10, [2.1, 3.8, 5.9, 8.2]))).toBe(false)
    expect(onlyGuessed(at(2, 2, 10, [2, 5.4]))).toBe(false)
    // Evenly apart, but not spread through the part: a steady song, tapped or timed.
    expect(onlyGuessed(at(4, 2, 10, [2.4, 4, 5.6, 7.2]))).toBe(false)
    expect(onlyGuessed(at(4, 2, 9, [2.4, 4, 5.6, 7.2]))).toBe(false)
    expect(onlyGuessed(at(1, 2, 10, [2]))).toBe(false)
    expect(onlyGuessed(part(4, 2, 10))).toBe(false)
  })

  it('nor by half a second at either end, which is one tap in Set up', () => {
    for (const n of [3, 4, 6]) {
      const parts = [0, 1, 2].map((i) => part(n, 2 + i * 9, 11 + i * 9))
      for (const s of parts) spreadLines(n, { start: s.track.start!, end: s.track.end! }).forEach((t, i) => (s.lines[i].time = t))
      for (const by of [-0.5, -0.1, 0.1, 0.5]) {
        const now = structuredClone(parts)
        nudgeStart(now.map((s) => s.track), 1, by, 29).forEach((m, i) => {
          now[i].track = m
          fitSection(now[i])
        })
        expect(now.map(onlyGuessed), `${n} lines, the second part ${by} s`).toEqual([true, true, true])
      }
    }
  })

  it('an older save’s guess is written down before the first change by hand, so half a tap-along doesn’t hide it', () => {
    const s = at(4, 2, 10, [2, 4, 6, 8])
    rememberGuess(s)
    s.lines[0].time = 2.1
    s.lines[1].time = 3.7
    expect(onlyGuessed(s)).toBe(true)
    const tapped = at(4, 2, 10, [2.1, 3.8, 5.9, 8.2])
    rememberGuess(tapped)
    expect(tapped.guessed).toBeUndefined()
    // The same when a line is taken out in the words box.
    const d = defaultSave()
    d.sections = [at(4, 2, 10, [2, 4, 6, 8])]
    d.sections = applySongText(d, [{ name: 'Part', lines: [0, 2, 3].map((i) => ({ lyric: d.sections[0].lines[i].lyric, meaning: '' })) }], NOW)
    expect(d.sections[0].lines.map((l) => l.time)).toEqual([2, 6, 8])
    expect(onlyGuessed(d.sections[0])).toBe(true)
  })

  it('times that came with the words are not a guess', () => {
    const d = defaultSave()
    const line = (text: string, t: number | null) => ({ text, at: t })
    fillWords(d, [
      { name: 'Verse 1', start: 2, end: 10, lines: [line('One', 2), line('Two', 4), line('Three', 6), line('Four', 8)] },
      { name: 'Chorus', start: 10, end: 20, lines: [line('Five', null)] },
    ], NOW)
    expect(d.sections.map((s) => s.guessed)).toEqual([false, undefined])
    expect(onlyGuessed(d.sections[0])).toBe(false)
  })
})
