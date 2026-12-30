/**
 * Her voice, recorded by itself while she practises (version 1.20). Practice goes on just as it did: a small red dot on
 * the Pause button is all there is to see. When she pauses, she can hear herself or save it; nothing plays by itself,
 * and what she doesn't save is gone with her next go, or when she leaves. It is never in her way: a microphone that is
 * refused, taken away, or Bluetooth (its music would sound like a phone call) means no dot, and nothing else.
 */
import { save } from '../app/ctx'
import { audioContext } from '../audio/sfx'
import { KID_COPY } from '../content/kid'
import { openEars, saidNo, soundIsFor, type Ears } from '../media/ears'
import type { Player } from '../media/player'
import type { LoopState } from '../media/reploop'
import { soundPlayer, type SoundPlayer } from '../media/sound-player'
import { hearBackSoon } from '../media/studio'
import { keepTake } from '../media/take-store'
import { micKind } from '../model/mic-kind'
import { recordsVoice, toOffer } from '../model/practice-voice'
import { joined, type Piece } from '../model/take'
import { Went } from '../model/went'
import { readSingLate } from '../storage/sing-late'
import { button } from './components'
import { fill, h } from './dom'
import type { LyricsView } from './lyrics'

const S = KID_COPY.sing
/** Her last note rings on after the music (seconds). */
const TAIL = 0.7
/** What she hears starts this long before the music was seen to run (seconds). */
const BEFORE = 0.2
/** One go is never longer than this, for the iPad's memory (seconds). */
const MOST = 300

/** One go: from its count-in to a moment after its music. */
interface Go {
  pieces: Piece[]
  went: Went
  /** When the music was first and last seen to run, on the audio clock. */
  began: number | null
  ended: number
  /** Nothing after this is hers. */
  until: number
  /** An advert came: what the microphone heard isn't practice. */
  ad: boolean
  long: number
  saved: boolean
}

export interface PracticeVoice {
  /** On the Pause button. */
  dot: HTMLElement
  /** Hear me and Save, while she has paused. */
  offer: HTMLElement
  /** The video it follows, from now on; and the moment of her song for a moment of it, if that is known. */
  on(player: Player | null, song?: (t: number) => number | null): void
  /** What her music is doing. `long`: how long a whole go is (seconds). */
  state(s: LoopState, long?: number): void
  destroy(): void
}

/** The iPad said no: it isn't asked again in this visit to the app. */
let refused = false
/** The microphone it gave last was Bluetooth. */
let bluetooth = false
/** Is it still? The iPad only names its microphones once it has given one; until then the last answer stands. */
async function look(): Promise<void> {
  const named = (await navigator.mediaDevices.enumerateDevices()).filter((x) => x.kind === 'audioinput' && x.label)
  if (named.length) bluetooth = named.some((x) => micKind(x.label) === 'bluetooth')
}

/** Null on a step that doesn't listen. */
export function practiceVoice(stepId: string, sectionId: string, words: LyricsView | null): PracticeVoice | null {
  if (!recordsVoice(save(), stepId)) return null
  const left = new AbortController()
  const dot = h('span', { class: 'voice-dot', role: 'img', 'aria-label': S.recordingYou, hidden: true })
  const hear = button(S.hearMe, () => void (hers?.playing() ? hush() : listen()))
  const keep = button(S.save, () => void keepIt())
  const says = h('p', { class: 'note', role: 'status' })
  const offer = h('div', { class: 'voice-offer', hidden: true }, hear, keep, says)

  let player: Player | null = null
  let song: (t: number) => number | null = () => null
  let ears: Ears | null = null
  let opening = false
  /** Taken away: not asked for again until she has paused. */
  let lost = false
  let now: Go | null = null
  /** The one before it, or the one she is offered. */
  let last: Go | null = null
  let hers: SoundPlayer | null = null
  let stopMixing = (): void => undefined
  let seen = 0
  let frame = 0
  let follow = 0

  // Known before she taps Play, so nothing has to wait for it.
  const changed = () => void look().catch(() => undefined)
  changed()
  navigator.mediaDevices?.addEventListener?.('devicechange', changed)

  const clock = () => audioContext()!.currentTime
  const show = () => (dot.hidden = !ears || !now)
  const sung = (x: Go | null) => (x && !x.ad && x.began != null ? { go: x, seconds: x.ended - x.began } : null)

  function shut(): void {
    ears?.close()
    ears = null
    show()
  }

  async function open(): Promise<void> {
    if (ears || opening || refused || lost || bluetooth) return
    opening = true
    try {
      const e = await openEars(left.signal, () => {
        // What it heard until then is still hers.
        lost = true
        if (now) now.until = clock()
        ears = null
        show()
      })
      bluetooth = micKind(e.name) === 'bluetooth'
      // She may have paused while the iPad was asking.
      if (!now || bluetooth) return e.close()
      ears = e
      e.to((samples, at) => {
        if (now && !now.ad && at <= now.until && at - (now.pieces[0]?.at ?? at) < MOST) now.pieces.push({ at, samples })
      })
      show()
    } catch (err) {
      if (left.signal.aborted) return
      console.warn('[solostudio] practice is not recorded', err)
      if (saidNo(err)) refused = true
      else lost = true
    } finally {
      opening = false
    }
  }

  function begin(long: number): void {
    hush()
    offer.hidden = true
    if (now) last = toOffer(sung(now), last, now.long)
    now = { pieces: [], went: new Went(), began: null, ended: 0, until: Infinity, ad: false, long, saved: false }
    seen = player?.time() ?? 0
    void open()
    show()
    cancelAnimationFrame(frame)
    watch()
  }

  /** Where her song is, while it runs: a video that only loads says it plays, and may jump to its place meanwhile. */
  function watch(): void {
    frame = requestAnimationFrame(watch)
    if (!now || !player) return
    if (player.ad?.()) {
      now.ad = true
      return
    }
    // Her song came after an advert with no new count-in (a video that just plays): a new go.
    if (now.ad && player.playing()) return begin(now.long)
    const t = player.time()
    const runs = player.playing() && t > seen && t < seen + 1
    seen = t
    if (!runs || !now.pieces.length || clock() > now.until) return
    now.began ??= clock()
    now.ended = clock()
    const at = song(t)
    if (at != null) now.went.add(now.ended - now.pieces[0].at, at)
  }

  function pause(): void {
    if (!now) return
    cancelAnimationFrame(frame)
    last = toOffer(sung(now), last, now.long)
    now = null
    lost = false
    shut()
    offer.hidden = !last
    if (last) draw()
  }

  function draw(text = ''): void {
    hear.textContent = S.hearMe
    keep.textContent = last?.saved ? S.saved : S.save
    keep.disabled = !!last?.saved
    says.textContent = text
  }

  // ---- What she can do with it -------------------------------------------------------------------

  /** The whole take, and where the music began in it (seconds). */
  function whole(x: Go): { samples: Float32Array; rate: number; from: number } {
    const rate = audioContext()!.sampleRate
    return { samples: joined(x.pieces, rate), rate, from: Math.max(0, x.began! - x.pieces[0].at - BEFORE) }
  }

  async function listen(): Promise<void> {
    const x = last
    if (!x) return
    hear.disabled = true
    const { samples, rate, from } = whole(x)
    const skip = Math.round(from * rate)
    let sound: readonly Float32Array[] = [samples.subarray(skip)]
    const job = hearBackSoon({ take: samples, rate, music: null, musicAt: from, late: readSingLate(), nudge: 0, quiet: [0, from], lead: [from, from], studio: false })
    stopMixing = job.stop
    try {
      sound = (await job.done).channels.map((c) => c.subarray(skip))
    } catch (err) {
      if (last === x && !now) console.warn('[solostudio] her practice is played as it was heard', err)
    }
    hear.disabled = false
    // She went on, or left.
    if (last !== x || now || left.signal.aborted) return
    hers = soundPlayer(sound, rate, hush)
    if (!hers) return
    if (x.went.size) words?.near(x.went.when(from))
    soundIsFor('playback')
    hers.play()
    hear.textContent = S.stop
    const light = () => {
      if (hers && x.went.size) words?.update(x.went.when(from + hers.at()), 1)
      follow = requestAnimationFrame(light)
    }
    light()
  }

  function hush(): void {
    stopMixing()
    cancelAnimationFrame(follow)
    if (!hers) return
    hers.destroy()
    hers = null
    hear.textContent = S.hearMe
    soundIsFor('auto')
  }

  async function keepIt(): Promise<void> {
    const x = last
    if (!x || x.saved) return
    keep.disabled = true
    const { samples, rate, from } = whole(x)
    try {
      // Her music may have gone slower: it is never put under this one.
      const kept = await keepTake(samples, rate, sectionId, { from: Math.max(0, x.went.size ? x.went.when(from) : 0), on: 'practice', musicAt: from, seconds: samples.length / rate - from, quiet: [0, from], lead: [from, from], late: null })
      x.saved = true
      if (last !== x || left.signal.aborted) return
      keep.textContent = S.saved
      const name = save().sections.find((s) => s.id === sectionId)?.name ?? ''
      says.textContent = kept.deleted ? fill(S.deletedOne, { section: name }) : S.kept
    } catch (err) {
      console.warn('[solostudio] her practice was not kept', err)
      if (last !== x) return
      keep.disabled = false
      says.textContent = S.cantKeep
    }
  }

  return {
    dot,
    offer,
    on: (p, f = () => null) => {
      player = p
      song = f
    },
    state: (s, long = Infinity) => {
      if (s === 'counting') begin(long)
      else if (s === 'resting' && now) now.until = clock() + TAIL
      else if (s === 'paused' || s === 'idle') pause()
    },
    destroy: () => {
      now = last = null
      left.abort()
      cancelAnimationFrame(frame)
      hush()
      shut()
      navigator.mediaDevices?.removeEventListener?.('devicechange', changed)
    },
  }
}
