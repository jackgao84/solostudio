/**
 * A song that sets itself up (version 1.11): its words looked up with their times, split into sections
 * that are named and marked by themselves, and the karaoke video as its music. One tap then lines the
 * words up with that music. Placeholders only: no real words are ever in the repo.
 */
import { describe, expect, it, vi } from 'vitest'
import { WAIT_MS, bestWords, findWords, parseWords, sectionsFromWords, songNameFrom, wordsUrl } from '../../src/model/find-words'
import { currentProject, setSongVideos, startSong } from '../../src/model/song-setup'
import { fillWords, hasMusic, lineUp, needsLineUp, setupUsable, stepsDone, useKaraoke } from '../../src/model/setup'
import { normalize as normalizeSave } from '../../src/storage/normalize'
import { defaultSave } from '../../src/storage/schema'
import { WHOLE_SONG, foundWords, type Block } from '../fixtures/found-words'
import { lyricLine } from '../fixtures/placeholders'

const NOW = new Date('2031-03-03T10:00:00Z')
const ok = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) })
const song = (blocks: Block[] = WHOLE_SONG, opts = {}) => parseWords([foundWords(blocks, opts)])[0]
const names = (blocks: Block[], opts = {}) => sectionsFromWords(song(blocks, opts)).map((s) => s.name)
const KARAOKE = 'KARAOKEKARA'

/** A new song as New song makes it, with a karaoke video and these words. */
function newSong(blocks: Block[] = WHOLE_SONG) {
  const d = defaultSave()
  startSong(d, 'Test Song', { karaoke: KARAOKE, mirrored: 'MIRRORMIRRO' }, NOW)
  fillWords(d, sectionsFromWords(song(blocks)), NOW)
  useKaraoke(d)
  return d
}

describe('looking the words up', () => {
  it('sends the song and singer as typed, and nothing else', async () => {
    const asked: string[] = []
    const r = await findWords('  Test Song   Test Singer ', (u) => {
      asked.push(u)
      return ok([foundWords(WHOLE_SONG)])
    })
    expect(asked).toEqual([wordsUrl('Test Song Test Singer')])
    const u = new URL(asked[0])
    expect(u.origin + u.pathname).toBe('https://lrclib.net/api/search')
    expect([...u.searchParams.entries()]).toEqual([['q', 'Test Song Test Singer']])
    expect(r.error).toBeNull()
    expect(r.versions).toHaveLength(1)
  })

  it('says when it can’t, and nothing found is not an error', async () => {
    expect(await findWords('Test Song', () => Promise.reject(new TypeError('offline')))).toEqual({ versions: [], error: 'offline' })
    expect(await findWords('Test Song', () => Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve(null) }))).toEqual({ versions: [], error: 'other' })
    expect(await findWords('Test Song', () => ok([]))).toEqual({ versions: [], error: null })
    expect(await findWords('  ', () => ok([foundWords(WHOLE_SONG)]))).toEqual({ versions: [], error: null })
    expect(parseWords({ nonsense: true })).toEqual([])
  })

  it('never keeps a new song waiting: with no answer in time, it goes on without the words', async () => {
    vi.useFakeTimers()
    try {
      const r = findWords('Test Song', () => new Promise(() => undefined))
      await vi.advanceTimersByTimeAsync(WAIT_MS)
      expect(await r).toEqual({ versions: [], error: 'other' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('puts the best version first: timed, by that singer, not a remix, readable; the same words once', () => {
    const list = parseWords([
      foundWords(WHOLE_SONG, { id: 1, instrumental: true }),
      foundWords(WHOLE_SONG, { id: 2, title: 'Test Song (Sped Up Remix)' }),
      foundWords(WHOLE_SONG.slice(0, 5), { id: 3, timed: false }),
      foundWords(WHOLE_SONG.slice(0, 3), { id: 4, singer: 'Somebody Else' }),
      foundWords(WHOLE_SONG, { id: 5 }),
      foundWords(WHOLE_SONG, { id: 6 }),
    ])
    const best = bestWords(list, 'Test Song Test Singer')
    expect(best[0].id).toBe('5')
    expect(best.map((v) => v.id)).not.toContain('6')
    expect(best.map((v) => v.id)).not.toContain('1')
    expect(best.length).toBeGreaterThan(1)
  })
})

describe('sections by themselves', () => {
  it('names a whole song: verses, pre-chorus, chorus, dance break, bridge', () => {
    const s = sectionsFromWords(song())
    expect(s.map((x) => x.name)).toEqual(['Verse 1', 'Pre-chorus', 'Chorus', 'Verse 2', 'Pre-chorus 2', 'Chorus 2', 'Dance break', 'Bridge', 'Chorus 3'])
    expect(s.map((x) => x.lines.length)).toEqual([4, 2, 4, 4, 2, 4, 0, 4, 4])
    expect(s[0].lines[1]).toEqual({ text: lyricLine(2, 'Verse 1'), at: 14 })
  })

  it('marks each one from just before its first words to where the next begins, the last to the end', () => {
    const s = sectionsFromWords(song())
    expect(s[0].start).toBeCloseTo(9.8, 5)
    expect(s[1].start).toBeCloseTo(25.8, 5)
    expect(s[6].start).toBeCloseTo(90, 5)
    for (let i = 0; i + 1 < s.length; i++) expect(s[i].end, s[i].name).toBe(s[i + 1].start)
    expect(s.at(-1)!.end).toBe(140)
  })

  it('a long opening is an Intro with no words, and a long ending an Outro', () => {
    const later = WHOLE_SONG.map((b) => ({ ...b, at: b.at + 10, quiet: b.quiet == null ? undefined : b.quiet + 10 }))
    expect(names(later)[0]).toBe('Intro')
    expect(names(WHOLE_SONG, { length: 170 }).at(-1)).toBe('Outro')
  })

  it('splits by the quiet gaps when the words come in one block, and never leaves a name twice', () => {
    const v = song()
    const one = parseWords([{ ...foundWords(WHOLE_SONG), plainLyrics: v.lines.map((l) => l.text).join('\n') }])[0]
    const s = sectionsFromWords(one)
    expect(s.length).toBeGreaterThan(1)
    expect(s.flatMap((x) => x.lines)).toHaveLength(28)
    for (const list of [s, sectionsFromWords(v)]) expect(new Set(list.map((x) => x.name.toLowerCase())).size).toBe(list.length)
  })

  it('words with no times still make named sections, for a tap as each starts', () => {
    const s = sectionsFromWords(song(WHOLE_SONG, { timed: false }))
    expect(s.map((x) => x.name)).toEqual(['Verse 1', 'Pre-chorus', 'Chorus', 'Verse 2', 'Pre-chorus 2', 'Chorus 2', 'Bridge', 'Chorus 3'])
    expect(s.every((x) => x.start === null && x.end === null)).toBe(true)
  })

  it('joins scraps too short to practise to the part they belong to', () => {
    const scraps: Block[] = [
      { of: 'Verse 1', lines: 4, at: 5 },
      { of: 'Chorus', lines: 4, at: 21 },
      { of: 'Shout', lines: 1, at: 37, every: 2 },
      { of: 'Verse 2', lines: 4, at: 40 },
      { of: 'Chorus', lines: 4, at: 56 },
    ]
    expect(names(scraps, { length: 74 })).toEqual(['Verse 1', 'Chorus', 'Verse 2', 'Chorus 2'])
  })
})

describe('the song set up by itself', () => {
  it('has its music, words and starts without a file, a paste or a tap', () => {
    const d = newSong()
    expect(d.track).toMatchObject({ mediaId: null, standInYoutubeId: KARAOKE, playAlong: true })
    expect(hasMusic(d.track)).toBe(true)
    expect(setupUsable(d)).toBe(true)
    expect(stepsDone(d)).toEqual(expect.arrayContaining(['track', 'lines', 'starts', 'timing']))
    expect(d.sections[0].lines[1]).toMatchObject({ lyric: lyricLine(2, 'Verse 1'), time: 14, meaning: '' })
    // She can practise, and what is left is the one tap that lines the words up.
    expect(currentProject(d, '2031-03-03')).toMatchObject({ next: 'lineUp', ready: true })
  })

  it('one tap moves every section and line together', () => {
    const d = newSong()
    expect(needsLineUp(d)).toBe(true)
    lineUp(d, 13.5, 150)
    expect(needsLineUp(d)).toBe(false)
    expect(d.sections[0].lines[0].time).toBeCloseTo(13.5, 5)
    expect(d.sections[0].track.start).toBeCloseTo(13.3, 5)
    expect(d.sections[1].track.start).toBeCloseTo(29.3, 5)
    expect(d.sections.at(-1)!.track.end).toBe(150)
    // Earlier than the start of the music is the start of the music.
    lineUp(d, 0, 150)
    expect(d.sections[0].track.start).toBe(0)
    expect(d.sections.every((s, i) => i === 0 || s.track.start! > d.sections[i - 1].track.start!)).toBe(true)
  })

  it('a fresh iPad still needs its music: a stand-in alone is not chosen as it', () => {
    const d = defaultSave()
    expect(d.track.standInYoutubeId).not.toBe('')
    expect(hasMusic(d.track)).toBe(false)
    expect(stepsDone(d)).not.toContain('track')
  })

  it('swapping the karaoke video swaps the music and asks for the tap again; None takes it away', () => {
    const d = newSong()
    lineUp(d, 12, 150)
    setSongVideos(d, { karaoke: 'OTHERKARAOK', mirrored: 'MIRRORMIRRO' })
    expect(d.track.standInYoutubeId).toBe('OTHERKARAOK')
    expect(needsLineUp(d)).toBe(true)
    setSongVideos(d, { karaoke: null, mirrored: 'MIRRORMIRRO' })
    expect(hasMusic(d.track)).toBe(false)
  })

  it('is kept by the save as it is, and the save’s format doesn’t change', () => {
    const d = newSong()
    const again = normalizeSave(JSON.parse(JSON.stringify(d)))
    expect(again.track).toEqual(d.track)
    expect(again.wizard).toEqual(d.wizard)
    expect(again.sections).toEqual(d.sections)
    // A song without them has neither field.
    const plain = normalizeSave(JSON.parse(JSON.stringify(defaultSave())))
    expect(plain.track).not.toHaveProperty('playAlong')
    expect(plain.wizard).not.toHaveProperty('lineUp')
  })
})

describe('what the song is called (1.12)', () => {
  const v = (title: string, singer = 'Test Singer') => ({ title, singer })
  it('the lyrics site’s name for it, when that is what was typed without the singer', () => {
    expect(songNameFrom('test song test singer', [v('Test Song')])).toBe('Test Song')
    expect(songNameFrom('Test Song', [v('Test Song')])).toBe('Test Song')
    expect(songNameFrom('test song test singer', [v('Test-Song')])).toBe('Test-Song')
  })

  it('without the singer, when the site puts them in the title too', () => {
    for (const title of ['Test Singer - Test Song', 'Test Singer-Test Song', 'test singer – Test Song', 'Test Song - Test Singer', 'Test Song | Test Singer']) {
      expect(songNameFrom('test song test singer', [v(title)]), title).toBe('Test Song')
    }
    // The best words can have an untidy title: the same singer's next one will do.
    expect(songNameFrom('test song test singer', [v('test song test singer'), v('Test Song')])).toBe('Test Song')
  })

  it('what was typed, when the site’s name says anything else', () => {
    for (const other of ['Another Song', 'Test Song (Live)', 'Test Singer', 'Someone Else - Test Song', '']) expect(songNameFrom('Test Song Test Singer', [v(other)]), other).toBe('Test Song Test Singer')
    // Another singer's song could be named with only some of the words.
    expect(songNameFrom('Test Song Test Singer', [v('Another Song'), v('Test', 'Someone Else')])).toBe('Test Song Test Singer')
    expect(songNameFrom('Test Song', [])).toBe('Test Song')
  })
})
