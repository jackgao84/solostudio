/**
 * Songs as projects (version 1.9): type a song and its videos are picked for it, one of each kind;
 * the song is added with them and is the one being worked on; and every song says how far its setup
 * has got and what comes next.
 */
import { describe, expect, it } from 'vitest'
import { autoPicks, SEARCHES, titleSays, type Candidate } from '../../src/model/find-videos'
import { PROJECT_STEPS, projects, setShow, setSongVideos, startSong } from '../../src/model/song-setup'
import { applySongText, parseSongText } from '../../src/model/setup'
import { addSong, pickSong } from '../../src/model/songs'
import { DEFAULT_HOLIDAY_MINUTES, DEFAULT_SCHOOL_MINUTES, defaultSave, emptyTrack, type SaveData } from '../../src/storage/schema'
import { lyricLine } from '../fixtures/placeholders'

const TODAY = '2031-03-03'
const NOW = new Date('2031-03-03T10:00:00Z')
const c = (n: string, title = `Video ${n}`): Candidate => ({ youtubeId: n.padEnd(11, 'x'), title, channel: 'Channel' })

function addLines(d: SaveData): void {
  d.sections = applySongText(d, parseSongText(`[Verse 1]\n${lyricLine(1, 'Verse 1')}`).sections, NOW)
}

describe('picking a song’s videos by itself', () => {
  it('takes one of each kind and never the same video twice', () => {
    const picks = autoPicks({ listen: [c('A'), c('B')], original: [c('A'), c('C')], performance: [c('A'), c('C')] })
    expect(picks.listen).toBe(c('A').youtubeId)
    expect(picks.original).toBe(c('C').youtubeId)
    // Both of its answers are taken already, so this kind is left empty rather than repeated.
    expect(picks.performance).toBeNull()
    expect(picks.karaoke).toBeNull()
  })

  it('prefers a video whose title says it is that kind: a mirrored one for the follow-along', () => {
    const plain = c('A', 'Dance practice')
    const mirrored = c('B', 'Dance practice (Mirrored)')
    expect(autoPicks({ mirrored: [plain, mirrored] }).mirrored).toBe(mirrored.youtubeId)
    expect(autoPicks({ mirrored: [plain] }).mirrored).toBe(plain.youtubeId)
    expect(titleSays('mirrored', plain.title)).toBe(false)
    expect(titleSays('mirrored', mirrored.title)).toBe(true)
    // Kinds with nothing to look for in a title are never flagged.
    expect(titleSays('original', 'Anything')).toBe(true)
  })

  it('knows every kind it searches for', () => {
    expect(Object.keys(autoPicks({})).sort()).toEqual(SEARCHES.map((s) => s.role).sort())
  })
})

describe('a new song', () => {
  it('is added with its videos and is the one being worked on; the other waits untouched', () => {
    const d = defaultSave()
    d.profile.songName = 'First song'
    addLines(d)
    const before = structuredClone(d)
    startSong(d, 'Second song', { mirrored: c('A').youtubeId, karaoke: c('B').youtubeId, slow: null }, NOW)
    expect(d.profile.songName).toBe('Second song')
    expect(d.refs.map((r) => [r.role, r.youtubeId])).toEqual([
      ['mirrored', c('A').youtubeId],
      ['karaoke', c('B').youtubeId],
    ])
    expect(d.sections).toEqual([])
    const first = d.songs.find((s) => s.name === 'First song')!
    expect(first.sections).toEqual(before.sections)
    expect(first.refs).toEqual(before.refs)
  })

  it('can start with no videos', () => {
    const d = defaultSave()
    startSong(d, 'Second song', {}, NOW)
    expect(d.refs).toEqual([])
    expect(d.profile.songName).toBe('Second song')
  })

  it('changing a pick changes only that video, and None takes it out', () => {
    const d = defaultSave()
    startSong(d, 'Second song', { mirrored: c('A').youtubeId, karaoke: c('B').youtubeId }, NOW)
    setSongVideos(d, { mirrored: c('A').youtubeId, karaoke: c('C').youtubeId })
    expect(d.refs.map((r) => [r.role, r.youtubeId])).toEqual([
      ['mirrored', c('A').youtubeId],
      ['karaoke', c('C').youtubeId],
    ])
    setSongVideos(d, { mirrored: c('A').youtubeId, karaoke: null })
    expect(d.refs.map((r) => r.role)).toEqual(['mirrored'])
  })
})

describe('how far each song has got', () => {
  const show = (date: string) => ({ name: 'Showcase', date })
  const current = (d: SaveData) => projects(d, TODAY).find((p) => p.current)!

  it('counts six steps and says what comes next', () => {
    expect(PROJECT_STEPS).toEqual(['song', 'videos', 'track', 'lines', 'starts', 'date'])
    const d = defaultSave()
    startSong(d, 'Second song', { mirrored: c('A').youtubeId }, NOW)
    d.show = null
    expect(current(d)).toMatchObject({ name: 'Second song', done: ['song', 'videos'], next: 'track', ready: false })
    d.track.mediaId = 'track-1'
    expect(current(d)).toMatchObject({ next: 'lines', ready: false })
    addLines(d)
    expect(current(d)).toMatchObject({ next: 'starts', ready: false })
    d.sections[0].track = { start: 2, end: 9 }
    expect(current(d)).toMatchObject({ next: 'date', ready: true })
    d.show = show(TODAY)
    expect(current(d)).toMatchObject({ next: null, ready: true, done: [...PROJECT_STEPS] })
  })

  it('a show that has been is not the next one: the date is asked for again', () => {
    const d = defaultSave()
    d.show = show('2031-03-02')
    expect(current(d).done).not.toContain('date')
  })

  it('missing videos never hold a song back; they are just not ticked', () => {
    const d = defaultSave()
    startSong(d, 'Second song', {}, NOW)
    expect(current(d).done).toEqual(['song'])
    expect(current(d).next).toBe('track')
  })

  it('reads the songs waiting in the library too, in the order they were added', () => {
    const d = defaultSave()
    d.profile.songName = 'First song'
    d.track = { ...emptyTrack(), mediaId: 'track-1' }
    addLines(d)
    d.sections[0].track = { start: 0, end: 9 }
    d.show = null
    pickSong(d, addSong(d, 'Second song', NOW).id, NOW)
    const [first, second] = projects(d, TODAY)
    expect(first).toMatchObject({ id: 'song-1', name: 'First song', current: false, ready: true })
    expect(second).toMatchObject({ id: 'song-2', current: true, ready: false, next: 'track' })
  })
})

describe('the show date, set from any page (1.12)', () => {
  it('starts a plan at the usual minutes, and changes only what it is given', () => {
    const d = defaultSave()
    setShow(d, { name: '  ', date: '2030-02-01' }, '2030-01-10')
    expect(d.show).toEqual({ name: 'the show', date: '2030-02-01' })
    expect(d.plan).toEqual({ startDate: '2030-01-10', holidayStart: null, holidayEnd: null, schoolMinutes: DEFAULT_SCHOOL_MINUTES, holidayMinutes: DEFAULT_HOLIDAY_MINUTES, lightWeekday: 6 })
    setShow(d, { name: 'Talent show', date: '2030-02-08' }, '2030-01-15', { schoolMinutes: 30 })
    expect(d.show).toEqual({ name: 'Talent show', date: '2030-02-08' })
    // The plan has begun: it keeps its first day.
    expect(d.plan).toMatchObject({ startDate: '2030-01-10', schoolMinutes: 30, holidayMinutes: DEFAULT_HOLIDAY_MINUTES })
  })
})
