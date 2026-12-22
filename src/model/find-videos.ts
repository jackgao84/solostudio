/**
 * Find videos (version 1.8): a grown-up types a song's name and the app searches YouTube for each
 * kind of video the app uses, through the YouTube Data API with the grown-ups' own key (kept on the
 * iPad, never in the app's code). Only videos that can play inside other apps are asked for, with
 * YouTube's strict safe search on. Nothing is searched until they ask for it.
 *
 * Version 1.9: the app picks one of each kind itself (autoPicks), so typing a song is enough; the
 * grown-up can then swap any of them for another of the three found, or none.
 */
import { DEFAULT_REFS } from '../content/references'
import type { PackRole, SongPack } from './song-pack'

export const API = 'https://www.googleapis.com/youtube/v3/search'
export const PER_KIND = 3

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

export function searchUrl(key: string, song: string, words: string): string {
  const q = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    videoEmbeddable: 'true',
    safeSearch: 'strict',
    maxResults: String(PER_KIND),
    q: `${song.trim()} ${words}`,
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

/** Search for every kind of video. Stops at the first refusal, since the rest would be refused too. */
export async function findVideos(key: string, song: string, fetchFn: Fetch = (u) => fetch(u)): Promise<FindResult> {
  if (!cleanKey(key)) return { found: {}, error: 'no-key' }
  const found: FindResult['found'] = {}
  for (const s of SEARCHES) {
    let res: Awaited<ReturnType<Fetch>>
    try {
      res = await fetchFn(searchUrl(key, song, s.words))
    } catch {
      return { found, error: 'offline' }
    }
    let json: unknown = null
    try {
      json = await res.json()
    } catch {
      json = null
    }
    if (!res.ok) return { found, error: errorOf(res.status, json) }
    const seen = new Set(Object.values(found).flatMap((c) => c?.map((x) => x.youtubeId) ?? []))
    // The same video can turn up for two kinds; it is offered for the first kind first.
    const list = parseSearch(json)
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
