/**
 * Songs as projects (version 1.9). Typing a song makes it a project: it joins her library with its
 * videos in place and is the one being set up. Every song says how far it has got: its name, its
 * videos, her track, her lines, where each section starts and the show date. The first three wizard
 * steps still decide when she can practise; missing videos or a missing date never hold a song back.
 * Pure, so the checks can read it.
 *
 * Version 1.11: a song can come with its music (the karaoke video), its words and their times; what is
 * left is then one tap to line them up (`lineUp`), which never holds up her practice either.
 *
 * Version 1.17.1: no show is needed. A song is all set without a date; one is only counted while a show is coming.
 */
import { DEFAULT_HOLIDAY_MINUTES, DEFAULT_SCHOOL_MINUTES, type PlanSettings, type SaveData, type Song } from '../storage/schema'
import { packFromPicks, SEARCHES, type Picks } from './find-videos'
import { packRefs } from './song-pack'
import { followKaraoke, hasMusic, needsLineUp } from './setup'
import { addSong, pickSong, songList } from './songs'
import { spanOf } from './timing'

export const PROJECT_STEPS = ['song', 'videos', 'track', 'lines', 'starts', 'date'] as const
export type ProjectStep = (typeof PROJECT_STEPS)[number]

export interface Project {
  id: string
  name: string
  current: boolean
  done: ProjectStep[]
  /** The step to do next (videos are never asked for here: they fill in by themselves, or later). */
  next: 'track' | 'lines' | 'starts' | 'lineUp' | 'date' | null
  /** Her track, her lines and every section's start: enough to practise. */
  ready: boolean
}

/** A show still to come (today counts). A show that has been is not the date to plan for. */
export function showAhead(d: Pick<SaveData, 'show'>, today: string): boolean {
  return !!d.show && d.show.date >= today
}

/** The show to plan for. What isn't given stays as it was, or starts at the usual minutes a day. */
export function setShow(d: Pick<SaveData, 'show' | 'plan'>, show: { name: string; date: string }, today: string, plan: Partial<PlanSettings> = {}): void {
  d.show = { name: show.name.trim() || 'the show', date: show.date }
  d.plan = {
    holidayStart: d.plan?.holidayStart ?? null,
    holidayEnd: d.plan?.holidayEnd ?? null,
    schoolMinutes: d.plan?.schoolMinutes ?? DEFAULT_SCHOOL_MINUTES,
    holidayMinutes: d.plan?.holidayMinutes ?? DEFAULT_HOLIDAY_MINUTES,
    lightWeekday: d.plan?.lightWeekday ?? 6,
    ...plan,
    startDate: d.plan?.startDate && d.plan.startDate <= today ? d.plan.startDate : today,
  }
}

function stepsOf(s: Pick<Song, 'track' | 'refs' | 'sections' | 'wizard'>, dated: boolean): ProjectStep[] {
  const done: ProjectStep[] = ['song']
  if (s.refs.some((r) => (r.kind === 'youtube' ? !!r.youtubeId : !!r.mediaId))) done.push('videos')
  if (hasMusic(s.track)) done.push('track')
  if (s.sections.some((x) => x.lines.length > 0)) done.push('lines')
  if (s.sections.length > 0 && !needsLineUp(s) && s.sections.every((x) => !!spanOf(x.track))) done.push('starts')
  if (dated) done.push('date')
  return done
}

/** Every song and how far its setup has got, in the order they were added. */
export function projects(d: SaveData, today: string): Project[] {
  const dated = showAhead(d, today)
  return songList(d).map((s) => {
    const song = s.current ? d : d.songs.find((x) => x.id === s.id)!
    const done = stepsOf(song, dated)
    const step = (['track', 'lines', 'starts', 'date'] as const).find((x) => !done.includes(x)) ?? null
    const next = step === 'starts' && needsLineUp(song) && song.sections.every((x) => !!spanOf(x.track)) ? 'lineUp' : step
    return { id: s.id, name: s.name, current: s.current, done, next, ready: next === null || next === 'date' || next === 'lineUp' }
  })
}

export function currentProject(d: SaveData, today: string): Project {
  return projects(d, today).find((p) => p.current)!
}

/** What a grown-up still has to do before a song is all set. Never the show date: a song doesn't need a show (1.17.1). */
export function stepsLeft(p: Pick<Project, 'done'>): ProjectStep[] {
  return (['track', 'lines', 'starts'] as const).filter((x) => !p.done.includes(x))
}

/** The steps a song's dots stand for: its own five, and the show date while there is one. */
export function stepsShown(p: Pick<Project, 'done'>): ProjectStep[] {
  return PROJECT_STEPS.filter((x) => x !== 'date' || p.done.includes('date'))
}

/** A new song with its videos in place, picked as the one being worked on. */
export function startSong(d: SaveData, name: string, picks: Picks, now: Date = new Date()): Song {
  const song = addSong(d, name, now)
  song.refs = packRefs(packFromPicks(song.name, picks))
  pickSong(d, song.id, now)
  return song
}

/**
 * Put these videos on the song being worked on, one per kind or none. A video that stays the same
 * keeps everything about it; a swapped one loses its marks, since its timing is different. Videos a
 * grown-up added under their own name stay.
 */
export function setSongVideos(d: Pick<SaveData, 'refs' | 'sections' | 'track' | 'wizard'>, picks: Picks): void {
  const kinds = new Set<string>(SEARCHES.map((s) => s.role))
  const wanted = packRefs(packFromPicks('', picks)).map((r) => d.refs.find((x) => x.role === r.role && x.youtubeId === r.youtubeId) ?? r)
  const others = d.refs.filter((r) => !kinds.has(r.role))
  const kept = new Set(d.refs.filter((r) => wanted.includes(r)).map((r) => r.id))
  for (const r of d.refs) if (kinds.has(r.role) && !kept.has(r.id)) for (const s of d.sections) delete s.refs[r.id]
  d.refs = [...wanted, ...others]
  followKaraoke(d)
}
