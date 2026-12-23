/**
 * A song's words, found by themselves (version 1.11): a grown-up types the song and its singer, and
 * lrclib.net, a free lyrics site, answers with the words and when each line is sung. The app splits
 * them into sections, names each one (Verse 1, Pre-chorus, Chorus…) and marks where it starts, so
 * nothing has to be pasted or tapped in one by one. Only the song and singer are sent; the words stay
 * on this iPad, as typed ones do. Nothing is looked up until a grown-up asks. Pure apart from the one
 * request, so the checks can read it.
 *
 * How the names are worked out: words that come round again are the chorus (what comes round most);
 * what comes back just before it is the pre-chorus, just after it the post-chorus; new words after
 * the second chorus are the bridge; the rest are verses. A long gap with no singing is a dance break.
 * Korean lines are written the way they sound, as the app always shows them.
 */
import { hasHangul, soundOut } from './romanize'
import { round2 } from './timing'

export const WORDS_API = 'https://lrclib.net/api/search'
/** How many versions of the words a grown-up can pick from. */
export const VERSIONS = 5
/** How long the site gets to answer: a song never waits on its words for longer. */
export const WAIT_MS = 12_000
/** A gap with no singing at least this long is a part of its own. */
const LONG_GAP = 12
/** A section starts this long before its first word. */
const LEAD = 0.2
/** Neighbouring blocks of the same kind are one section up to this long. */
const LONGEST = 42
/** A block shorter than this, with a line or two, joins its neighbour. */
const SCRAP = 9

export interface TimedLine {
  text: string
  /** When it is sung, in seconds; null when the site has the words only. */
  at: number | null
  /** Korean, written the way it sounds. */
  ko?: true
}

export interface WordsVersion {
  id: string
  title: string
  singer: string
  /** The recording's length in seconds. */
  length: number | null
  lines: TimedLine[]
  /** Which lines start a new block, by index. */
  blocks: number[]
  /** Moments the site marks as the singing stopping. */
  quiet: number[]
  timed: boolean
}

export interface FoundSection {
  name: string
  lines: TimedLine[]
  start: number | null
  end: number | null
}

export type WordsError = 'offline' | 'other'
export interface FoundWords {
  versions: WordsVersion[]
  error: WordsError | null
}

type Fetch = (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>
const web: Fetch = (u) => fetch(u)

const tidy = (s: string) => s.replace(/\s+/g, ' ').trim()

export function wordsUrl(song: string): string {
  return `${WORDS_API}?${new URLSearchParams({ q: tidy(song) }).toString()}`
}

export async function findWords(song: string, fetchFn: Fetch = web): Promise<FoundWords> {
  if (!tidy(song)) return { versions: [], error: null }
  try {
    const answer = (async () => {
      const res = await fetchFn(wordsUrl(song))
      return res.ok ? { json: await res.json() } : null
    })()
    const r = await Promise.race([answer, new Promise<null>((done) => setTimeout(() => done(null), WAIT_MS))])
    return r ? { versions: bestWords(parseWords(r.json), song), error: null } : { versions: [], error: 'other' }
  } catch (err) {
    return { versions: [], error: err instanceof SyntaxError ? 'other' : 'offline' }
  }
}

// ---- Reading the answer ------------------------------------------------------------------------

const STAMP = /^\s*((?:\[\d+:\d+(?:[.:]\d+)?\]\s*)+)(.*)$/
/** A line that only names a part or marks music: "[Chorus]", "(Instrumental)", a music note. */
const NOT_SUNG = /^(?:\[[^\]]*\]|\((?:instrumental|music|interlude)[^)]*\)|[♪♫*~\s.-]*)$/i
/** A line as she reads it: tidied, and Korean written the way it sounds. */
const sung = (text: string): Pick<TimedLine, 'text' | 'ko'> => (hasHangul(text) ? { text: tidy(soundOut(text)), ko: true } : { text: tidy(text) })
const norm = (s: string) => s.toLowerCase().replace(/[’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

export function parseWords(json: unknown): WordsVersion[] {
  if (!Array.isArray(json)) return []
  return json.flatMap((x) => {
    const r = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>
    if (r.instrumental === true) return []
    const plain = typeof r.plainLyrics === 'string' ? r.plainLyrics : ''
    const synced = typeof r.syncedLyrics === 'string' ? r.syncedLyrics : ''
    const { lines: timed, quiet } = parseTimed(synced)
    const blocksOf = parsePlain(plain)
    const lines: TimedLine[] = timed.length ? timed : blocksOf.flat().map((text) => ({ ...sung(text), at: null }))
    if (!lines.length) return []
    return [
      {
        id: String(r.id ?? ''),
        title: tidy(String(r.trackName ?? '')),
        singer: tidy(String(r.artistName ?? '')),
        length: typeof r.duration === 'number' && r.duration > 0 ? r.duration : null,
        lines,
        blocks: blockStarts(lines, blocksOf, quiet),
        quiet,
        timed: timed.length > 0,
      },
    ]
  })
}

function parseTimed(text: string): { lines: (TimedLine & { at: number })[]; quiet: number[] } {
  const lines: (TimedLine & { at: number })[] = []
  const quiet: number[] = []
  for (const raw of text.split(/\r?\n/)) {
    const m = STAMP.exec(raw)
    if (!m) continue
    for (const t of m[1].matchAll(/\[(\d+):(\d+)(?:[.:](\d+))?\]/g)) {
      const at = round2(Number(t[1]) * 60 + Number(t[2]) + (t[3] ? Number(`0.${t[3]}`) : 0))
      if (NOT_SUNG.test(m[2])) quiet.push(at)
      else lines.push({ ...sung(m[2]), at })
    }
  }
  return { lines: lines.sort((a, b) => a.at - b.at), quiet: quiet.sort((a, b) => a - b) }
}

function parsePlain(text: string): string[][] {
  const out: string[][] = [[]]
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim() || NOT_SUNG.test(raw)) out.push([])
    else out.at(-1)!.push(tidy(raw))
  }
  return out.filter((b) => b.length)
}

/** Where blocks start: the site's own blank lines if they fit the timed lines, else the quiet gaps. */
function blockStarts(lines: TimedLine[], blocks: string[][], quiet: number[]): number[] {
  if (blocks.length > 1 && blocks.reduce((n, b) => n + b.length, 0) === lines.length) {
    let i = 0
    return blocks.map((b) => (i += b.length) - b.length)
  }
  const gaps = lines.slice(1).map((l, i) => (l.at ?? 0) - (lines[i].at ?? 0))
  const usual = median(gaps.filter((g) => g > 0)) || 4
  return [0, ...lines.flatMap((l, i) => (i && l.at != null && (gaps[i - 1] >= Math.max(6, usual * 1.9) || quiet.some((q) => q > lines[i - 1].at! && q < l.at!)) ? [i] : []))]
}

function median(x: number[]): number {
  if (!x.length) return 0
  const s = [...x].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]
}

// ---- Which version ------------------------------------------------------------------------------

const OTHER_TAKE = /remix|sped ?up|slowed|nightcore|karaoke|instrumental|\blive\b|acoustic|cover|8d|demo|parody|edit\b|mashup/i
/** Written in letters an English reader can sound out (accents included). */
const readable = (v: WordsVersion) => v.lines.filter((l) => /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(l.text)).length <= v.lines.length * 0.1

/**
 * What to call the song (1.12): the site's own name for it when that is just what was typed without
 * the singer, else what was typed. The site often titles a song "Singer - Song", so the singer comes
 * off; if the best version's title is still untidy, the same singer's next one is tried.
 */
export function songNameFrom(typed: string, versions: readonly Pick<WordsVersion, 'title' | 'singer'>[]): string {
  const singer = norm(versions[0]?.singer ?? '')
  for (const v of versions) {
    if (norm(v.singer) !== singer) continue
    const before = /^(.+?)\s*[-–|]\s*(.+)$/.exec(v.title)
    const after = /^(.+)\s+[-–|]\s+(.+?)$/.exec(v.title)
    const title = before && norm(before[1]) === singer ? before[2] : after && norm(after[2]) === singer ? after[1] : v.title
    const name = norm(title)
    if (name && ` ${norm(typed)} `.includes(` ${name} `) && !(singer && ` ${name} `.includes(` ${singer} `))) return title.trim()
  }
  return typed
}

/** The versions worth offering, the best first; the same words are offered once. */
export function bestWords(list: readonly WordsVersion[], typed: string): WordsVersion[] {
  const want = new Set(norm(typed).split(' '))
  const usual = median(list.flatMap((v) => (v.length ? [v.length] : [])))
  const score = (v: WordsVersion) => {
    const said = new Set(norm(`${v.title} ${v.singer}`).split(' '))
    const title = norm(v.title).split(' ')
    const both = [...want].filter((w) => said.has(w)).length / want.size
    const extra = title.filter((w) => !want.has(w)).length / title.length
    return both * 6 - extra * 2 + (v.timed ? 4 : 0) + (readable(v) ? 2 : 0) + (v.blocks.length >= 4 ? 2 : 0) + (v.length && Math.abs(v.length - usual) <= 4 ? 1 : 0) - (OTHER_TAKE.test(v.title) && !OTHER_TAKE.test(typed) ? 4 : 0)
  }
  const seen = new Set<string>()
  return list
    .map((v, i) => ({ v, i, s: score(v) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.v)
    .filter((v) => {
      const key = `${v.timed}|${v.lines.map((l) => norm(l.text)).join('|')}`
      return !seen.has(key) && !!seen.add(key)
    })
    .slice(0, VERSIONS)
}

// ---- Sections -----------------------------------------------------------------------------------

type Role = 'Intro' | 'Verse' | 'Pre-chorus' | 'Chorus' | 'Post-chorus' | 'Bridge' | 'Outro' | 'Dance break'
interface Part {
  role: Role
  lines: TimedLine[]
  /** When its first word is sung (or its music starts), and when the next part does. */
  at: number | null
  until: number | null
}

/** Nearly the same line: a word may differ ("oh", "yeah"), as it often does from one chorus to the next. */
function sameLine(a: string, b: string): boolean {
  if (a === b) return true
  const x = a.split(' ')
  const left = b.split(' ')
  const total = x.length + left.length
  let same = 0
  for (const w of x) {
    const i = left.indexOf(w)
    if (i >= 0) {
      left.splice(i, 1)
      same++
    }
  }
  return (2 * same) / total >= 0.85
}

function sameBlock(a: TimedLine[], b: TimedLine[]): boolean {
  const left = b.map((l) => norm(l.text))
  let same = 0
  for (const l of a) {
    const i = left.findIndex((x) => sameLine(norm(l.text), x))
    if (i >= 0) {
      left.splice(i, 1)
      same++
    }
  }
  return (2 * same) / (a.length + b.length) >= 0.6
}

/** Every block's role in the song, from what comes round again and where. */
function rolesOf(blocks: TimedLine[][]): Role[] {
  const group: number[] = []
  blocks.forEach((b, i) => {
    const j = blocks.slice(0, i).findIndex((x) => sameBlock(x, b))
    group.push(j < 0 ? i : group[j])
  })
  const times = (g: number) => group.filter((x) => x === g).length
  const repeated = [...new Set(group)].filter((g) => times(g) > 1)
  if (!repeated.length) return blocks.map(() => 'Verse')
  const weight = (g: number) => times(g) * Math.min(6, blocks[g].length + 1) + (g > 0 ? 1.5 : 0)
  const most = repeated.reduce((best, g) => (weight(g) > weight(best) ? g : best))
  // Two parts that always come round together, one straight after the other: the second is the chorus.
  const leadsTo = (g: number, h: number) => group.filter((x, i) => x === g && group[i + 1] === h).length === times(g)
  const chorus = repeated.find((h) => h !== most && blocks[h].length >= 3 && times(h) >= times(most) && leadsTo(most, h)) ?? most
  const isChorus = (i: number) => group[i] === chorus
  const near = (g: number, step: 1 | -1) => {
    const at = group.flatMap((x, i) => (x === g ? [i] : []))
    return at.filter((i) => isChorus(i + step)).length >= Math.max(2, at.length - 1)
  }
  const before = new Set(repeated.filter((g) => g !== chorus && near(g, 1)))
  const after = new Set(repeated.filter((g) => g !== chorus && !before.has(g) && near(g, -1)))
  const last = group.lastIndexOf(chorus)
  let choruses = 0
  return blocks.map((_, i) => {
    if (isChorus(i)) {
      if (!isChorus(i - 1)) choruses++
      return 'Chorus'
    }
    if (before.has(group[i])) return 'Pre-chorus'
    if (after.has(group[i])) return 'Post-chorus'
    if (i > last) return times(group[i]) > 1 ? 'Post-chorus' : 'Outro'
    return choruses >= 2 && times(group[i]) === 1 ? 'Bridge' : 'Verse'
  })
}

const length = (p: Part) => (p.at != null && p.until != null ? p.until - p.at : null)

/** The song's parts, in order, each named once ("Chorus", "Chorus 2"), with its start and end. */
export function sectionsFromWords(v: WordsVersion): FoundSection[] {
  const blocks = v.blocks.map((from, i) => v.lines.slice(from, v.blocks[i + 1] ?? v.lines.length))
  const roles = rolesOf(blocks)
  const lineGap = median(v.lines.slice(1).map((l, i) => (l.at ?? 0) - (v.lines[i].at ?? 0)).filter((g) => g > 0)) || 4
  const end = v.timed ? Math.max(v.length ?? 0, v.lines.at(-1)!.at! + lineGap) : null

  const parts: Part[] = []
  blocks.forEach((lines, i) => {
    const at = lines[0].at
    const next = blocks[i + 1]?.[0].at ?? end
    if (i === 0 && at != null && at >= LONG_GAP) parts.push({ role: 'Intro', lines: [], at: 0, until: at })
    parts.push({ role: roles[i], lines, at, until: next })
    if (at == null || next == null) return
    // The singing stops: where the site says so, else a line's length after the last one.
    const said = lines.at(-1)!.at!
    const stops = v.quiet.find((q) => q > said && q < next) ?? said + Math.min(6, lineGap)
    if (next - stops < Math.max(LONG_GAP, lineGap * 3.2)) return
    parts.at(-1)!.until = stops
    parts.push({ role: blocks[i + 1] ? 'Dance break' : 'Outro', lines: [], at: stops, until: next })
  })
  // A line or two sung before the first verse is the song's intro.
  const first = parts[0]
  if (parts.length > 2 && first.role === 'Verse' && first.lines.length <= 2 && parts[1].role === 'Verse') first.role = 'Intro'

  return named(joined(parts))
}

/** Scraps join their neighbour, and neighbours of the same kind become one section. */
function joined(parts: Part[]): Part[] {
  const out: Part[] = []
  const join = (a: Part, b: Part) => {
    a.lines = [...a.lines, ...b.lines]
    a.until = b.until
  }
  for (const p of parts) {
    const prev = out.at(-1)
    const scrap = p.lines.length > 0 && p.lines.length <= 2 && p.role !== 'Pre-chorus' && p.role !== 'Intro' && (length(p) ?? Infinity) < SCRAP
    const together = prev && prev.at != null && p.until != null ? p.until - prev.at : (prev?.lines.length ?? 0) + p.lines.length > 12 ? Infinity : 0
    if (prev?.lines.length && p.lines.length && (scrap || (prev.role === p.role && together <= LONGEST))) join(prev, p)
    else out.push({ ...p })
  }
  return out
}

function named(parts: Part[]): FoundSection[] {
  const used = new Map<Role, number>()
  const start = (p: Part) => (p.at == null ? null : round2(Math.max(0, p.lines.length ? p.at - LEAD : p.at)))
  return parts.map((p, i) => {
    const n = (used.get(p.role) ?? 0) + 1
    used.set(p.role, n)
    const next = parts[i + 1]
    return { name: p.role === 'Verse' ? `Verse ${n}` : n === 1 ? p.role : `${p.role} ${n}`, lines: p.lines, start: start(p), end: next ? start(next) : p.until == null ? null : round2(p.until) }
  })
}
