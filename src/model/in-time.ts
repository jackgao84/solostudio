/**
 * Her video in time with the demo (version 1.14). Both are of the same song, so each has a line: which
 * moment of the song its own time 0 is, and how fast the song runs in it. Two lines make a pair, and a
 * pair says where her video must be for any moment of the demo. A line comes from the sound (see
 * sound-match.ts), from the section marks, from the app having started the music itself, or from a tap
 * on the same move in both. Pure, so the checks can read it.
 */
import type { Marks, Reference, RefRole, SaveData, SongLine } from '../storage/schema'
import type { MediaMeta } from '../storage/media'
import { needsLineUp } from './setup'
import { PRACTICE_SPEEDS } from './sound-match'
import { orderSections, playRange, spanOf, type Span } from './timing'

export type { SongLine }

/** Where her video must be when the demo is at t: t × rate + shift. */
export interface Pair {
  shift: number
  rate: number
}

export const songAt = (l: SongLine, t: number): number => l.at + t * l.speed
export const timeOf = (l: SongLine, song: number): number => (song - l.at) / l.speed

/** What a place is measured on: her track, or the video standing in for it. */
export function trackKey(d: Pick<SaveData, 'track'>): string {
  return d.track.mediaId ?? `yt:${d.track.standInYoutubeId}`
}

/** A demo and the very video in it: swap the video and what was known about the old one no longer counts. */
/** Another video of her own standing in for the dance (version 1.15): its id, and how its key starts. */
export const MINE = 'mine'

export function demoKey(ref: Pick<Reference, 'id' | 'kind' | 'youtubeId' | 'mediaId'>): string {
  return `${ref.id}:${ref.kind === 'youtube' ? ref.youtubeId : ref.mediaId}`
}

export function pairOf(demo: SongLine, clip: SongLine): Pair {
  return { shift: (demo.at - clip.at) / clip.speed, rate: demo.speed / clip.speed }
}

/** The demo's line, when her video's is known and the two have been matched to each other. */
export function lineFromPair(p: Pair, clip: SongLine, by: SongLine['by']): SongLine {
  return { at: clip.at + p.shift * clip.speed, speed: p.rate * clip.speed, by, track: clip.track }
}

/** Her video's line, when the demo's is known and the two have been matched to each other. */
export function clipFromPair(p: Pair, demo: SongLine, by: SongLine['by']): SongLine {
  const speed = demo.speed / p.rate
  return { at: demo.at - p.shift * speed, speed, by, track: demo.track }
}

/** Less than this in common is nothing to watch (seconds). */
const MIN_SHARED = 1

/** The stretch of the demo her video has something for. */
export function sharedPart(p: Pair, demoLength: number | null, clipLength: number | null): { from: number; to: number } | null {
  const from = Math.max(0, -p.shift / p.rate)
  const to = Math.min(demoLength ?? Infinity, ((clipLength ?? Infinity) - p.shift) / p.rate)
  return to - from >= MIN_SHARED ? { from, to } : null
}

/** Marks come from taps, a little early or late, so a video this close to full speed is at full speed. */
const SAME_SPEED = 0.04
/** Two taps can be this far out between them (seconds). */
const TAPS_S = 0.3

/** How fast the song runs in a video marked by taps. */
function speedFrom(marked: readonly { track: Span; video: Span }[]): number {
  const [a, b] = [marked[0], marked[marked.length - 1]]
  // From one section's start to another's. A single section has only its own end, and the last one in the
  // song is ended where the video ends, title card and all, so that is believed only for a speed she practises at.
  const many = marked.length > 1
  const video = (many ? b.video.start : a.video.end) - a.video.start
  if (video <= 0) return 1
  const ratio = ((many ? b.track.start : a.track.end) - a.track.start) / video
  const near = (s: number) => Math.abs(ratio / s - 1)
  const known = PRACTICE_SPEEDS.reduce((x, s) => (near(s) < near(x) ? s : x))
  if (near(known) <= Math.max(SAME_SPEED, TAPS_S / video)) return known
  return many && ratio > 0.4 && ratio < 1.3 ? ratio : 1
}

/** Where a demo is in the song: its own line, else its marks on this section, else on the nearest marked one. */
export function demoLine(d: Pick<SaveData, 'track' | 'sections'>, ref: Reference, sectionId: string | null): SongLine | null {
  // A tutorial stops to talk: no one line fits it.
  if (!ref.synced) return null
  const key = trackKey(d)
  if (ref.lined?.track === key) return ref.lined
  const marked = orderSections(d.sections).filter((s) => spanOf(s.track) && spanOf(s.refs[ref.id]))
  if (!marked.length) return null
  const all = orderSections(d.sections).map((s) => s.id)
  const far = (id: string) => (sectionId ? Math.abs(all.indexOf(id) - all.indexOf(sectionId)) : 0)
  const s = marked.reduce((best, s) => (far(s.id) < far(best.id) ? s : best))
  const speed = speedFrom(marked.map((s) => ({ track: spanOf(s.track)!, video: spanOf(s.refs[ref.id])! })))
  return { at: spanOf(s.track)!.start - spanOf(s.refs[ref.id])!.start * speed, speed, by: 'marks', track: key }
}

/** The app heard this demo on an earlier track of hers, so where it is on this one is only known from its marks. */
export const outOfDate = (d: Pick<SaveData, 'track'>, ref: Reference): boolean => !!ref.heard && ref.lined?.track !== trackKey(d)

/** When a section is, on her track. While the words wait to be lined up with it, their times are another recording's. */
export function knownSpan(d: Pick<SaveData, 'sections' | 'wizard'>, sectionId: string): Span | null {
  return needsLineUp(d) ? null : spanOf(d.sections.find((s) => s.id === sectionId)?.track)
}

/** Where her video is in the song. One the app filmed before 1.14 started with the music, so that is known too. */
export function clipLine(d: Pick<SaveData, 'track' | 'sections' | 'songs'>, m: Pick<MediaMeta, 'group' | 'lined' | 'added' | 'song'>): SongLine | null {
  const key = trackKey(d)
  if (m.lined) return m.lined.track === key ? m.lined : null
  if (m.added) return null
  // Which song an older run-through was of wasn't kept; with more than one song it could be any of them.
  if (m.group === 'run' && !m.song && d.songs.length) return null
  if (m.group === 'run') return { at: 0, speed: 1, by: 'start', track: key }
  const s = d.sections.find((s) => `section:${s.id}` === m.group)
  if (!s) return null
  const span = spanOf(s.track)
  return { at: span ? playRange(span).from : 0, speed: 1, by: 'start', track: key }
}

/**
 * Where a clip the app filmed is in the song: the music and the recording start together, give or take
 * how long each takes to begin, so what the clock said while both ran decides (the middle of them all).
 */
export function songClock(from: number): { tick(song: number, clip: number): void; line(track: string): SongLine } {
  const seen: number[] = []
  let last: number | null = null
  return {
    // Only as the music's time moves on: while it loads it stands still, and YouTube tells it in steps.
    tick: (song, clip) => {
      if (last != null && song > last && song > from + 0.2 && seen.length < 400) seen.push(song - clip)
      last = song
    },
    line: (track) => {
      const at = [...seen].sort((a, b) => a - b)
      return { at: at.length >= 5 ? Math.round(at[at.length >> 1] * 1000) / 1000 : from, speed: 1, by: 'start', track }
    },
  }
}

/** Dances to watch beside her own, the teacher's first. Not the ones for the words, and not a tutorial that stops to talk. */
const DEMO_ROLES: readonly RefRole[] = ['local', 'performance', 'mirrored', 'original', 'added']

export function demoChoices(d: Pick<SaveData, 'refs'>): Reference[] {
  return DEMO_ROLES.flatMap((role) => d.refs.filter((r) => r.role === role && (r.kind === 'youtube' ? !!r.youtubeId : !!r.mediaId)))
}

/** This much of the most that any demo has of her part is as good (the teacher's own comes first then). */
const AS_GOOD = 0.8

/**
 * The demo to start with: the teacher's, unless the app knows another has more of her part in it (one
 * short demo for each section, say). A demo on the iPad that isn't known yet can still be listened to.
 */
export function firstDemo(demos: readonly Reference[], pairFor: (r: Reference) => Pair | null, clipLength: number | null): Reference | undefined {
  const known = demos.map((ref) => ({ ref, pair: pairFor(ref) })).filter((x): x is { ref: Reference; pair: Pair } => !!x.pair)
  const local = demos.find((r) => r.kind === 'local')
  if (!known.length || (local && !known.some((k) => k.ref.kind === 'local'))) return local ?? demos[0]
  const shares = known
    .map(({ ref, pair }) => {
      const part = sharedPart(pair, ref.heard?.length ?? null, clipLength)
      return { ref, has: part ? Math.min(part.to - part.from, 3600) : 0 }
    })
    .sort((a, b) => Number(b.ref.kind === 'local') - Number(a.ref.kind === 'local'))
  const most = Math.max(...shares.map((s) => s.has))
  return shares.find((s) => s.has >= AS_GOOD * most)!.ref
}

/** At least this share of the marked song makes a video a run-through; of a section, a video of it. */
const MOST = 0.6
const ENOUGH = 0.4

/** Which part of the song a video of `length` seconds is of: 'run', a section's id, or null for none. */
export function partOf(d: Pick<SaveData, 'sections' | 'wizard'>, l: SongLine, length: number): string | null {
  const from = l.at
  const to = songAt(l, length)
  const list = d.sections.map((s) => ({ id: s.id, span: spanOf(s.track) })).filter((s): s is { id: string; span: Span } => !!s.span)
  // Sections without their times yet, or with another recording's, can't say which this is, so she is asked.
  if (needsLineUp(d)) return null
  if (!list.length) return d.sections.length ? null : 'run'
  const shared = (s: Span) => Math.max(0, Math.min(to, s.end) - Math.max(from, s.start))
  const total = list.reduce((n, s) => n + s.span.end - s.span.start, 0)
  if (list.length > 1 && list.reduce((n, s) => n + shared(s.span), 0) >= MOST * total) return 'run'
  const best = list.reduce((b, s) => (shared(s.span) > shared(b.span) ? s : b))
  return shared(best.span) >= ENOUGH * Math.min(best.span.end - best.span.start, to - from) ? best.id : null
}

/** The section marks a demo's line gives it, for every section that has none on it yet. */
export function marksFromLine(sections: SaveData['sections'], refId: string, l: SongLine, demoLength: number | null): Record<string, Marks> {
  const out: Record<string, Marks> = {}
  const round = (t: number) => Math.round(t * 100) / 100
  for (const s of sections) {
    const span = spanOf(s.track)
    const old = s.refs[refId]
    if (!span || (old && (old.start != null || old.end != null))) continue
    const start = Math.max(0, timeOf(l, span.start))
    const end = Math.min(demoLength ?? Infinity, timeOf(l, span.end))
    // Only a section the demo has nearly all of.
    if (end - start >= 0.8 * ((span.end - span.start) / l.speed)) out[s.id] = { start: round(start), end: round(end) }
  }
  return out
}

// ---- Keeping them together ------------------------------------------------------------------------

/** Within this they look together (seconds). */
export const TOGETHER_S = 0.06
/** Further apart than this while playing, her video jumps at once; less is judged over a moment first. */
const JUMP_S = 0.45
/** Standing still, it is put exactly where it belongs. */
const STILL_S = 0.05

export interface PairNow {
  /** The demo's time, and whether that time is really moving (not an advert, not loading). */
  demo: number
  moving: boolean
  clip: number
  clipMoving: boolean
  clipLength: number | null
  /** The speed she picked. */
  speed: number
  /** How far behind a jump leaves her video, learned from the last one (seconds). */
  late: number
}

export interface PairMove {
  play: boolean
  rate: number
  /** Where to put her video now; null leaves it. */
  seek: number | null
}

const hundredths = (x: number) => Math.round(x * 100) / 100

/**
 * What her video should do now to stay with the demo. It is never hurried: a change of speed stops a
 * playing video for about 150 ms in WebKit (measured), so it would never catch up; a jump costs little.
 */
export function follow(p: Pair, now: PairNow): PairMove {
  const base = now.speed * p.rate
  const want = now.demo * p.rate + p.shift
  const off = now.clip - want
  if (want < 0) return { play: false, rate: base, seek: now.clip > STILL_S ? 0 : null }
  const end = (now.clipLength ?? Infinity) - STILL_S
  if (want >= end) return { play: false, rate: base, seek: null }
  if (!now.moving) return { play: false, rate: base, seek: Math.abs(off) > STILL_S ? hundredths(want) : null }
  // A video that has ended starts over when it is told to play, so it is never put at its end or played from there.
  const to = want + now.late
  if (Math.abs(off) > JUMP_S && to < end) return { play: true, rate: base, seek: to }
  return { play: now.clip < end, rate: base, seek: null }
}
