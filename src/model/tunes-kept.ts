/**
 * The tunes a grown-up has kept for her lines (version 1.16). Only a kept tune is ever something she is
 * measured against, so a doubtful one is dropped whole, and nothing here is ever about how she sang.
 */
import { TUNE_BY, type Line, type LineTune, type SaveData, type Section, type TuneBy, type TuneNote } from '../storage/schema'
import { round2 } from './timing'
import { sameWords } from './tune'

/** The lowest and highest notes a tune may have (MIDI): well outside any singer. */
const LOWEST = 30
const HIGHEST = 100
/** More notes than this isn't one line. */
const MOST_NOTES = 120

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** A tune as it was stored, or null when any part of it makes no sense. */
export function cleanTune(v: unknown): LineTune | null {
  if (typeof v !== 'object' || v === null) return null
  const { by, notes, at, on, words } = v as Record<string, unknown>
  if (!(TUNE_BY as readonly unknown[]).includes(by) || !Array.isArray(notes) || !notes.length || notes.length > MOST_NOTES) return null
  const clean: TuneNote[] = []
  for (const n of notes as unknown[]) {
    if (!Array.isArray(n) || n.length !== 3 || !n.every(finite)) return null
    const [start, length, semitone] = n as TuneNote
    if (start < 0 || length <= 0 || !Number.isInteger(semitone) || semitone < LOWEST || semitone > HIGHEST) return null
    if (clean.length && start < clean[clean.length - 1][0]) return null
    clean.push([start, length, semitone])
  }
  return { by: by as TuneBy, notes: clean, at: finite(at) ? at : null, on: typeof on === 'string' ? on : '', ...(typeof words === 'string' ? { words } : {}) }
}

/** Which music a tune was heard against: the video, or the file by its name and length (loading it again gives it a new id). */
export function tuneMusic(d: Pick<SaveData, 'track'>): string {
  const t = d.track
  return t.mediaId ? `file:${t.fileName}:${Math.round(t.duration ?? 0)}` : `yt:${t.standInYoutubeId}`
}

export const tuned = (s: Pick<Section, 'lines'>): Line[] => s.lines.filter((l) => l.tune)

type Kept = Pick<SaveData, 'sections' | 'track'>
const sameNotes = (a: LineTune | undefined, b: LineTune | undefined): boolean => JSON.stringify(a?.notes) === JSON.stringify(b?.notes)

/** The other lines with this line's words that have its tune, or that have none (`open`). Never one of `but`. */
function twins(d: Kept, line: Line, open: boolean, but: ReadonlySet<string> = new Set()): { line: Line; section: Section }[] {
  return d.sections.flatMap((section) =>
    section.lines.filter((l) => l !== line && !but.has(l.id) && sameWords(l.lyric, line.lyric) && ((open && !l.tune) || (!!l.tune && sameNotes(l.tune, line.tune)))).map((l) => ({ line: l, section })),
  )
}

const parts = (own: Section | undefined, others: readonly { section: Section }[]): string[] => [...new Set(others.filter((o) => o.section !== own).map((o) => o.section.name))]

const find = (d: Kept, lineId: string): Line | null => d.sections.flatMap((s) => s.lines).find((l) => l.id === lineId) ?? null

/**
 * Keep a line's tune, and the same for every line with the same words that has none or had this one's.
 * Gives the names of the other parts it was kept in. `early`: its first note is this long before the line's start.
 * `but`: lines with a tune of their own on the way, which it must not be copied over.
 */
export function keepTune(d: Kept, lineId: string, by: TuneBy, notes: readonly TuneNote[], early = 0, but?: ReadonlySet<string>): string[] {
  const line = find(d, lineId)
  if (!line) return []
  const others = twins(d, line, true, but)
  const on = tuneMusic(d)
  for (const l of [line, ...others.map((o) => o.line)])
    l.tune = { by, notes: notes.map(([start, length, semitone]) => [round2(start), round2(length), semitone]), at: l.time == null ? null : round2(Math.max(0, l.time - early)), on, words: l.lyric }
  return parts(d.sections.find((s) => s.lines.includes(line)), others)
}

/**
 * Lines of other parts that have this line's words but answer to another line here that has a tune of its own
 * (`own`): a chorus may end its first and third line differently, and does so again when it comes back. Told only
 * when a part has the words as often as this one.
 */
export function answerOthers(d: Kept, lineId: string, own: ReadonlySet<string>): string[] {
  const line = find(d, lineId)
  if (!line) return []
  const same = (s: Section) => s.lines.filter((l) => sameWords(l.lyric, line.lyric))
  const part = d.sections.find((s) => s.lines.includes(line))!
  const here = same(part)
  return d.sections.flatMap((s) => {
    const there = s === part ? [] : same(s)
    return there.length === here.length ? there.filter((_, i) => here[i] !== line && own.has(here[i].id)).map((l) => l.id) : []
  })
}

/** Its words were changed to others since the tune was kept: the tune may no longer be right. */
export const otherWords = (l: Line): boolean => l.tune?.words !== undefined && !sameWords(l.tune.words, l.lyric)

/** Take a line's tune away, and its copies. Gives the names of the other parts it was taken from. */
export function clearTune(d: Kept, lineId: string): string[] {
  const line = find(d, lineId)
  if (!line?.tune) return []
  const others = twins(d, line, false)
  for (const o of others) delete o.line.tune
  delete line.tune
  return parts(d.sections.find((s) => s.lines.includes(line)), others)
}

/** A line tapped again within this long of where its tune was kept is still in the same place (seconds). */
const SAME_PLACE = 0.6

/**
 * Where a line's tune starts in her music as it is now: where it was heard, or the line's own start once the line
 * has moved in other music. One from the keys or sung in was never heard in the music, so it goes with its line.
 */
export function tuneAt(d: Kept, l: Line): number | null {
  const at = l.tune?.at ?? null
  if (at == null || l.time == null) return at ?? l.time
  if (l.tune!.by === 'keys' || l.tune!.by === 'sung') return l.time
  return l.tune!.on === tuneMusic(d) || Math.abs(at - l.time) <= SAME_PLACE ? at : l.time
}

/** Her music is not what the tunes were heard against: it may be in another key. */
export function musicMoved(d: Kept): boolean {
  const now = tuneMusic(d)
  return d.sections.some((s) => s.lines.some((l) => l.tune && l.tune.on !== now))
}

/** A grown-up has heard them with the new music, and they still fit. */
export function takeMusicAsIs(d: Kept): void {
  const now = tuneMusic(d)
  for (const s of d.sections)
    for (const l of s.lines)
      if (l.tune) {
        l.tune.at = tuneAt(d, l)
        l.tune.on = now
      }
}

/** The middle note of a line is played from here up to an octave higher: where a child sings easily (B3 to A♯4). */
export const TONE_LOW = 59
export const TONE_HIGH = TONE_LOW + 12

/** A line moved by whole octaves to where a child can sing it. Any octave counts when she sings it back. */
export function inHerOctave(notes: readonly TuneNote[]): TuneNote[] {
  if (!notes.length) return []
  const middle = notes.map((n) => n[2]).sort((a, b) => a - b)[Math.floor(notes.length / 2)]
  const up = -Math.floor((middle - TONE_LOW) / 12) * 12
  return notes.map(([start, length, semitone]) => [start, length, semitone + up])
}
