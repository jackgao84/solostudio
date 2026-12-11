/**
 * The song library (version 1.6). The song a child is working on lives in the save's own fields; the
 * others wait on a shelf. Picking another song puts the current one away exactly as it is, so moving
 * between songs never loses a track, a line, a section, a tempo, a guide, a video, a ticked rung, a
 * part or a teacher's note. Removing a song never removes the current one, and no media is deleted.
 */
import { describe, expect, it } from 'vitest'
import { addSong, cleanSongName, currentSong, nextSongId, pickSong, removeSong, renameSong, songList } from '../../src/model/songs'
import { exportJson, parseImport } from '../../src/storage/backup'
import { migrate } from '../../src/storage/migrate'
import { normalize } from '../../src/storage/normalize'
import { CURRENT_SCHEMA_VERSION, defaultSave, emptyProgress, type SaveData } from '../../src/storage/schema'
import { lyricLine } from '../fixtures/placeholders'
import { v6Save } from '../fixtures/v6-save'

const NOW = new Date('2031-03-03T09:00:00.000Z')

function withFirstSong(): SaveData {
  const d = defaultSave(NOW)
  d.profile.songName = 'Song A'
  d.track = { mediaId: 'media-track-a', fileName: 'a.m4a', duration: 120, standInYoutubeId: '' }
  d.sections = [{ id: 'v1', name: 'Verse 1', lines: [{ id: 'l1', lyric: lyricLine(1, 'Verse 1'), lang: 'en', meaning: '', breaths: [], time: 3 }], track: { start: 2, end: 10 }, refs: {}, createdAt: NOW.toISOString() }]
  d.tempo = { bpm: 120, offset: 0.5 }
  d.progress = { v1: { ...emptyProgress(), dance: { done: ['dance-watch'], fade: 0, finishedAt: null, review: null } } }
  d.parts = [{ id: 'part-1', name: 'Spin', source: 'ref-mirrored', from: 1, to: 4, done: [0.5], createdAt: NOW.toISOString() }] as SaveData['parts']
  d.notes.teacher = { v1: 'Bigger arms' }
  return d
}

describe('adding songs', () => {
  it('adds an empty song to the shelf and keeps working on the current one', () => {
    const d = withFirstSong()
    const song = addSong(d, '  Song   B ', NOW)
    expect(song.id).toBe('song-2')
    expect(song.name).toBe('Song B')
    expect(song.sections).toEqual([])
    expect(song.refs).toEqual([])
    expect(song.track.mediaId).toBeNull()
    expect(d.songId).toBe('song-1')
    expect(d.profile.songName).toBe('Song A')
    expect(songList(d).map((s) => [s.id, s.current])).toEqual([
      ['song-1', true],
      ['song-2', false],
    ])
  })

  it('numbers songs in the order they were added', () => {
    const d = withFirstSong()
    addSong(d, 'B')
    addSong(d, 'C')
    expect(nextSongId(d)).toBe('song-4')
    expect(cleanSongName('x'.repeat(80)).length).toBe(40)
  })
})

describe('moving between songs', () => {
  it('puts the current song away exactly as it is and brings it back the same', () => {
    const d = withFirstSong()
    const before = JSON.parse(JSON.stringify(currentSong(d, NOW)))
    addSong(d, 'Song B', NOW)
    expect(pickSong(d, 'song-2', NOW)).toBe(true)
    expect(d.songId).toBe('song-2')
    expect(d.profile.songName).toBe('Song B')
    expect(d.sections).toEqual([])
    expect(d.progress).toEqual({})
    expect(d.parts).toEqual([])
    expect(d.notes.teacher).toEqual({})
    expect(d.tempo).toEqual({ bpm: null, offset: null })
    // Work on the second song, then go back to the first.
    d.tempo = { bpm: 90, offset: 0.1 }
    pickSong(d, 'song-1', NOW)
    expect(JSON.parse(JSON.stringify(currentSong(d, NOW)))).toEqual(before)
    expect(d.notes.teacher).toEqual({ v1: 'Bigger arms' })
    expect(d.songs.map((s) => [s.id, s.tempo.bpm])).toEqual([['song-2', 90]])
  })

  it('picking the current song, or one that is not there, changes nothing', () => {
    const d = withFirstSong()
    const snapshot = JSON.stringify(d)
    expect(pickSong(d, 'song-1')).toBe(true)
    expect(pickSong(d, 'song-9')).toBe(false)
    expect(JSON.stringify(d)).toBe(snapshot)
  })

  it('renames a song on the shelf or the current one', () => {
    const d = withFirstSong()
    addSong(d, 'B')
    renameSong(d, 'song-2', 'Second')
    renameSong(d, 'song-1', 'First')
    expect(songList(d).map((s) => s.name)).toEqual(['First', 'Second'])
  })

  it('never removes the current song, and removes a shelved one from the list only', () => {
    const d = withFirstSong()
    const b = addSong(d, 'B')
    b.track = { mediaId: 'media-track-b', fileName: 'b.m4a', duration: 60, standInYoutubeId: '' }
    expect(removeSong(d, 'song-1')).toBe(false)
    expect(removeSong(d, 'song-2')).toBe(true)
    expect(d.songs).toEqual([])
    expect(d.track.mediaId).toBe('media-track-a')
  })
})

describe('the library in the save', () => {
  it('a version-6 save comes up with an empty shelf on its first song', () => {
    const d = normalize(migrate(v6Save()))
    expect(d.schemaVersion).toBe(CURRENT_SCHEMA_VERSION)
    expect(d.songId).toBe('song-1')
    expect(d.songs).toEqual([])
    expect(d.routine).toBe('rapDance')
  })

  it('reads a damaged shelf safely: bad songs dropped, ids unique and never the current one', () => {
    const d = withFirstSong()
    addSong(d, 'B')
    const raw = JSON.parse(JSON.stringify(d))
    raw.songs.push({ ...raw.songs[0] }, { id: 'song-1', name: 'Clash' }, 'junk', null)
    const back = normalize(raw)
    const ids = back.songs.map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).not.toContain('song-1')
    expect(back.songs[0]).toEqual(d.songs[0])
  })

  it('goes into the backup file and comes back', () => {
    const d = withFirstSong()
    addSong(d, 'B')
    d.routine = 'dance'
    const back = parseImport(exportJson(d, NOW))
    expect(back.ok).toBe(true)
    if (!back.ok) return
    expect(back.data.songs).toEqual(d.songs)
    expect(back.data.routine).toBe('dance')
  })
})
