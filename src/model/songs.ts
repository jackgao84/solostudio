/**
 * Her song library (version 1.6). The song she is working on lives in the save's own fields, so every
 * screen sees only that song; her other songs wait in `songs`. Picking another song puts the current
 * one away (exactly as it is) and takes the chosen one out. Nothing is ever deleted from a song by
 * moving between them, and media stays on the iPad.
 */
import { emptyGuide, emptyTrack, FIRST_SONG, SONG_NAME_MAX, type SaveData, type Song } from '../storage/schema'

export interface SongEntry {
  id: string
  name: string
  current: boolean
  sections: number
  hasTrack: boolean
}

export const cleanSongName = (name: string): string => name.replace(/\s+/g, ' ').trim().slice(0, SONG_NAME_MAX).trim()

/** The song she is working on, as it would be put away. */
export function currentSong(d: SaveData, now: Date = new Date()): Song {
  const teacherNotes: Record<string, string> = {}
  for (const s of d.sections) if (d.notes.teacher[s.id]) teacherNotes[s.id] = d.notes.teacher[s.id]
  return {
    id: d.songId,
    name: d.profile.songName,
    track: d.track,
    refs: d.refs,
    sections: d.sections,
    tempo: d.tempo,
    guide: d.guide,
    progress: d.progress,
    parts: d.parts,
    wizard: d.wizard,
    teacherNotes,
    createdAt: now.toISOString(),
  }
}

/** Every song, in the order they were added, the current one marked. */
export function songList(d: SaveData): SongEntry[] {
  const cur: SongEntry = { id: d.songId, name: d.profile.songName, current: true, sections: d.sections.length, hasTrack: !!d.track.mediaId }
  const rest = d.songs.map((s) => ({ id: s.id, name: s.name, current: false, sections: s.sections.length, hasTrack: !!s.track.mediaId }))
  return [cur, ...rest].sort((a, b) => order(a.id) - order(b.id))
}

/** Where a song sits in her list: by its number (song-1, song-2…), in the order they were added. */
function order(id: string): number {
  const m = /^song-(\d+)$/.exec(id)
  return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER
}

export function nextSongId(d: SaveData): string {
  const ids = [d.songId, ...d.songs.map((s) => s.id)]
  const n = Math.max(0, ...ids.map((id) => Number(/^song-(\d+)$/.exec(id)?.[1] ?? 0)))
  return `song-${n + 1}`
}

/** A new, empty song in her library (she keeps working on the current one until she picks it). */
export function addSong(d: SaveData, name: string, now: Date = new Date()): Song {
  const song: Song = {
    id: nextSongId(d),
    name: cleanSongName(name),
    track: emptyTrack(),
    refs: [],
    sections: [],
    tempo: { bpm: null, offset: null },
    guide: emptyGuide(),
    progress: {},
    parts: [],
    wizard: { at: null, done: [] },
    teacherNotes: {},
    createdAt: now.toISOString(),
  }
  d.songs.push(song)
  return song
}

/** Work on another song: the current one is put away as it is, the chosen one comes out. */
export function pickSong(d: SaveData, id: string, now: Date = new Date()): boolean {
  if (id === d.songId) return true
  const i = d.songs.findIndex((s) => s.id === id)
  if (i < 0) return false
  const next = d.songs[i]
  const away = currentSong(d, now)
  d.songs.splice(i, 1, away)
  d.songs.sort((a, b) => order(a.id) - order(b.id))
  // The teacher's notes for the song going away go with it; the chosen song's come back.
  const notes = { ...d.notes.teacher }
  for (const s of d.sections) delete notes[s.id]
  d.songId = next.id
  d.profile.songName = next.name
  d.track = next.track
  d.refs = next.refs
  d.sections = next.sections
  d.tempo = next.tempo
  d.guide = next.guide
  d.progress = next.progress
  d.parts = next.parts
  d.wizard = next.wizard
  d.notes.teacher = { ...notes, ...next.teacherNotes }
  return true
}

export function renameSong(d: SaveData, id: string, name: string): void {
  const clean = cleanSongName(name)
  if (id === d.songId) d.profile.songName = clean
  else {
    const s = d.songs.find((x) => x.id === id)
    if (s) s.name = clean
  }
}

/**
 * Take a song out of her library: never the one she is working on. Its track and videos stay in the
 * iPad's storage (another song or another child may use the same file).
 */
export function removeSong(d: SaveData, id: string): boolean {
  if (id === d.songId) return false
  const before = d.songs.length
  d.songs = d.songs.filter((s) => s.id !== id)
  return d.songs.length < before
}

export { FIRST_SONG }
