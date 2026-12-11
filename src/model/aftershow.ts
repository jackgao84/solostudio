/**
 * After the show (version 1.5): what she did to get there, for home's short celebration. The days she
 * practised in the run-up (from the plan's first day to the show date, by the grown-ups' week rule,
 * with the days kept from before the practice log), the parts she learned (every lesson of a section
 * finished, or her own part ticked at every speed) and her stage lights (every rung and every part
 * speed she ticked). Counts of what she did, never how well: nothing here scores the performance.
 */
import { KID_COPY } from '../content/kid'
import type { Reflection, SaveData } from '../storage/schema'
import { PART_SPEEDS } from '../storage/schema'
import { fill } from '../ui/dom'
import { LADDERS } from './ladders'
import { laddersFor, routineIn } from './routine-type'
import { partFinished } from './room'
import { noteDays, practisedOn } from './week'

const A = KID_COPY.afterShow

export interface ShowCelebration {
  daysPractised: number
  partsLearned: number
  lights: number
}

/** The days she practised from the plan's first day to the show date, each once. */
function daysPractised(save: SaveData): number {
  if (!save.show) return 0
  const from = save.plan?.startDate ?? ''
  const to = save.show.date
  const notes = noteDays(save)
  const dates = new Set([...Object.keys(save.activity), ...Object.keys(save.days), ...notes, ...save.practisedDays])
  return [...dates].filter((d) => d >= from && d <= to && (practisedOn(save, d, notes) || save.practisedDays.includes(d))).length
}

export function showCelebration(save: SaveData): ShowCelebration {
  const sections = save.sections.map((s) => save.progress[s.id]).filter((p) => !!p)
  const ladderIds = laddersFor(routineIn(save))
  const rungs = sections.reduce((n, p) => n + ladderIds.reduce((m, l) => m + LADDERS[l].filter((st) => p[l].done.includes(st.id)).length, 0), 0)
  const learned = sections.filter((p) => ladderIds.every((l) => LADDERS[l].every((st) => p[l].done.includes(st.id)))).length
  const speeds = save.parts.reduce((n, part) => n + PART_SPEEDS.filter((sp) => part.done.includes(sp)).length, 0)
  return {
    daysPractised: daysPractised(save),
    partsLearned: learned + save.parts.filter(partFinished).length,
    lights: rungs + speeds,
  }
}

/** Home's lines: one for each count above zero, the singular for one. */
export function celebrationLines(c: ShowCelebration): string[] {
  const line = (n: number, many: string, one: string) => (n <= 0 ? [] : [n === 1 ? one : fill(many, { n })])
  return [...line(c.daysPractised, A.days, A.dayOne), ...line(c.partsLearned, A.parts, A.partOne), ...line(c.lights, A.lights, A.lightOne)]
}

/** Her note after this show (one thing that went well, one to work on), once she has written it. */
export function showReflection(save: Pick<SaveData, 'show' | 'reflections'>): Reflection | null {
  const date = save.show?.date
  return (date && save.reflections.find((r) => r.kind === 'show' && r.target === date)) || null
}
