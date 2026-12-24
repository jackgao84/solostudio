/**
 * The setup wizard's logic (version 1.2), pure so the checks can read it.
 *  - The lines box: each section headed by its name in square brackets, then its lines, with an
 *    optional meaning line ("= …") under any line. A line with a meaning is Korean said by sound.
 *  - Section starts from taps on one play of her track: each section ends where the next begins.
 *  - Lines spread evenly through their section as a first guess.
 *  - The click a grown-up checks the beat against.
 * The app is usable once her track, her lines and the section starts are in; nothing else is required.
 *
 * Version 1.11: all three can fill in by themselves. The song's karaoke video is her music (a file can
 * still take its place), the words come with their times (find-words.ts), and one tap lines them up
 * with that music.
 */
import { setupAlreadyDone } from '../storage/migrate'
import { REQUIRED_WIZARD_STEPS, WIZARD_STEPS, type Line, type Marks, type SaveData, type Section, type Track, type WizardStep } from '../storage/schema'
import { standardSection } from '../content/narration'
import type { FoundSection } from './find-words'
import { wordsOf } from './sync'
import { MIN_SECTION, round2, spanOf, type Span } from './timing'
import { sameWords } from './tune'

export interface ParsedLine {
  lyric: string
  meaning: string
}
export interface ParsedSection {
  name: string
  lines: ParsedLine[]
}

const HEADER = /^\s*\[\s*(.+?)\s*\]\s*$/
const MEANING = /^\s*=\s*(.*?)\s*$/

/** The box's words, read into sections. Problems are said plainly (and nothing is saved). */
export function parseSongText(text: string): { sections: ParsedSection[]; problems: string[] } {
  const sections: ParsedSection[] = []
  const problems: string[] = []
  const rows = text.split(/\r?\n/)
  rows.forEach((raw, i) => {
    if (!raw.trim()) return
    const head = HEADER.exec(raw)
    if (head) {
      sections.push({ name: standardSection(head[1]) ?? head[1].replace(/\s+/g, ' '), lines: [] })
      return
    }
    const current = sections.at(-1)
    const meaning = MEANING.exec(raw)
    if (meaning) {
      const line = current?.lines.at(-1)
      if (!line) problems.push(`Line ${i + 1}: a meaning line (starting with =) needs a line above it.`)
      else line.meaning = meaning[1]
      return
    }
    if (!current) {
      problems.push(`Line ${i + 1}: put a section name in square brackets, like [Verse 1], before the first line.`)
      return
    }
    current.lines.push({ lyric: raw.trim().replace(/\s+/g, ' '), meaning: '' })
  })
  if (!sections.length && !problems.length) problems.push('Paste her lines, with each section’s name in square brackets above its lines.')
  return { sections, problems }
}

/** The box as it would look for these sections (so saved lines can be edited the same way). */
export function songText(sections: readonly Section[]): string {
  return sections
    .map((s) => [`[${s.name}]`, ...s.lines.flatMap((l) => [l.lyric, ...(l.meaning ? [`= ${l.meaning}`] : [])])].join('\n'))
    .join('\n\n')
}

const key = (name: string) => name.trim().toLowerCase()

/**
 * Which of the old lines each new one is, each used once: the same words in the same place first, then anywhere;
 * then the same words with another comma, capital or space.
 */
function sameLines(old: readonly Line[], now: readonly { lyric: string }[]): (Line | undefined)[] {
  const left = new Set(old)
  const out: (Line | undefined)[] = now.map(() => undefined)
  const look = (same: (a: string, b: string) => boolean, here: boolean) =>
    now.forEach((l, i) => {
      if (out[i]) return
      const was = here ? [old[i]].filter((x) => x && left.has(x) && same(x.lyric, l.lyric))[0] : [...left].find((x) => same(x.lyric, l.lyric))
      if (!was) return
      out[i] = was
      left.delete(was)
    })
  for (const same of [(a: string, b: string) => a === b, sameWords]) for (const here of [true, false]) look(same, here)
  return out
}

/**
 * The sections after saving the box: a section with the same name keeps its id, its marks and so
 * everything she has done in it; a line that is still there keeps its breaths, timing and tune, also when only a
 * comma or a capital was put right. Sections not in the box are kept as they are (a grown-up deletes those in
 * Sections).
 */
export function applySongText(save: Pick<SaveData, 'sections'>, parsed: readonly ParsedSection[], now: Date): Section[] {
  const old = new Map(save.sections.map((s) => [key(s.name), s]))
  const used = new Set<string>()
  const stamp = now.getTime().toString(36)
  const out: Section[] = parsed.map((p, si) => {
    const was = old.get(key(p.name))
    const id = was?.id ?? `sec-${stamp}-${si + 1}`
    used.add(id)
    const kept = sameLines(was?.lines ?? [], p.lines)
    const lines: Line[] = p.lines.map((l, li) => {
      const same = kept[li]
      const words = wordsOf(l.lyric).length
      return {
        id: same?.id ?? `${id}-l${li + 1}-${stamp}`,
        lyric: l.lyric,
        lang: l.meaning ? 'ko' : (same?.lang ?? 'en'),
        meaning: l.meaning,
        breaths: (same?.breaths ?? []).filter((b) => b < words - 1),
        time: same?.time ?? null,
        ...(same?.tune ? { tune: same.tune } : {}),
      }
    })
    return was ? { ...was, name: p.name, lines } : { id, name: p.name, lines, track: { start: null, end: null }, refs: {}, createdAt: new Date(now.getTime() + si).toISOString() }
  })
  return [...out, ...save.sections.filter((s) => !used.has(s.id))]
}

/** Section marks from a tap as each section started: each ends where the next begins. */
export function startsFromTaps(taps: readonly number[], duration: number | null): Marks[] {
  return taps.map((t, i) => ({ start: round2(t), end: i + 1 < taps.length ? round2(taps[i + 1]) : duration != null ? round2(duration) : null }))
}

/** Move section i's start (and the end of the section before it) by delta, never past a neighbour. */
export function nudgeStart(marks: readonly Marks[], i: number, delta: number, duration: number | null): Marks[] {
  const out = marks.map((m) => ({ ...m }))
  const m = out[i]
  if (m?.start == null) return out
  const lo = i > 0 && out[i - 1].start != null ? out[i - 1].start! + MIN_SECTION : 0
  const hiEnd = m.end ?? duration ?? Infinity
  const hi = hiEnd - MIN_SECTION
  const next = round2(Math.min(hi, Math.max(lo, m.start + delta)))
  m.start = next
  if (i > 0) out[i - 1].end = next
  return out
}

/** How far outside its section a line may be after the section's start or end was nudged (seconds). */
const SLACK = 0.75
/** In an older save, evenly timed lines are a guess when the section was nudged by no more than this since (seconds). */
const NUDGED = 0.3

/** A first guess at line timing: the section's lines evenly through it. */
export function spreadLines(n: number, span: Span): number[] {
  if (n <= 0) return []
  const step = (span.end - span.start) / n
  return Array.from({ length: n }, (_, i) => round2(span.start + i * step))
}

/**
 * A section's line times are only that first guess: too rough to cut a tune at (version 1.16). A save from before
 * the app wrote that down is read by its times: evenly apart, whatever a nudge did to the section's own start or
 * end since. Tapping along settles it either way.
 */
export function onlyGuessed(s: Pick<Section, 'lines' | 'track' | 'guessed'>): boolean {
  if (s.guessed !== undefined) return s.guessed
  const times = s.lines.map((l) => l.time)
  if (times.length < 2 || times.some((t) => t == null)) return false
  const span = spanOf(s.track)
  if (!span || times[0]! - span.start > NUDGED + 0.01) return false
  const gaps = times.slice(1).map((t, i) => t! - times[i]!)
  const rest = span.end - times[times.length - 1]!
  const even = (some: readonly number[]) => some.every((g) => Math.abs(g - some[0]) < 0.022)
  // A nudge of the start moves the first line; one of the end moves none, so the last line's share of it may differ.
  if (gaps.length > 2) return even(gaps.slice(1)) && Math.abs(rest - gaps[1]) <= NUDGED + 0.01
  return even([...gaps.slice(gaps.length - 1), rest])
}

/** Her track, her lines and where each section starts: enough to practise. */
export function setupUsable(save: Pick<SaveData, 'track' | 'sections'>): boolean {
  return hasMusic(save.track) && save.sections.some((s) => s.lines.length > 0) && save.sections.every((s) => !!spanOf(s.track))
}

// ---- A song that sets itself up (version 1.11) ----------------------------------------------------

/** Her music is there: her own file, or this song's karaoke video chosen as it (any other stand-in is only that). */
export function hasMusic(t: Pick<Track, 'mediaId' | 'playAlong' | 'standInYoutubeId'>): boolean {
  return !!t.mediaId || (!!t.playAlong && !!t.standInYoutubeId)
}

const timed = (d: Pick<SaveData, 'sections'>) => d.sections.some((s) => s.track.start != null)

/** This song's karaoke video, if it has one that can be her music. */
export function karaokeOf(d: Pick<SaveData, 'refs'>): string | null {
  return d.refs.find((r) => r.role === 'karaoke' && r.kind === 'youtube' && r.youtubeId)?.youtubeId ?? null
}

/** Play the song's karaoke video as her music. Her own file, once loaded, is always used instead. */
export function useKaraoke(d: Pick<SaveData, 'refs' | 'track' | 'sections' | 'wizard'>): boolean {
  const id = karaokeOf(d)
  if (!id) return false
  if (d.track.standInYoutubeId !== id || !d.track.playAlong) musicChanged(d)
  d.track.standInYoutubeId = id
  d.track.playAlong = true
  return true
}

/** After the song's videos change: her music follows its karaoke video, and stops if there is none. */
export function followKaraoke(d: Pick<SaveData, 'refs' | 'track' | 'sections' | 'wizard'>): void {
  if (!d.track.playAlong || useKaraoke(d)) return
  delete d.track.playAlong
  d.track.standInYoutubeId = ''
}

/** Other music starts at another moment, so sections that already have their times need lining up with it. */
export function musicChanged(d: Pick<SaveData, 'sections' | 'wizard'>): void {
  if (timed(d)) d.wizard.lineUp = true
}

export function needsLineUp(d: Pick<SaveData, 'wizard' | 'sections'>): boolean {
  return !!d.wizard.lineUp && timed(d)
}

/** Put the words found into a song that has none: its sections, their lines and, when they came with them, their times. */
export function fillWords(d: Pick<SaveData, 'sections' | 'wizard'>, found: readonly FoundSection[], now: Date): void {
  const all = applySongText({ sections: [] }, found.map((s) => ({ name: s.name, lines: s.lines.map((l) => ({ lyric: l.text, meaning: '' })) })), now)
  d.sections = all.map((s, i) => ({
    ...s,
    track: { start: found[i].start, end: found[i].end },
    ...(found[i].lines.every((l) => l.at != null) ? { guessed: false } : {}),
    lines: s.lines.map((l, k) => ({ ...l, lang: found[i].lines[k].ko ? 'ko' : 'en', time: found[i].lines[k].at })),
  }))
  d.wizard.done = d.wizard.done.filter((s) => s !== 'timing')
  delete d.wizard.lineUp
  if (!timed(d)) return
  d.wizard.done.push('timing')
  d.wizard.lineUp = true
}

/** The first line sung, which is what the one tap waits for (or the first section, if its lines have no times). */
export function firstLine(d: Pick<SaveData, 'sections'>): { text: string; at: number } | null {
  const l = d.sections.flatMap((s) => s.lines).filter((x) => x.time != null).sort((a, b) => a.time! - b.time!)[0]
  if (l) return { text: l.lyric, at: l.time! }
  const s = d.sections.filter((x) => x.track.start != null).sort((a, b) => a.track.start! - b.track.start!)[0]
  return s ? { text: s.name, at: s.track.start! } : null
}

/** One tap as the first words start: every section and line moves with it; the last ends with the music. */
export function lineUp(d: Pick<SaveData, 'sections' | 'wizard'>, at: number, duration: number | null): void {
  const first = firstLine(d)
  if (!first) return
  const by = at - first.at
  const move = (t: number | null) => (t == null ? null : round2(Math.max(0, t + by)))
  const last = d.sections.reduce((a, s) => ((s.track.start ?? -1) > (a?.track.start ?? -1) ? s : a), d.sections[0])
  for (const s of d.sections) {
    s.track = { start: move(s.track.start), end: s === last && duration ? round2(duration) : move(s.track.end) }
    for (const l of s.lines) {
      l.time = move(l.time)
      if (l.tune) l.tune.at = move(l.tune.at)
    }
  }
  delete d.wizard.lineUp
}

const still = (times: readonly (number | null)[], span: Span): boolean => times.length > 0 && times.every((t) => t != null && t >= span.start - SLACK && t <= span.end + SLACK)

/**
 * Line times after a section's start or end moved: the exact ones are kept (held inside the section)
 * when it was only nudged; otherwise, or with none, they are spread evenly as a first guess.
 */
export function fitLines(times: readonly (number | null)[], span: Span): number[] {
  return still(times, span) ? times.map((t) => round2(Math.min(span.end, Math.max(span.start, t!)))) : spreadLines(times.length, span)
}

/** The same for a section after its start or end was tapped or nudged; it remembers when its times are only a guess. */
export function fitSection(s: Section): void {
  const span = spanOf(s.track)
  if (!span || !s.lines.length) return
  const times = s.lines.map((l) => l.time)
  if (!still(times, span)) s.guessed = true
  fitLines(times, span).forEach((t, k) => (s.lines[k].time = t))
}

/** The wizard steps that are done: the required ones from what's there, the optional ones when a grown-up did them. */
export function stepsDone(save: SaveData): WizardStep[] {
  const fromData = setupAlreadyDone(save as unknown as Record<string, unknown>).filter((s) => REQUIRED_WIZARD_STEPS.includes(s))
  return WIZARD_STEPS.filter((s) => fromData.includes(s) || save.wizard.done.includes(s))
}

/** The click to check the beat against: every beat from `from` to `to`, the 1 of each bar marked. */
export function clickTimes(t: { bpm: number; offset: number }, from: number, to: number): { at: number; one: boolean }[] {
  const beat = 60 / t.bpm
  const first = Math.ceil((from - t.offset) / beat - 1e-9)
  const out: { at: number; one: boolean }[] = []
  for (let k = first; ; k++) {
    const at = Math.round((t.offset + k * beat) * 1000) / 1000
    if (at > to + 1e-9) break
    if (at >= from - 1e-9) out.push({ at, one: ((k % 4) + 4) % 4 === 0 })
  }
  return out
}
