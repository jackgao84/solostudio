/**
 * Song packs (version 1.7): a song's videos as plain text a grown-up can read, check and paste in.
 * One line names the song, then one line per video, its name then its YouTube link:
 *
 *   Solo Studio song pack
 *   Song: The song's name
 *   Mirrored follow-along: https://www.youtube.com/watch?v=xxxxxxxxxxx
 *   Karaoke (no voice): https://www.youtube.com/watch?v=xxxxxxxxxxx
 *
 * A name the app knows (Listen and read, Original, Performance, Mirrored follow-along, Tutorial
 * (full), the counts tutorial, Slow music, Voice guide, Karaoke, or a short form of one) fills that
 * video; any other name adds a video under that name. Importing makes a new song in her library with
 * these videos; its track and lines are still added in Set up. The app never searches YouTube: a pack
 * is written outside the app and pasted in. Pure, so the checks can read it.
 */
import { DEFAULT_REFS } from '../content/references'
import { parseYouTubeId } from '../media/youtube-util'
import type { Reference, RefRole, SaveData, Song } from '../storage/schema'
import { addSong, cleanSongName } from './songs'
import { cleanVideoName } from './refs'

export const PACK_HEADER = 'Solo Studio song pack'

/** The roles a pack can fill, in the order the Videos screen lists them. */
export const PACK_ROLES = ['listen', 'original', 'performance', 'mirrored', 'tutorialFull', 'tutorialParts', 'slow', 'voiceGuide', 'karaoke'] as const
export type PackRole = (typeof PACK_ROLES)[number]

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '')

/** Every name (its own and short forms) that means each video, compared without case or punctuation. */
const ALIASES: Record<PackRole, string[]> = {
  listen: ['listen and read', 'listen', 'lyrics', 'lyric video', 'lyrics video'],
  original: ['original', 'official video', 'music video', 'mv', 'official mv'],
  performance: ['performance', 'live', 'stage', 'live performance', 'stage performance'],
  mirrored: ['mirrored follow-along', 'mirrored', 'mirror', 'mirrored dance practice', 'dance practice mirrored'],
  tutorialFull: ['tutorial (full)', 'tutorial', 'full tutorial', 'dance tutorial'],
  tutorialParts: ['tutorial: chorus and dance break, with counts', 'tutorial with counts', 'tutorial parts', 'counts tutorial', 'chorus tutorial'],
  slow: ['slow music', 'slow', 'slowed', 'slow version'],
  voiceGuide: ['voice guide (light)', 'voice guide', 'guide vocal', 'guide vocals'],
  karaoke: ['karaoke (no voice)', 'karaoke', 'instrumental', 'no voice'],
}
for (const role of PACK_ROLES) {
  const own = DEFAULT_REFS.find((r) => r.role === role)?.label
  if (own && !ALIASES[role].includes(own.toLowerCase())) ALIASES[role].unshift(own.toLowerCase())
}
const BY_NAME = new Map<string, PackRole>()
for (const role of PACK_ROLES) for (const a of ALIASES[role]) BY_NAME.set(key(a), role)

/** The role a video's name stands for, or null for a name of the grown-up's own. */
export function roleFor(name: string): PackRole | null {
  return BY_NAME.get(key(name)) ?? null
}

export interface PackVideo {
  /** A video the app knows by role, or 'added' for one under the grown-up's own name. */
  role: PackRole | 'added'
  name: string
  youtubeId: string
}

export interface SongPack {
  name: string
  videos: PackVideo[]
}

export interface PackProblem {
  line: number
  text: string
  why: 'no-link' | 'not-youtube' | 'twice'
}

export interface PackResult {
  pack: SongPack | null
  problems: PackProblem[]
}

/** Read a pasted pack. Blank lines, the header and lines starting with # are skipped. */
export function parsePack(text: string): PackResult {
  let name = ''
  const videos: PackVideo[] = []
  const problems: PackProblem[] = []
  const seen = new Set<string>()
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim()
    const n = i + 1
    if (!line || line.startsWith('#') || key(line) === key(PACK_HEADER)) return
    const song = /^song\s*:\s*(.*)$/i.exec(line)
    if (song) {
      name = cleanSongName(song[1])
      return
    }
    const m = /^(.*?)[\s:]+(\S+)$/.exec(line)
    if (!m || !m[1].trim()) return void problems.push({ line: n, text: line, why: 'no-link' })
    const id = parseYouTubeId(m[2])
    if (!id) return void problems.push({ line: n, text: line, why: /^https?:\/\//i.test(m[2]) ? 'not-youtube' : 'no-link' })
    const label = m[1].trim().replace(/[\s:–-]+$/, '').trim()
    const role = roleFor(label)
    if (role && seen.has(role)) return void problems.push({ line: n, text: line, why: 'twice' })
    if (role) seen.add(role)
    videos.push({ role: role ?? 'added', name: role ? defaultName(role) : cleanVideoName(label, label), youtubeId: id })
  })
  return { pack: videos.length || name ? { name, videos } : null, problems }
}

/** A pack as text, the way parsePack reads it (videos in the Videos screen's order). */
export function formatPack(pack: SongPack): string {
  const order = (v: PackVideo) => (v.role === 'added' ? PACK_ROLES.length : PACK_ROLES.indexOf(v.role))
  const lines = [...pack.videos].sort((a, b) => order(a) - order(b)).map((v) => `${v.role === 'added' ? v.name : defaultName(v.role)}: https://www.youtube.com/watch?v=${v.youtubeId}`)
  return [PACK_HEADER, `Song: ${pack.name}`, ...lines].join('\n')
}

function defaultName(role: PackRole): string {
  return DEFAULT_REFS.find((r) => r.role === role)?.label ?? role
}

/** The videos of a pack as the song's references, built like the app's own defaults. */
export function packRefs(pack: SongPack): Reference[] {
  let added = 0
  return pack.videos.map((v) => {
    if (v.role !== 'added') {
      const base = DEFAULT_REFS.find((r) => r.role === v.role)
      if (base) return { ...base, youtubeId: v.youtubeId }
    }
    added += 1
    return {
      id: `ref-added-pack${added}`,
      role: 'added' as RefRole,
      label: v.name,
      kind: 'youtube' as const,
      youtubeId: v.youtubeId,
      mediaId: null,
      fileName: '',
      synced: true,
      alreadyMirrored: false,
      mirror: false,
    }
  })
}

/** The app's videos a pack leaves out (the song starts without them; each can be added later). */
export function missingRoles(pack: SongPack): PackRole[] {
  const has = new Set(pack.videos.map((v) => v.role))
  return PACK_ROLES.filter((r) => !has.has(r))
}

export function roleName(role: PackRole): string {
  return defaultName(role)
}

/** A new song in her library with the pack's videos (she keeps working on the current one until picked). */
export function importPack(d: SaveData, pack: SongPack, name: string = pack.name, now: Date = new Date()): Song {
  const song = addSong(d, name || pack.name, now)
  song.refs = packRefs(pack)
  return song
}
