/**
 * The section marks the app makes on a demo it has heard (version 1.14). They come from where the demo is
 * in the song, so they follow the sections' own times: made when those are first known, moved when they
 * move, and never while the sections still wait to be lined up with her track. A mark a grown-up made is
 * never touched, and once a grown-up marks a video themselves its marks are theirs. Pure.
 */
import type { Marks, SaveData } from '../storage/schema'
import { marksFromLine, trackKey } from './in-time'
import { needsLineUp } from './setup'

const same = (a: Marks | undefined, b: Marks | undefined): boolean => !!a && !!b && a.start === b.start && a.end === b.end

/** Bring the app's own marks up to date. How many sections it has marked, over every demo. */
export function fillMarks(d: SaveData): number {
  if (needsLineUp(d)) return 0
  let count = 0
  for (const r of d.refs) {
    const h = r.heard
    if (!h || !r.lined || r.lined.track !== trackKey(d)) continue
    const own = (s: SaveData['sections'][number]) => same(s.refs[r.id], h.made[s.id])
    const made = marksFromLine(d.sections.map((s) => (own(s) ? { ...s, refs: {} } : s)), r.id, r.lined, h.length)
    for (const s of d.sections) {
      if (made[s.id]) s.refs[r.id] = { ...made[s.id] }
      else if (own(s)) delete s.refs[r.id]
    }
    h.made = made
    count += Object.keys(made).length
  }
  return count
}

/** A grown-up has marked this video: what they tapped decides from now on, not what the app heard. */
export function forgetPlace(d: Pick<SaveData, 'refs'>, refId: string): void {
  const r = d.refs.find((x) => x.id === refId)
  if (!r) return
  delete r.lined
  delete r.heard
}
