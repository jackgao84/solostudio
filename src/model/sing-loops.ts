/**
 * Singing in steps (version 1.18). Every part has the same steps: sing along with the singer, sing her own loops
 * over her music, record it all; and first the tune, when a grown-up has kept one. A loop is one of her parts
 * (MyPart, version 1.3) on her music, so the practice room has it too and the save stays as it was. Pure, so the
 * checks can read it.
 */
import { KID_COPY } from '../content/kid'
import { PART_NAME_MAX, type MyPart, type Reference, type SaveData, type Section } from '../storage/schema'
import { fill } from '../ui/dom'
import { guideReady } from './guide'
import { REF_PREFERENCE } from './ladders'
import { MIN_LOOP_S, TRACK_SOURCE } from './room'
import { playRange, round2, spanOf, type Span } from './timing'
import { tuned } from './tunes-kept'
import { stepVideo } from './videos'

const S = KID_COPY.sing

export type SingStep = 'tune' | 'along' | 'loops' | 'all'
/** The music before a loop's first word, so she hears it coming (seconds). */
export const LOOP_LEAD = 1.5
/** The longest that is recorded in one go (seconds): longer is a whole song, not a part. */
export const LONGEST = 120
/** A line's own time and a nudge or two either way are still the same loop (seconds). */
const NEAR = 0.7
/** A video nobody has marked starts this long before where her part is on her music (seconds). */
const EARLY = 5

export function singSteps(section: Pick<Section, 'id' | 'lines'>): { id: SingStep; name: string; to: string }[] {
  const at = `/sing/${section.id}`
  return [
    ...(tuned(section).length ? [{ id: 'tune' as const, name: S.stepTune, to: at }] : []),
    { id: 'along', name: S.stepAlong, to: `${at}/along` },
    { id: 'loops', name: S.stepLoops, to: `${at}/loops` },
    { id: 'all', name: S.stepAll, to: `${at}/record` },
  ]
}

/** From the start of one line to where the line after the other one starts, tapped in either order. */
export function loopOfLines(starts: readonly number[], end: number, a: number, b: number): { from: number; to: number } {
  const [first, last] = [Math.min(a, b), Math.max(a, b)]
  const from = starts[first]
  return { from, to: Math.max(starts[last + 1] ?? end, round2(from + MIN_LOOP_S)) }
}

/** The lines (by place) a loop is of: the ones that start in it. */
export function linesIn(starts: readonly number[] | null, loop: { from: number; to: number }): number[] {
  if (!starts) return []
  const near = Math.min(NEAR, (loop.to - loop.from) / 2)
  return starts.flatMap((t, i) => (t >= loop.from - near && t < loop.to - near ? [i] : []))
}

/** "Verse 1, lines 2 to 4": her loops are named for her. A long part name is cut, never the lines. */
export function loopName(part: string, lines: readonly number[]): string | null {
  if (!lines.length) return null
  const [first, last] = [lines[0] + 1, lines[lines.length - 1] + 1]
  const tail = first === last ? fill(S.loopLine, { n: first }) : fill(S.loopLines, { from: first, to: last })
  return `${part.slice(0, PART_NAME_MAX - tail.length).trim()}${tail}`
}

export function whenSung(loop: { from: number; to: number }): { from: number; to: number } {
  const from = Math.max(0, round2(loop.from - LOOP_LEAD))
  return { from, to: Math.min(loop.to, from + LONGEST) }
}

/** What her loops for singing are kept against: her track, or the video that is her music. */
export function musicSource(d: Pick<SaveData, 'refs' | 'track'>): string {
  if (d.track.mediaId) return TRACK_SOURCE
  return d.refs.find((r) => r.kind === 'youtube' && r.youtubeId === d.track.standInYoutubeId)?.id ?? TRACK_SOURCE
}

/** Her loops in this part of the song, in the order they are sung. One made in the practice room counts too. */
export function loopsFor(d: Pick<SaveData, 'refs' | 'track' | 'sections' | 'parts'>, section: Pick<Section, 'id' | 'track'>): MyPart[] {
  const source = musicSource(d)
  const inside = (p: MyPart, s: Pick<Section, 'track'>) => {
    const span = spanOf(s.track)
    const middle = (p.from + p.to) / 2
    return !!span && middle >= span.start && middle < span.end
  }
  const hers = (p: MyPart) => (spanOf(section.track) ? inside(p, section) : !d.sections.some((s) => inside(p, s)))
  return d.parts.filter((p) => p.source === source && hers(p)).sort((a, b) => a.from - b.from || a.to - b.to)
}

export function nextLoop(loops: readonly MyPart[], id: string): MyPart | null {
  if (loops.length < 2) return null
  return loops[(loops.findIndex((p) => p.id === id) + 1) % loops.length]
}

/** What she sings along with: her own music (with the singer in it, or not), or a video with the singer. */
export type SingWith =
  | { kind: 'track'; singer: boolean }
  | {
      kind: 'video'
      ref: Reference
      from: number
      /** Where her part ends on it, or null when nobody has marked it: then she finds her part herself. */
      to: number | null
      /** The words can follow it, and her part on it, to follow it by. */
      inTime: boolean
      span: Span | null
    }

export function singWith(d: SaveData, section: Section): SingWith | null {
  if (guideReady(d)) return { kind: 'track', singer: true }
  const music = !!d.track.mediaId || !!d.track.standInYoutubeId
  const place = spanOf(section.track)
  const v = stepVideo(d, section, 'listen')
  if (v?.span) return { kind: 'video', ref: v.ref, from: v.from, to: v.span.end, inTime: v.ref.synced, span: v.span }
  // Her music may be a video with the singer itself: then her part is where it is on her music.
  const same = d.track.mediaId ? undefined : d.refs.find((r) => REF_PREFERENCE.listen.includes(r.role) && r.kind === 'youtube' && !!r.youtubeId && r.youtubeId === d.track.standInYoutubeId)
  if (same && place) {
    const { from, to } = playRange(place)
    return { kind: 'video', ref: same, from, to, inTime: true, span: place }
  }
  if (v) return { kind: 'video', ref: v.ref, from: v.from || (place ? Math.max(0, round2(place.start - EARLY)) : 0), to: null, inTime: false, span: null }
  return music ? { kind: 'track', singer: false } : null
}
