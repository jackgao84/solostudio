/**
 * Hearing the singer sing the whole song (version 1.20): her track with the singer turned up when there is a guide
 * file, or else a video with the singer in it; and the moment of her song for a moment of that video, for the words.
 */
import type { Reference, SaveData } from '../storage/schema'
import { guideReady } from './guide'
import { REF_PREFERENCE } from './ladders'
import { PRE_ROLL, mapTime, orderSections, playRange, spanOf } from './timing'

export type Singer = { kind: 'track' } | { kind: 'video'; ref: Reference }

const usable = (r: Reference) => (r.kind === 'youtube' ? !!r.youtubeId : !!r.mediaId)

export function singer(d: Pick<SaveData, 'guide' | 'track' | 'refs' | 'sections'>): Singer | null {
  if (guideReady(d)) return { kind: 'track' }
  const all = REF_PREFERENCE.listen.flatMap((role) => d.refs.filter((r) => r.role === role && usable(r)))
  // One whose parts are marked, so the words can follow it.
  const ref = all.find((r) => followed(d, r)) ?? all[0]
  return ref ? { kind: 'video', ref } : null
}

/** Is this video her music itself? Then their moments are the same. */
const same = (d: Pick<SaveData, 'track'>, r: Reference) => !d.track.mediaId && r.kind === 'youtube' && r.youtubeId === d.track.standInYoutubeId

const followed = (d: Pick<SaveData, 'track' | 'sections'>, r: Reference): boolean => same(d, r) || (r.synced && d.sections.some((s) => spanOf(s.refs[r.id]) && spanOf(s.track)))

/** The moment of her song when the video is at `t`, or null when that isn't known: then no line is lit. */
export function songMoment(d: Pick<SaveData, 'track' | 'sections'>, r: Reference, t: number): number | null {
  if (same(d, r)) return t
  if (!r.synced) return null
  for (const s of orderSections(d.sections)) {
    const [on, own] = [spanOf(s.refs[r.id]), spanOf(s.track)]
    if (on && own && t >= on.start - PRE_ROLL && t < on.end) return mapTime(on, own, t)
  }
  return null
}

/** Where to start for one part of the song (its own place on the video), or from the top. */
export function singerFrom(d: Pick<SaveData, 'track' | 'sections'>, s: Singer, sectionId: string | null): number {
  const part = d.sections.find((x) => x.id === sectionId)
  if (!part) return 0
  const span = spanOf(s.kind === 'track' || same(d, s.ref) ? part.track : part.refs[s.ref.id])
  return span ? playRange(span).from : 0
}
