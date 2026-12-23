/**
 * What the words lookup answers, made of placeholders only: a song as blocks of lines, with the time
 * each line starts, in the shape lrclib.net gives (timed lines as text, and the same lines with an
 * empty line between blocks).
 */
import { lyricLine } from './placeholders'

export interface Block {
  /** Whose lines these are: two blocks of the same name have the same words. */
  of: string
  lines: number
  /** When the first line starts, and the seconds from one line to the next. */
  at: number
  every?: number
  /** When the singing stops, if the lookup marks it (an empty timed line). */
  quiet?: number
}

const stamp = (t: number) => `[${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(2).padStart(5, '0')}]`

export function foundWords(blocks: Block[], opts: { id?: number; title?: string; singer?: string; length?: number; timed?: boolean; instrumental?: boolean } = {}) {
  const timed = blocks.flatMap((b) => [...Array.from({ length: b.lines }, (_, i) => `${stamp(b.at + i * (b.every ?? 4))} ${lyricLine(i + 1, b.of)}`), ...(b.quiet != null ? [`${stamp(b.quiet)} `] : [])])
  const plain = blocks.map((b) => Array.from({ length: b.lines }, (_, i) => lyricLine(i + 1, b.of)).join('\n')).join('\n\n')
  return {
    id: opts.id ?? 1,
    trackName: opts.title ?? 'Test Song',
    artistName: opts.singer ?? 'Test Singer',
    duration: opts.length ?? 140,
    instrumental: opts.instrumental ?? false,
    plainLyrics: opts.instrumental ? null : plain,
    syncedLyrics: opts.timed === false || opts.instrumental ? null : timed.join('\n'),
  }
}

/** A whole song: two verses, a pre-chorus and chorus after each, a dance break, a bridge, a last chorus. */
export const WHOLE_SONG: Block[] = [
  { of: 'Verse 1', lines: 4, at: 10 },
  { of: 'Build', lines: 2, at: 26 },
  { of: 'Chorus', lines: 4, at: 34 },
  { of: 'Verse 2', lines: 4, at: 50 },
  { of: 'Build', lines: 2, at: 66 },
  { of: 'Chorus', lines: 4, at: 74, quiet: 90 },
  { of: 'Bridge', lines: 4, at: 106 },
  { of: 'Chorus', lines: 4, at: 122 },
]
