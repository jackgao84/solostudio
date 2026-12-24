/**
 * Listen, then her turn (version 1.16): soft tones play a tune while a line passes its boxes; then the boxes
 * stand still and she sings it back, in her own time, with a dot for how high her voice is. When she is quiet
 * again her voice is drawn on the boxes, and there is always one line of words: at most two places to try again
 * and which way the tune goes, or something that claims nothing. No number, and nothing is kept.
 */
import { me } from '../../app/profiles'
import { playTones, type Tones } from '../../audio/tones'
import { KID_COPY } from '../../content/kid'
import { openEars, type Ears } from '../../media/ears'
import { semitoneOf } from '../../model/dsp'
import { pitchTracker, type Heard } from '../../model/pitch'
import { softened, tell, Turn, type Told } from '../../model/sung'
import type { Line, TuneNote } from '../../storage/schema'
import { button } from '../../ui/components'
import { fill, h } from '../../ui/dom'
import { TuneView } from '../../ui/tune-view'

const S = KID_COPY.sing

export interface SingItem {
  notes: TuneNote[]
  /** Its words, for a line of her song. */
  line: Line | null
}
export interface SingTurns {
  total: number
  item(n: number): SingItem
  /** What was heard on a turn, before the next item is asked for. */
  heard(all: readonly Heard[]): void
  /** "Tune {n} of {total}" */
  count: string
  end: { words: string; go: { name: string; to(): void } | null }
}

/** The tones have died away by then, so they are never taken for her voice (seconds after the last one). */
const LISTEN_AFTER = 0.6
/** The words change to "Your turn" a little earlier: it takes a moment to breathe in. */
const TURN_AFTER = 0.3
/** Her dot goes when her voice has stopped this long (seconds). */
const DOT_STAYS = 0.15
/** After this long singing, one line about water; a break this long starts the count again (ms). */
const REST_MS = 10 * 60_000

/** When each child's singing began, and when they last sang. */
const singing = new Map<string, { since: number; last: number }>()
function timeToRest(who: string, now: number): boolean {
  const was = singing.get(who)
  const since = was && now - was.last < REST_MS ? was.since : now
  const rest = now - since >= REST_MS
  singing.set(who, { since: rest ? now : since, last: now })
  return rest
}

export function wordsFor(t: Told): string {
  const up = t.way === 'higher'
  switch (t.kind) {
    case 'sang':
      return S.sang
    case 'place':
      return up ? S.higher : S.lower
    case 'places':
      return S.places
    case 'start':
      return up ? S.startHigher : S.startLower
    case 'listen':
      return S.onceMore
    case 'unheard':
      return S.unheard
    default:
      return S.unsure
  }
}

export function singTurns(el: HTMLElement, o: SingTurns): () => void {
  const view = new TuneView(S.picture)
  const where = h('p', { class: 'sing-count' })
  const words = h('div', { class: 'sing-words' })
  const now = h('p', { class: 'sing-now', role: 'status' })
  const more = h('div', { class: 'sing-more' })
  const row = h('div', { class: 'row sing-row' })
  el.append(where, words, view.el, now, more, row)

  const left = new AbortController()
  const who = me().id
  let n = 0
  let item = o.item(0)
  let ears: Ears | null = null
  let tones: Tones | null = null
  let frame = 0
  let wait = 0
  /** What she was told about each one in this visit. */
  const told = new Map<number, Told[]>()

  const say = (text: string, ...under: (Node | string)[]) => {
    now.textContent = text
    more.replaceChildren(...under.map((u) => (typeof u === 'string' ? h('p', { class: 'note' }, u) : u)))
  }
  const big = (name: string, f: () => void) => button(name, f, { variant: 'primary', class: 'btn--big' })

  const quiet = () => {
    cancelAnimationFrame(frame)
    window.clearTimeout(wait)
    tones?.stop()
    tones = null
    ears?.to(null)
    view.playhead(null)
    view.dot(null)
    now.classList.remove('is-hers')
  }

  const open = () => {
    where.textContent = fill(o.count, { n: n + 1, total: o.total })
    const { line } = item
    words.replaceChildren(...(line ? [h('p', { class: `sing-line${line.lang === 'ko' ? ' is-ko' : ''}` }, line.lyric), line.meaning ? h('p', { class: 'lyric-meaning' }, line.meaning) : ''] : []))
    view.show(item.notes)
  }

  async function begin(): Promise<void> {
    if (!ears) {
      row.replaceChildren()
      say(S.askMic)
      try {
        ears = await openEars(left.signal, () => {
          ears = null
          // Between two turns nobody was listening: what she was told stays, and the next one asks again.
          if (row.childElementCount) return
          quiet()
          say(S.micStopped)
          row.replaceChildren(big(S.startAgain, () => void begin()))
        })
      } catch (err) {
        if (left.signal.aborted) return
        console.warn('[solostudio] microphone failed', err)
        say(S.noMic)
        return row.replaceChildren(big(KID_COPY.practice.tryAgain, () => void begin()))
      }
    }
    listen()
  }

  function listen(): void {
    quiet()
    view.show(item.notes)
    say(S.listening, S.waitTurn)
    row.replaceChildren()
    tones = playTones(item.notes, () => {
      const ended = tones ? tones.length : 0
      const clock = tones
      tones = null
      cancelAnimationFrame(frame)
      view.playhead(null)
      wait = window.setTimeout(() => clock && herTurn(() => clock.at() - ended), TURN_AFTER * 1000)
    })
    const follow = () => {
      if (!tones) return
      view.playhead(tones.at())
      frame = requestAnimationFrame(follow)
    }
    follow()
  }

  /** `since`: seconds since the last tone, on the audio clock. */
  function herTurn(since: () => number): void {
    if (!ears) return
    say(S.yourTurn)
    now.classList.add('is-hers')
    const long = Math.max(...item.notes.map(([start, l]) => start + l))
    const turn = new Turn(long)
    const tracker = pitchTracker(ears.rate)
    const middle = item.notes.map((x) => x[2]).sort((a, b) => a - b)[Math.floor(item.notes.length / 2)]
    const sang: number[] = []
    ears.to((samples) => {
      if (since() < LISTEN_AFTER) return
      let last: Heard | null = null
      for (const x of tracker.push(samples)) {
        if (x.hz) {
          last = x
          sang.push(semitoneOf(x.hz))
        }
        if (turn.push(x) === 'done') return done(turn.heard)
      }
      if (last) {
        // Any octave counts: her dot is moved by whole octaves, as her line will be.
        const mine = sang.slice(-100).sort((a, b) => a - b)[Math.floor(Math.min(100, sang.length) / 2)]
        view.dot(semitoneOf(last.hz) + Math.round((middle - mine) / 12) * 12)
        window.clearTimeout(wait)
        wait = window.setTimeout(() => view.dot(null), DOT_STAYS * 1000)
      }
    })
  }

  function done(all: readonly Heard[]): void {
    quiet()
    const before = told.get(n) ?? []
    const t = softened(tell(all, item.notes), before)
    told.set(n, [...before, t])
    o.heard(all)
    view.sung(t.line, t.marks)
    say(wordsFor(t), ...(t.way || t.kind === 'places' ? [S.guesses] : []), ...(timeToRest(who, Date.now()) ? [S.rest] : []))
    const again = (first: boolean) => button(S.again, () => void begin(), first ? { variant: 'primary', class: 'btn--big' } : { class: 'btn--big' })
    const next = (first: boolean) => button(S.next, onward, first ? { variant: 'primary', class: 'btn--big' } : { class: 'btn--big' })
    // The bigger button is what helps next; both are always there.
    row.replaceChildren(...(t.kind === 'sang' ? [next(true), again(false)] : [again(true), next(false)]))
  }

  function onward(): void {
    quiet()
    if (++n < o.total) {
      item = o.item(n)
      open()
      return void begin()
    }
    n = 0
    told.clear()
    item = o.item(0)
    ears?.close()
    ears = null
    where.textContent = ''
    words.replaceChildren()
    view.show([])
    view.el.hidden = true
    say(o.end.words)
    const restart = button(S.goAgain, () => {
      view.el.hidden = false
      open()
      void begin()
    }, { class: 'btn--big' })
    row.replaceChildren(...(o.end.go ? [big(o.end.go.name, o.end.go.to), restart] : [restart]))
  }

  open()
  say(S.boxes, S.askMic)
  row.append(big(S.listen, () => void begin()))
  return () => {
    left.abort()
    quiet()
    ears?.close()
    view.destroy()
  }
}
