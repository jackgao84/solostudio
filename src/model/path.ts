/**
 * Her lesson path (version 1.2), the home page's backbone. It mixes:
 *  - section lessons built from her sections: Rap, Dance and Together for each, holding that ladder's
 *    rungs. Default order: each section's Rap then Dance, in song order; then each Together; then
 *    Showtime at the end;
 *  - the eight skill lessons, each placed just before the first lesson that needs it (Rap basics
 *    since 1.2.1, right before her first rap lesson);
 *  - version 1.3: while no grown-up sections exist, her own parts on the mirrored follow-along are the
 *    dance lessons, in the order they appear in the video (each opens in the practice room).
 * Version 1.6: on a dance routine the path has only Dance lessons, the skill lessons a dancer needs
 * (no voice ones) and Showtime.
 * The path order is the default; the plan still decides which lessons are today's.
 * Pure, so the checks can read it.
 */
import type { LadderId, MyPart, Reference, RefRole, RoutineType, SaveData, Section, SkillLessonId, WizardStep } from '../storage/schema'
import { laddersFor, lessonFits, routineIn } from './routine-type'
import { orderSections, spanOf } from './timing'
import { LADDERS } from './ladders'
import { partFinished } from './room'

export type PathItem = { kind: 'skill'; id: SkillLessonId } | { kind: 'section'; sectionId: string; ladder: LadderId } | { kind: 'part'; partId: string } | { kind: 'showtime' }

export type Need = LadderId | 'showtime'

/** Which skill lessons each kind of lesson needs first, in path order. */
export const SKILL_NEEDS: Record<Need, readonly SkillLessonId[]> = {
  rap: ['counting', 'voice-warm-up', 'rap-basics'],
  dance: ['counting', 'learning-a-dance'],
  together: ['marking', 'breathing'],
  showtime: ['expressions', 'performing'],
}

/** The skill lessons something needs first on her routine (a dance routine leaves the voice ones out, and marking comes with dance). */
export function skillNeeds(routine: RoutineType, need: Need): readonly SkillLessonId[] {
  if (routine !== 'dance') return SKILL_NEEDS[need]
  const ids = need === 'dance' ? [...SKILL_NEEDS.dance, 'marking' as const] : SKILL_NEEDS[need]
  return ids.filter((id) => lessonFits(routine, id))
}

export function pathKey(i: PathItem): string {
  return i.kind === 'skill' ? `skill:${i.id}` : i.kind === 'section' ? `section:${i.sectionId}:${i.ladder}` : i.kind === 'part' ? `part:${i.partId}` : 'showtime'
}

/** Her parts on the mirrored follow-along, in the order they appear in the video. */
export function followAlongParts(save: Pick<SaveData, 'parts' | 'refs'>): MyPart[] {
  const mirrored = new Set(save.refs.filter((r) => r.role === 'mirrored').map((r) => r.id))
  return save.parts.filter((p) => mirrored.has(p.source)).sort((a, b) => a.from - b.from || a.to - b.to || a.createdAt.localeCompare(b.createdAt))
}

export function lessonPath(save: Pick<SaveData, 'sections' | 'parts' | 'refs'> & { routine?: RoutineType }): PathItem[] {
  const routine = routineIn(save)
  const ladders = laddersFor(routine)
  const sections = orderSections(save.sections)
  const lessons: { item: PathItem; need: Need }[] = []
  for (const s of sections) for (const ladder of (['rap', 'dance'] as const).filter((l) => ladders.includes(l))) lessons.push({ item: { kind: 'section', sectionId: s.id, ladder }, need: ladder })
  if (ladders.includes('together')) for (const s of sections) lessons.push({ item: { kind: 'section', sectionId: s.id, ladder: 'together' }, need: 'together' })
  // No grown-up sections yet: her own follow-along parts are the dance lessons.
  if (!sections.length) for (const p of followAlongParts(save)) lessons.push({ item: { kind: 'part', partId: p.id }, need: 'dance' })
  lessons.push({ item: { kind: 'showtime' }, need: 'showtime' })
  const placed = new Set<SkillLessonId>()
  const out: PathItem[] = []
  for (const l of lessons) {
    // With no sections yet, every skill lesson still has its place, before Showtime.
    const needs: Need[] = l.need === 'showtime' ? ['rap', 'dance', 'together', 'showtime'] : [l.need]
    for (const id of needs.flatMap((n) => skillNeeds(routine, n))) {
      if (placed.has(id)) continue
      placed.add(id)
      out.push({ kind: 'skill', id })
    }
    out.push(l.item)
  }
  return out
}

export function isDone(save: Pick<SaveData, 'lessons' | 'progress' | 'celebrated' | 'parts'>, i: PathItem): boolean {
  if (i.kind === 'skill') return save.lessons.done.includes(i.id)
  if (i.kind === 'showtime') return save.celebrated.firstShowtime
  if (i.kind === 'part') {
    const p = save.parts.find((x) => x.id === i.partId)
    return !!p && partFinished(p)
  }
  const p = save.progress[i.sectionId]?.[i.ladder]
  return !!p && LADDERS[i.ladder].every((s) => p.done.includes(s.id))
}

/** The skill lessons something needs that she hasn't done yet, in path order. */
export function skillsDue(save: Pick<SaveData, 'lessons'> & { routine?: RoutineType }, need: Need): SkillLessonId[] {
  return skillNeeds(routineIn(save), need).filter((id) => !save.lessons.done.includes(id))
}

/** The first lesson on the path she hasn't finished. */
export function nextUp(save: SaveData): PathItem | null {
  return lessonPath(save).find((i) => !isDone(save, i)) ?? null
}

const usable = (r: Reference) => (r.kind === 'youtube' ? !!r.youtubeId : !!r.mediaId)

/** The tutorial with counts covers the chorus and the dance break; the full one covers the rest. */
export function tutorialRoles(section: Pick<Section, 'name'>): RefRole[] {
  return /chorus|dance ?break/i.test(section.name) && !/pre-?chorus|post-?chorus/i.test(section.name) ? ['tutorialParts', 'tutorialFull'] : ['tutorialFull', 'tutorialParts']
}

const VIDEO_ROLES: Record<LadderId, (s: Section) => RefRole[]> = {
  rap: () => ['listen', 'original', 'slow'],
  dance: (s) => tutorialRoles(s),
  together: () => ['mirrored'],
}

/**
 * The video a section lesson shows: one marked on this section if there is one (it starts there),
 * else the right one for the ladder from its start. No marks are ever needed.
 */
export function sectionLessonVideo(save: Pick<SaveData, 'refs'>, section: Section, ladder: LadderId): { ref: Reference; start: number } | null {
  const roles = VIDEO_ROLES[ladder](section)
  const candidates = roles.flatMap((role) => save.refs.filter((r) => r.role === role && usable(r)))
  // Marked (or given a chapter time) on this section: the usual order of preference, as in 1.1.
  const preferred = (ladder === 'dance' ? (['tutorialParts', 'tutorialFull'] as RefRole[]) : roles).flatMap((role) => save.refs.filter((r) => r.role === role && usable(r)))
  const marked = preferred.find((r) => section.refs[r.id]?.start != null)
  if (marked) return { ref: marked, start: section.refs[marked.id]!.start! }
  const first = candidates[0]
  return first ? { ref: first, start: 0 } : null
}

/** What a section lesson needs that setup hasn't covered yet (as wizard steps). */
export function lessonGaps(save: SaveData, sectionId: string, ladder: LadderId): WizardStep[] {
  const s = save.sections.find((x) => x.id === sectionId)
  if (!s) return []
  const gaps: WizardStep[] = []
  if (!save.track.mediaId && !save.track.standInYoutubeId) gaps.push('track')
  if (ladder === 'rap' && !s.lines.length) gaps.push('lines')
  if (!spanOf(s.track)) gaps.push('starts')
  return gaps
}
