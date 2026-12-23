/**
 * Find videos (version 1.8): a grown-up types a song's name and the app searches YouTube for each
 * kind of video the app uses, through the YouTube Data API with the grown-ups' own key (kept on the
 * iPad, never in the app's code). Only videos that can play inside other apps are asked for, with
 * YouTube's strict safe search on. Nothing is searched until they ask for it.
 *
 * Version 1.9: the app picks one of each kind itself (autoPicks), so typing a song is enough; the
 * grown-up can then swap any of them for another of the three found, or none.
 *
 * Version 1.11: one search at a time too (searchVideos), for a song she already has, a lesson or a
 * move, starting from words that suit it.
 *
 * Version 1.12: the karaoke video is her music, so it has to be the same cut of the song as the words.
 * More of them are asked for, YouTube says how long each one is, and the one that fits comes first.
 */
import type { Lesson } from '../content/lessons'
import type { Move } from '../content/moves'
import { DEFAULT_REFS } from '../content/references'
import type { RefRole } from '../storage/schema'
import type { PackRole, SongPack } from './song-pack'

export const API = 'https://www.googleapis.com/youtube/v3/search'
export const PER_KIND = 3
/** Karaoke videos: how many are looked at for one that fits, and how many of those are offered (1.12). */
export const KARAOKE_ASKED = 10
export const KARAOKE_OFFERED = 4
/** How many videos one search offers. */
export const FOUND = 6

/**
 * What each kind of video is searched as: the song's name then these words. `says` is what a title of
 * that kind usually has in it, so the right one is picked (a follow-along that isn't mirrored would
 * teach her the dance the wrong way round).
 */
export const SEARCHES: readonly { role: PackRole; words: string; says?: RegExp }[] = [
  { role: 'listen', words: 'lyrics' },
  { role: 'original', words: 'official video' },
  { role: 'performance', words: 'live performance' },
  { role: 'mirrored', words: 'dance practice mirrored', says: /mirror/i },
  { role: 'tutorialFull', words: 'dance tutorial', says: /tutorial|lesson|learn|step by step/i },
  { role: 'tutorialParts', words: 'dance tutorial counts slow', says: /tutorial|lesson|learn|step by step|count|slow/i },
  { role: 'slow', words: 'slowed', says: /slow/i },
  { role: 'karaoke', words: 'karaoke instrumental', says: /karaoke|instrumental|\binst\b/i },
]

/** YouTube's daily allowance is 10,000 units and each search costs 100. */
export const SONGS_PER_DAY = Math.floor(10_000 / (100 * SEARCHES.length))

export interface Candidate {
  youtubeId: string
  title: string
  channel: string
  /** Seconds, when YouTube has been asked (karaoke videos only, 1.12). */
  length?: number
}

export type FindError = 'no-key' | 'bad-key' | 'not-enabled' | 'quota' | 'offline' | 'other'

export interface FindResult {
  found: Partial<Record<PackRole, Candidate[]>>
  error: FindError | null
}

export function cleanKey(key: string): string {
  return key.trim().replace(/\s+/g, '')
}

/** A plausible API key: Google's keys are 39 characters starting AIza. */
export function looksLikeKey(key: string): boolean {
  return /^AIza[0-9A-Za-z_-]{35}$/.test(cleanKey(key))
}

export function searchUrl(key: string, song: string, words: string, max: number = PER_KIND): string {
  const q = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    videoEmbeddable: 'true',
    safeSearch: 'strict',
    maxResults: String(max),
    q: `${song.trim()} ${words}`.trim(),
    key: cleanKey(key),
  })
  return `${API}?${q.toString()}`
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" }
export function unescapeTitle(s: string): string {
  return s.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
    if (ENTITIES[e.toLowerCase()]) return ENTITIES[e.toLowerCase()]
    if (/^#x/i.test(e)) return String.fromCodePoint(parseInt(e.slice(2), 16))
    if (/^#\d/.test(e)) return String.fromCodePoint(Number(e.slice(1)))
    return m
  })
}

/** The videos in one search's answer (anything that isn't a video id is left out). */
export function parseSearch(json: unknown): Candidate[] {
  const items = (json as { items?: unknown })?.items
  if (!Array.isArray(items)) return []
  const out: Candidate[] = []
  for (const it of items) {
    const id = (it as { id?: { videoId?: unknown } })?.id?.videoId
    const sn = (it as { snippet?: { title?: unknown; channelTitle?: unknown } })?.snippet
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{11}$/.test(id)) continue
    out.push({ youtubeId: id, title: unescapeTitle(String(sn?.title ?? '')), channel: unescapeTitle(String(sn?.channelTitle ?? '')) })
  }
  return out
}

/** Why YouTube refused a search, from its error answer. */
export function errorOf(status: number, json: unknown): FindError {
  const reasons = ((json as { error?: { errors?: { reason?: string }[] } })?.error?.errors ?? []).map((e) => e.reason ?? '')
  const message = String((json as { error?: { message?: string } })?.error?.message ?? '')
  if (reasons.some((r) => /quota|dailyLimit|rateLimit/i.test(r))) return 'quota'
  if (reasons.some((r) => /accessNotConfigured|SERVICE_DISABLED/i.test(r)) || /has not been used|is disabled/i.test(message)) return 'not-enabled'
  if (reasons.some((r) => /keyInvalid|badRequest|forbidden|ipRefererBlocked|keyExpired/i.test(r)) || status === 400 || status === 403) return 'bad-key'
  return 'other'
}

type Fetch = (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>
const web: Fetch = (u) => fetch(u)

/** One answer from YouTube, or why there is none. */
async function ask(url: string, fetchFn: Fetch): Promise<{ json: unknown; error: FindError | null }> {
  let res: Awaited<ReturnType<Fetch>>
  try {
    res = await fetchFn(url)
  } catch {
    return { json: null, error: 'offline' }
  }
  let json: unknown = null
  try {
    json = await res.json()
  } catch {
    json = null
  }
  return { json, error: res.ok ? null : errorOf(res.status, json) }
}

/** One search's answer: the videos, or why there are none. */
async function askYouTube(url: string, fetchFn: Fetch): Promise<{ videos: Candidate[]; error: FindError | null }> {
  const { json, error } = await ask(url, fetchFn)
  return { videos: error ? [] : parseSearch(json), error }
}

// ---- A karaoke video that fits (version 1.12) -----------------------------------------------------

/** YouTube writes three minutes and 48 seconds as PT3M48S. */
export function parseLength(s: unknown): number | null {
  const m = typeof s === 'string' ? /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(s) : null
  if (!m) return null
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) || null
}

/** How long each video is: one question for all of them, a hundredth of what a search costs. Without an answer they stay as they are. */
export async function addLengths(key: string, list: readonly Candidate[], fetchFn: Fetch = web): Promise<Candidate[]> {
  if (!list.length) return []
  const q = new URLSearchParams({ part: 'contentDetails', id: list.map((c) => c.youtubeId).join(','), key: cleanKey(key) })
  const { json } = await ask(`${API.replace(/search$/, 'videos')}?${q.toString()}`, fetchFn)
  const items = (json as { items?: unknown } | null)?.items
  const lengths = new Map((Array.isArray(items) ? items : []).map((x: { id?: unknown; contentDetails?: { duration?: unknown } } | null) => [x?.id, parseLength(x?.contentDetails?.duration)]))
  return list.map((c) => {
    const length = lengths.get(c.youtubeId)
    return length ? { ...c, length } : c
  })
}

export type Fit = 'same' | 'longer' | 'off'

/** The same cut (within a few seconds), the same cut with a karaoke channel's title cards, or not the same. */
export function fitOf(video: number | undefined, song: number | null): Fit | null {
  if (!video || !song) return null
  const by = video - song
  return by >= -5 && by <= 8 ? 'same' : by > 8 && by <= 30 ? 'longer' : 'off'
}

/** Versions the words won't fit whatever their length, unless that is the one asked for. */
const OTHER_VERSION = /piano|acoustic|guitar|\blive\b|slow(?:ed|er)?|sped ?up|nightcore|jazz|funk|\brock\b|orchestra|remix|mash ?up|\bcover\b|(?:japanese|english|korean|chinese|spanish) ver|(?:lower|higher|male|female) key/i

/** The karaoke videos worth offering, the best first; YouTube's own order settles the rest. */
export function bestKaraoke(list: readonly Candidate[], song: number | null, typed: string): Candidate[] {
  const rank = (c: Candidate) => {
    const other = OTHER_VERSION.exec(c.title)?.[0]
    const wrong = (other && !typed.toLowerCase().includes(other.toLowerCase())) || !titleSays('karaoke', c.title)
    return (wrong ? 3 : 0) + { same: 0, longer: 1, off: 2, unknown: 0 }[fitOf(c.length, song) ?? 'unknown']
  }
  return list
    .map((c, i) => ({ c, i, r: rank(c) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .slice(0, KARAOKE_OFFERED)
    .map((x) => x.c)
}

/** One search in a grown-up's own words (version 1.11). */
export async function searchVideos(key: string, words: string, fetchFn: Fetch = web): Promise<{ videos: Candidate[]; error: FindError | null }> {
  if (!cleanKey(key)) return { videos: [], error: 'no-key' }
  return askYouTube(searchUrl(key, words.replace(/\s+/g, ' '), '', FOUND), fetchFn)
}

/** What to look for, for one of a song's videos. */
export function videoWords(song: string, role: RefRole): string {
  const words = role === 'voiceGuide' ? 'karaoke with guide vocals' : (SEARCHES.find((s) => s.role === role)?.words ?? 'dance tutorial')
  return `${song.trim()} ${words}`.trim()
}

const LESSON_WORDS: Record<string, string> = {
  counting: 'how to count music for dancers tutorial',
  'learning-a-dance': 'how to learn choreography faster tutorial',
  'voice-warm-up': 'vocal warm up for kids tutorial',
  'rap-basics': 'how to rap for beginners tutorial',
  breathing: 'how to breathe while singing and dancing tutorial',
  marking: 'marking and full out dance tutorial',
  expressions: 'facial expressions for dancers tutorial',
  performing: 'stage presence for kids tutorial',
}

/** What to look for, for a skill lesson. */
export function lessonWords(l: Pick<Lesson, 'id' | 'title'>): string {
  return LESSON_WORDS[l.id] ?? `${l.title} tutorial`
}

/** What to look for, for a move: "Head" on its own would find anything, so its kind is named too. */
export function moveWords(m: Pick<Move, 'group' | 'title'>): string {
  return `${m.title.replace(/^the /i, '')} ${m.group === 'isolations' ? 'isolation ' : ''}dance tutorial for beginners`
}

/** Search for every kind of video. Stops at the first refusal, since the rest would be refused too. */
export async function findVideos(key: string, song: string, fetchFn: Fetch = web): Promise<FindResult> {
  if (!cleanKey(key)) return { found: {}, error: 'no-key' }
  const found: FindResult['found'] = {}
  for (const s of SEARCHES) {
    const { videos: list, error } = await askYouTube(searchUrl(key, song, s.words, s.role === 'karaoke' ? KARAOKE_ASKED : PER_KIND), fetchFn)
    if (error) return { found, error }
    const seen = new Set(Object.values(found).flatMap((c) => c?.map((x) => x.youtubeId) ?? []))
    // The same video can turn up for two kinds; it is offered for the first kind first.
    found[s.role] = [...list.filter((c) => !seen.has(c.youtubeId)), ...list.filter((c) => seen.has(c.youtubeId))]
  }
  return { found, error: null }
}

/** Whether a video's title says it is this kind (true for kinds with nothing to look for). */
export function titleSays(role: PackRole, title: string): boolean {
  const says = SEARCHES.find((s) => s.role === role)?.says
  return !says || says.test(title)
}

export type Picks = Partial<Record<PackRole, string | null>>

/**
 * One video of each kind, picked by the app: the first whose title says it is that kind, else the
 * first. A video already picked for another kind is never picked twice; with nothing left, none.
 */
export function autoPicks(found: FindResult['found']): Picks {
  const picks: Picks = {}
  const taken = new Set<string>()
  for (const s of SEARCHES) {
    const free = (found[s.role] ?? []).filter((c) => !taken.has(c.youtubeId))
    const pick = free.find((c) => titleSays(s.role, c.title)) ?? free[0]
    picks[s.role] = pick?.youtubeId ?? null
    if (pick) taken.add(pick.youtubeId)
  }
  return picks
}

/** The picks (a video id per kind, or none) as a song pack. */
export function packFromPicks(name: string, picks: Picks): SongPack {
  const videos = SEARCHES.flatMap((s) => {
    const id = picks[s.role]
    if (!id) return []
    return [{ role: s.role, name: DEFAULT_REFS.find((r) => r.role === s.role)?.label ?? s.role, youtubeId: id }]
  })
  return { name, videos }
}
