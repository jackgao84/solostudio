/**
 * Singing over her music with the microphone on (version 1.16; its own piece since 1.18, for a whole part and
 * for her loops): the count-in, then the music plays while the words light up, and it stops by itself. Her track
 * is a file: it is decoded and played on the same clock as the microphone, so her voice can be put with it
 * exactly. Only a video: it plays beside the words. Nothing is said about how she sang: with the music on, the
 * iPad can't hear her clearly enough to be fair.
 */
import { save } from '../../app/ctx'
import { audioContext } from '../../audio/sfx'
import { KID_COPY } from '../../content/kid'
import { runCountIn } from '../../media/countin-run'
import { openEars, type Ears } from '../../media/ears'
import { partMusic, type PartMusic } from '../../media/part-music'
import { busy, RangePlayer, type Player } from '../../media/player'
import { soundPlayer, type SoundPlayer } from '../../media/sound-player'
import { COUNT_IN_LEAD_MS } from '../../model/countin'
import { joined, type Piece } from '../../model/take'
import { tuneMusic } from '../../model/tunes-kept'
import type { Sung } from '../../storage/media'
import type { Line } from '../../storage/schema'
import { button } from '../../ui/components'
import { CountInView } from '../../ui/countin'
import { h } from '../../ui/dom'
import { LyricsView } from '../../ui/lyrics'
import { youTubeIn } from '../../ui/video'

const S = KID_COPY.sing
/** Her last note rings on after the music (ms). */
const TAIL_MS = 700
/** What a video may take before it plays, on a slow connection (seconds). */
const WAIT = 60
/** The longest the microphone stays open for ads (seconds). */
const AD_WAIT = 180
/** A second tap on Stop doesn't start her next go (ms). */
const NOT_YET = 500

/** One go: what the microphone heard, the music it was sung to (null for a video), and how the two go together. */
export interface Sang {
  samples: Float32Array
  rate: number
  music: PartMusic | null
  sung: Sung
}

export interface SingStageOpts {
  /** What plays, in her music's seconds, and where in it she starts to sing. */
  from: number
  to: number
  sings: number
  /** The words beside it, with their times and where the last one ends. */
  lines: Line[]
  starts: number[] | null
  end: number
  /** What to do, over the button; and a note under it. */
  how: string
  note?: string
  /** She has sung: keep it, or play it. When this fails she is told it couldn't be kept. */
  sang: (s: Sang, signal: AbortSignal) => Promise<void> | void
}

export interface SingStage {
  el: HTMLElement
  /** A line of words over the buttons, and the buttons. */
  show(text: string, ...buttons: HTMLElement[]): void
  /** Start a go now (inside a tap). */
  record(): void
  /** Light the words for this moment of her music. */
  follow(at: number): void
  destroy(): void
}

export function singStage(o: SingStageOpts): SingStage {
  const d = save()
  const { from, to } = o
  const area = h('div', { class: 'player-area track-area' })
  const lyrics = o.lines.length ? new LyricsView(o.lines, o.starts, o.end) : null
  const count = new CountInView()
  const now = h('p', { class: 'sing-now', role: 'status' }, S.gettingReady)
  const row = h('div', { class: 'row sing-row' })
  const tip = h('p', { class: 'note' }, S.headphones)
  tip.hidden = true
  // The button stays beside or right under her music, never below a long list of words.
  const el = h(
    'div',
    { class: `stage${lyrics ? ' has-side' : ''}` },
    h('div', { class: 'player-col' }, area, h('div', { class: 'sing-ctl' }, count.el, now, row, tip, o.note ? h('p', { class: 'note' }, o.note) : '')),
    lyrics ? h('div', { class: 'side' }, lyrics.el) : null,
  )

  const left = new AbortController()
  let file: PartMusic | null = null
  let video: Player | null = null
  let ears: Ears | null = null
  /** Her video failed or stopped: the panel in its place says why, and there is nothing to sing with. */
  let without = false
  /** Ends what is going on. `keep`: what she has sung so far is hers. */
  let end = (_keep?: boolean): void => undefined

  const ready = (text: string, name: string = S.record, stopped = false) => {
    now.className = 'sing-now'
    now.textContent = text
    tip.hidden = without
    if (without) return row.replaceChildren()
    const b = button(name, () => void record(), { variant: 'primary', class: 'btn--huge', disabled: stopped })
    if (stopped) window.setTimeout(() => (b.disabled = false), NOT_YET)
    row.replaceChildren(b)
  }

  async function record(): Promise<void> {
    // She may have started it herself, to hear it first.
    if (video && busy(video)) video.pause()
    row.replaceChildren()
    tip.hidden = true
    now.className = 'sing-now'
    now.textContent = S.askMic
    const pieces: Piece[] = []
    let over = false
    /** The audio clock's time when the music's first sample sounded; for a video, worked out from where it is once it really moves. */
    let musicAt: number | null = null
    let music: SoundPlayer | null = null
    let playing: RangePlayer | null = null
    let cancelCount: (() => void) | null = null
    let frame = 0
    let tail = 0
    let ad = false
    const put = () => {
      over = true
      cancelCount?.()
      cancelAnimationFrame(frame)
      window.clearTimeout(tail)
      music?.destroy()
      playing?.destroy()
      ears?.close()
      ears = null
      count.show(null)
      end = () => undefined
    }
    end = (keep) => (keep && musicAt != null ? void finish(true) : put())
    try {
      ears = await openEars(left.signal, () => {
        // What she has sung so far is hers to keep.
        if (musicAt != null) return void finish(true, S.micStopped)
        put()
        ready(S.micStopped, S.startAgain)
      })
    } catch (err) {
      if (left.signal.aborted || over) return
      console.warn('[solostudio] microphone failed', err)
      put()
      return ready(S.noMic, KID_COPY.practice.tryAgain)
    }
    // Her music went while the iPad was asking.
    if (over) return put()
    const clock = audioContext()!
    const rate = ears.rate
    ears.to((samples, at) => void (ad || pieces.push({ at, samples })))
    let counted = clock.currentTime

    async function finish(stopped: boolean, nothing: string = S.nothing): Promise<void> {
      if (over) return
      over = true
      const first = pieces[0]?.at ?? 0
      const began = musicAt
      const sangUntil = clock.currentTime
      put()
      const all = joined(pieces, rate)
      // Stopped before the music came in: there is nothing to keep.
      if (began == null || all.length < rate || (stopped && sangUntil - began < 1)) return ready(nothing, S.record, stopped)
      const place = (t: number) => Math.max(0, Math.round((t - first) * 1000) / 1000)
      try {
        await o.sang(
          {
            samples: all,
            rate,
            music: file,
            sung: {
              from,
              // What really played: her track may be in the save and not on this iPad.
              on: file ? tuneMusic(d) : `yt:${d.track.standInYoutubeId}`,
              musicAt: place(began),
              seconds: Math.min(to - from, sangUntil - began),
              quiet: [place(counted + 0.2), place(counted + COUNT_IN_LEAD_MS / 1000 - 0.1)],
              lead: [place(began + 0.1), place(began + Math.max(0.1, o.sings - from))],
              late: null,
            },
          },
          left.signal,
        )
      } catch (err) {
        console.warn('[solostudio] her recording was not kept', err)
        ready(S.cantKeep)
      }
    }
    // Nor does a second tap on Record stop it again.
    const stop = button(S.stop, () => (cancelCount || ad ? (put(), ready(o.how, S.record, true)) : void finish(true)), { variant: 'primary', class: 'btn--huge', disabled: true })
    window.setTimeout(() => (stop.disabled = false), NOT_YET)
    row.replaceChildren(stop)
    /** Count her in, then her music. What the microphone heard before this, an ad say, isn't hers. */
    const countHer = () => {
      ad = false
      pieces.length = 0
      counted = clock.currentTime
      now.className = 'sing-now'
      now.textContent = ''
      cancelCount = runCountIn(d.tempo.bpm, 1, (w) => count.show(w), () => {
        cancelCount = null
        if (!over) go()
      })
    }
    const go = () => {
      now.textContent = KID_COPY.record.recording
      now.className = 'sing-now rec-dot'
      const ended = () => {
        window.clearTimeout(tail)
        tail = window.setTimeout(() => void finish(false), TAIL_MS)
      }
      if (file) {
        music = soundPlayer(file.channels, file.rate, ended)
        const zero = music?.play() ?? clock.currentTime
        musicAt = zero
        const follow = () => {
          lyrics?.update(from + clock.currentTime - zero, 1)
          frame = requestAnimationFrame(follow)
        }
        follow()
      } else if (video) {
        const p = video
        playing ??= new RangePlayer(p, from, to, 1)
        let last = -Infinity
        playing.onTick = (t) => {
          lyrics?.update(t, 1)
          // A video that only loads says it plays, and may jump to its place while it does: only one that runs is music.
          // Its first moment counts, so a wait later on takes nothing away from what she sang before it.
          if (p.playing() && last >= from - 0.05 && t > last && t < last + 1) musicAt ??= clock.currentTime - (t - from)
          last = t
        }
        playing.onStop = ended
        playing.onAd = (on) => {
          window.clearTimeout(tail)
          if (!on) return countHer()
          // One in the middle of her song: what she has sung so far is hers.
          if (musicAt != null) return void finish(true)
          ad = true
          now.className = 'sing-now'
          now.textContent = S.afterAd
          tail = window.setTimeout(() => (put(), ready(o.how)), AD_WAIT * 1000)
        }
        void playing.playFromTop().then((ok) => ok || over || (put(), ready(S.nothing)))
        // It may take a while to load, but not for ever with the microphone open.
        tail = window.setTimeout(() => void finish(false), (to - from + WAIT) * 1000)
      }
    }
    // Still on an ad from before: that comes first, and then her count-in.
    if (video?.ad?.()) go()
    else countHer()
  }

  void (async () => {
    file = d.track.mediaId ? await partMusic(d.track.mediaId, from, to).catch(() => null) : null
    if (left.signal.aborted) return
    if (!file) {
      // Her track as a file plays from memory; a video has to be on the page.
      if (!d.track.standInYoutubeId) return void (now.textContent = S.needsMusic)
      const lost = () => {
        without = true
        end(true)
        ready('')
      }
      const back = () => {
        without = false
        if (!left.signal.aborted && !ears) ready(o.how)
      }
      video = youTubeIn(area, d.track.standInYoutubeId, lost, undefined, back)
      return void video.ready.then(back, () => undefined)
    }
    ready(o.how)
  })()

  return {
    el,
    show: (text, ...buttons) => {
      now.className = 'sing-now'
      now.textContent = text
      tip.hidden = true
      row.replaceChildren(...(without ? [] : buttons))
    },
    record: () => void record(),
    follow: (at) => lyrics?.update(at, 1),
    destroy: () => {
      left.abort()
      end()
      ears?.close()
      video?.destroy()
    },
  }
}
