/**
 * Korean written the way it sounds, in English letters (version 1.11), so she can say a line before
 * she can read it. Each Hangul block is taken apart into its letters by arithmetic (its number says
 * which three it is made of), then said with the usual joins: a closing sound moves on to a following
 * vowel, and softens before n and m. A close guess, not a dictionary: a grown-up can change any line.
 */
const FIRST = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h']
const VOWEL = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i']
/** Each closing sound: said at the end, and what it leaves behind and carries over before a vowel. */
const LAST: readonly (readonly [end: string, stays: string, moves: string])[] = [
  ['', '', ''], ['k', '', 'g'], ['k', '', 'kk'], ['k', 'k', 's'], ['n', '', 'n'], ['n', 'n', 'j'], ['n', '', 'n'], ['t', '', 'd'], ['l', '', 'r'],
  ['k', 'l', 'g'], ['m', 'l', 'm'], ['l', 'l', 'b'], ['l', 'l', 's'], ['l', 'l', 't'], ['p', 'l', 'p'], ['l', '', 'r'], ['m', '', 'm'], ['p', '', 'b'],
  ['p', 'p', 's'], ['t', '', 's'], ['t', '', 'ss'], ['ng', 'ng', ''], ['t', '', 'j'], ['t', '', 'ch'], ['k', '', 'k'], ['t', '', 't'], ['p', '', 'p'], ['', '', ''],
]
const BASE = 0xac00
const COUNT = 11172
const SILENT = 11
const NASAL: Record<string, string> = { k: 'ng', t: 'n', p: 'm' }

const partsOf = (c: string | undefined): [first: number, vowel: number, last: number] | null => {
  const n = c ? c.charCodeAt(0) - BASE : -1
  return n < 0 || n >= COUNT ? null : [Math.floor(n / 588), Math.floor((n % 588) / 28), n % 28]
}

export function hasHangul(text: string): boolean {
  return [...text.normalize('NFC')].some((c) => !!partsOf(c))
}

export function soundOut(text: string): string {
  const chars = [...text.normalize('NFC')]
  let out = ''
  /** What the block before leaves for the start of this one. */
  let carried: string | null = null
  chars.forEach((c, i) => {
    const p = partsOf(c)
    if (!p) {
      out += c
      carried = null
      return
    }
    const next = partsOf(chars[i + 1])
    const [end, stays, moves] = LAST[p[2]]
    out += (carried ?? FIRST[p[0]]) + VOWEL[p[1]]
    carried = null
    if (!p[2]) return
    if (next && next[0] === SILENT) {
      out += stays
      carried = moves
    } else if (next && (next[0] === 2 || next[0] === 6)) {
      // Before n or m; l before n is said as a long l.
      out += NASAL[end] ?? end
      if (end === 'l' && next[0] === 2) carried = 'l'
    } else if (next && next[0] === 5 && (end === 'l' || end === 'n')) {
      out += 'l'
      carried = 'l'
    } else out += end
  })
  return out
}
