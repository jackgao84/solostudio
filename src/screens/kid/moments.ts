/**
 * Moments to watch again (version 1.15). While her video plays in time with the dance, the app watches
 * along, and says nothing about it. When they stop there may be up to three buttons: a place in the dance,
 * and what to watch there. A tap plays it slowly in both, round and round. They never say what is
 * different, nor how well she did, and when the app isn't sure of anything there is nothing to see at
 * all; the grown-ups' Videos page says why (last-look.ts).
 */
import { KID_COPY } from '../../content/kid'
import { fetchAhead } from '../../media/body-files'
import { canTrack, openTracker, type BodyTracker } from '../../media/body-tracker'
import { watchAlong, type WatchAlong } from '../../media/watch-along'
import { guard } from '../../media/watch-guard'
import type { Pair } from '../../model/in-time'
import { findMoments, herWay, stillGood, type Found, type KeptMoments, type Part } from '../../model/moments'
import { button } from '../../ui/components'
import { h } from '../../ui/dom'
import type { Loop } from '../../ui/loop'

const M = KID_COPY.moments
const WORDS: Record<Part, string> = { arms: M.arms, legs: M.legs, timing: M.timing }
/** A moment is played with this much before and after it (seconds), and this fast. */
const ROUND_S = 0.8
const SLOWLY = 0.5
/** The videos have stopped for this long (ms): she isn't just starting them again. */
const STOPPED_MS = 400
/** With this much of her part watched, there is nothing more to learn from it. */
const MOST = 0.8
const allowed = () => canTrack() && !guard.gaveUp()

/** There is something to compare on this iPad: what the app needs for it is fetched now, without a word (20 MB, once). */
export function getReady(): void {
  if (allowed()) fetchAhead().catch((err: unknown) => console.warn('[solostudio] the body tracker isn’t here yet', err))
}

export interface Beside {
  demo: { video: HTMLVideoElement; flipped: boolean }
  mine: HTMLVideoElement
  /** The left one is another video of her own. */
  own: boolean
  /** Where both are in the song is known by its sound, or the app started the music itself. */
  timed(): boolean
  pair(): Pair
  part(): Loop
  kept: KeptMoments | null
  /** What was found in her other videos of this part, beside the same dance. */
  others: readonly KeptMoments[]
  keep(k: KeptMoments): void
  /** Show hers this way round, so the same arm is on the same side. */
  turn(flipped: boolean): void
  /** `over`: it goes round no more. */
  around(bit: Loop, speed: number, over: () => void): void
  /** Something else on the page has her attention: it isn't moved. */
  busy(): boolean
}

export interface MomentsPart {
  el: HTMLElement
  /** The two started (true) or stopped (false). */
  playing(on: boolean): void
  /** They were lined up differently. */
  moved(): void
  destroy(): void
}

export function momentsPart(b: Beside): MomentsPart {
  const el = h('section', { class: 'moments stack', hidden: true })
  let gone = false
  let on = false
  let tracker: BodyTracker | null = null
  let along: WatchAlong | null = null
  let kept: KeptMoments | null = null
  /** Once she has tapped one, they stay as they are. */
  let tapped = false
  let stopped = 0

  const leaving = new AbortController()
  let opening = false
  /** Its files are here, and the tracker is being started. */
  let starting = false
  const page = guard.page()
  // Out of sight, an iPad may close the page at any time: that isn't the tracker's doing.
  const mark = () => page.busy(!document.hidden && (starting || (on && !!tracker)))
  const onLeave = () => page.busy(false)
  document.addEventListener('visibilitychange', mark)
  window.addEventListener('pagehide', onLeave)

  /** Enough seen, or no more to be had. What was seen stays, in case the two are lined up differently. */
  const rest = () => {
    along?.stop()
    tracker?.close()
    tracker = null
    mark()
  }

  const covers = (k: Pick<KeptMoments, 'from' | 'to'>) => k.to - k.from >= (b.part().to - b.part().from) * MOST

  const show = (k: KeptMoments | null) => {
    kept = k
    // "When" means nothing once the two were lined up by hand.
    const list = k ? k.list.filter((m) => !m.known && (m.part !== 'timing' || b.timed())) : []
    el.hidden = !list.length
    if (!k || !list.length) return el.replaceChildren()
    const buttons = list.map((m, i) =>
      button(`${list.length > 1 ? `${i + 1}. ` : ''}${WORDS[m.part]}`, (e) => {
        tapped = true
        for (const x of buttons) x.setAttribute('aria-pressed', x === e.currentTarget ? 'true' : 'false')
        if (k.turned != null) b.turn(b.demo.flipped !== k.turned)
        const part = b.part()
        const lit = e.currentTarget as HTMLElement
        b.around({ from: Math.max(part.from, m.from - ROUND_S), to: Math.min(part.to, m.to + ROUND_S) }, SLOWLY, () => lit.setAttribute('aria-pressed', 'false'))
      }, { class: 'btn--big moment' }),
    )
    for (const [i, x] of buttons.entries()) {
      x.setAttribute('aria-pressed', 'false')
      x.setAttribute('data-part', list[i].part)
    }
    el.replaceChildren(h('h2', null, b.own ? M.titleMine : M.title), h('p', null, M.how), h('div', { class: 'moments__row' }, ...buttons), h('p', { class: 'note' }, M.guess))
  }

  const note = (f: Pick<Found, 'moments' | 'from' | 'to' | 'turned'>, why: KeptMoments['why']) => {
    const { shift, rate } = b.pair()
    const k: KeptMoments = { when: Date.now(), shift, rate, from: f.from, to: f.to, turned: f.turned, why, list: f.moments.map(({ part, from, to }) => ({ part, from, to, ...(herWay({ part, from, to }, b.others) ? { known: true as const } : {}) })) }
    b.keep(k)
    show(k)
  }
  /** It didn't work out on this iPad: for the grown-ups, unless something better is known. */
  const tell = (why: 'busy' | 'failed') => {
    if (gone || (kept && !['short', 'busy', 'failed'].includes(kept.why))) return
    const { from } = b.part()
    note({ moments: [], from, to: from, turned: null }, why)
  }

  const decide = () => {
    // With the tracker put away and an answer there, nothing new can come of it.
    if (gone || on || !along || tapped || (!tracker && kept)) return
    const { demo, mine } = along.tracks()
    const f = findMoments(demo, mine, b.pair(), b.part(), { timed: b.timed() })
    // Watched more than the last time, or it is the first: otherwise what is known stays.
    if (kept && f.to - f.from < kept.to - kept.from - 0.5) return
    note(f, f.why)
    if (!f.moments.length) return
    if (covers(f)) rest()
    // They played to the very end, and there is nothing else for her to do here.
    if (!b.busy() && b.demo.video.currentTime > b.part().to - 0.5) el.scrollIntoView({ block: 'nearest' })
  }

  const begin = async () => {
    if (!allowed()) return
    tracker = await openTracker(leaving.signal, () => {
      starting = true
      mark()
    })
    if (gone) return rest()
    along = watchAlong(tracker, b.demo.video, b.mine, (why) => {
      tell(why === 'busy' ? 'busy' : 'failed')
      rest()
    })
  }

  const start = () => {
    if (opening) return
    opening = true
    void begin()
      .catch((err: unknown) => {
        if (gone) return
        console.warn('[solostudio] not watching along', err)
        // Its files not being here yet is no fault, and Videos says so.
        if (starting) tell('failed')
      })
      .finally(() => {
        opening = starting = false
        mark()
      })
  }

  /** Found with the two lined up as they are, and in what is her part now: a grown-up may have moved it since. */
  const good = (k: KeptMoments | null): k is KeptMoments => !!k && stillGood(k, b.pair()) && k.list.every((m) => m.from < b.part().to && m.to > b.part().from)
  const from = good(b.kept) ? b.kept : null
  if (from) show(from)
  if (!from?.list.length || !covers(from)) start()

  return {
    el,
    playing: (now) => {
      const watched = on && !now && !!tracker
      on = now
      window.clearTimeout(stopped)
      if (watched) page.fine()
      mark()
      if (!now) stopped = window.setTimeout(() => decide(), STOPPED_MS)
    },
    moved: () => {
      if (!kept) return
      if (stillGood(kept, b.pair())) {
        if (kept.list.some((m) => m.part === 'timing')) show(kept)
        return
      }
      show(null)
      tapped = false
      // While they play, it is decided anew when they stop.
      if (along) decide()
      else start()
    },
    destroy: () => {
      gone = true
      starting = false
      window.clearTimeout(stopped)
      document.removeEventListener('visibilitychange', mark)
      window.removeEventListener('pagehide', onLeave)
      leaving.abort()
      rest()
    },
  }
}
