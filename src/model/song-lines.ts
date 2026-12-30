/**
 * Her whole song to sing (version 1.20): every line in the order it is sung, with its times; where a go starts when
 * she taps a line; and which part a go she saves is put under in My clips.
 */
import type { Line, SaveData, Section } from '../storage/schema'
import { lineStarts } from './sync'
import { orderSections, round2, spanOf } from './timing'

/** A go has no length to choose. Past this it ends by itself, for the iPad's sake: no song is this long (seconds). */
export const LONGEST_GO = 600
/** The song plays this long before the line she tapped (seconds). */
const BEFORE = 1.5
/** She sang a part when she sang this much of it, or this share of a short one (seconds). */
const SOME = 3
const SHARE = 0.5

export interface SongLines {
  lines: Line[]
  /** When each line starts and ends, for those with a time: they come first. Null when none has one. */
  starts: number[] | null
  ends: number[] | null
  /** The part each line is in. */
  parts: string[]
}

export function songLines(d: Pick<SaveData, 'sections'>): SongLines {
  const timed: { line: Line; part: string; start: number; end: number }[] = []
  const rest: { line: Line; part: string }[] = []
  for (const s of orderSections(d.sections)) {
    const span = spanOf(s.track)
    const starts = lineStarts(s.lines.map((l) => l.time), span)
    s.lines.forEach((line, i) => {
      if (!starts) return rest.push({ line, part: s.id })
      const start = starts[i]
      return timed.push({ line, part: s.id, start, end: Math.max(start, starts[i + 1] ?? span?.end ?? start + 4) })
    })
  }
  // Two parts may overlap by a line: the words light up in the order they are sung.
  timed.sort((a, b) => a.start - b.start)
  const all = [...timed, ...rest]
  return {
    lines: all.map((x) => x.line),
    starts: timed.length ? timed.map((x) => x.start) : null,
    ends: timed.length ? timed.map((x) => x.end) : null,
    parts: all.map((x) => x.part),
  }
}

/** Are there words to sing at this moment of the song? */
export const hasWords = (s: Pick<SongLines, 'starts' | 'ends'>, t: number): boolean => !!s.starts?.some((from, i) => t >= from && t < s.ends![i])

/** Where the song starts for a line she tapped. */
export const goFrom = (line: number): number => Math.max(0, round2(line - BEFORE))

/**
 * The part she sang between these two moments of her song, or 'run' (the whole song) for more than one, or none.
 * A very short go is of the only part it touched.
 */
export function partSung(d: { sections: readonly Pick<Section, 'id' | 'track'>[] }, from: number, to: number): string {
  const touched = d.sections.flatMap((s) => {
    const span = spanOf(s.track)
    const some = span ? Math.min(to, span.end) - Math.max(from, span.start) : 0
    return span && some > 0 ? [{ id: s.id, sung: some >= Math.min(SOME, (span.end - span.start) * SHARE) }] : []
  })
  const sung = touched.filter((s) => s.sung)
  const of = sung.length ? sung : touched
  return of.length === 1 ? of[0].id : 'run'
}
