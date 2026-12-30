/**
 * Sing and record (version 1.20): one page and one big red button, in place of the steps of 1.18. Her video (or her
 * track), the words of the whole song, and the button: she taps it, or the line she wants to start with, sings as long
 * as she likes, and taps it again. She hears herself straight after, on the same page, with the words lighting up. Only
 * a go she saves is kept. Nothing is said about how she sang: the light and "a bit closer" are about the microphone.
 *
 * Her track is a file: it is decoded and played on the same clock as the microphone, so her voice can be put with it
 * exactly. Only a video: it plays beside the words, and she hears what the microphone heard.
 */
import { go, save } from '../../app/ctx'
import type { Screen } from '../../app/router'
import { audioContext } from '../../audio/sfx'
import { KID_COPY } from '../../content/kid'
import { runCountIn } from '../../media/countin-run'
import { openEars, soundIsFor, type Ears } from '../../media/ears'
import { partMusic, type PartMusic } from '../../media/part-music'
import { busy, RangePlayer, type Player } from '../../media/player'
import { soundPlayer, type SoundPlayer } from '../../media/sound-player'
import { hearBackSoon } from '../../media/studio'
import { keepTake } from '../../media/take-store'
import { COUNT_IN_LEAD_MS } from '../../model/countin'
import { BARS, loudLight } from '../../model/loud-light'
import { micKind } from '../../model/mic-kind'
import { routineIn, usesVoice } from '../../model/routine-type'
import { singer } from '../../model/sing-with'
import { goFrom, hasWords, LONGEST_GO, partSung, songLines } from '../../model/song-lines'
import { joined, type Piece } from '../../model/take'
import { clockTime, playRange, spanOf } from '../../model/timing'
import { tuneMusic } from '../../model/tunes-kept'
import { Went } from '../../model/went'
import type { Sung } from '../../storage/media'
import { readSingLate, writeSingLate } from '../../storage/sing-late'
import { button } from '../../ui/components'
import { CountInView } from '../../ui/countin'
import { fill, h } from '../../ui/dom'
import { LyricsView } from '../../ui/lyrics'
import { roundButton } from '../../ui/round-button'
import { youTubeIn } from '../../ui/video'
import { kidScreen } from './common'
import { singTop } from './sing-top'

const S = KID_COPY.sing
/** Her last note rings on after the music (ms). */
const TAIL_MS = 700
/** What a video may take before it plays, on a slow connection (seconds). */
const WAIT = 60
/** The longest the microphone stays open for ads (seconds). */
const AD_WAIT = 180
/** A second tap on Stop doesn't start her next go (ms). */
const NOT_YET = 500

/** One go she can hear again and save. */
interface Go {
  samples: Float32Array
  rate: number
  sung: Sung
  /** What she hears, and the moment of the song for a moment of it. */
  sound: readonly Float32Array[]
  song: (at: number) => number
  saved: boolean
}

export const singSongScreen: Screen = (root, { params }) => {
  const d = save()
  if (!usesVoice(routineIn(d))) return go('/today')
  const section = d.sections.find((s) => s.id === params.section)
  if (params.section && !section) return void window.location.replace('#/sing/song')
  const words = songLines(d)
  const place = section && spanOf(section.track)
  /** Where the next go starts: the song, the part she came for, or the line she tapped last. */
  let from = place ? playRange(place).from : 0

  const hear = singer(d) ? button(S.hearSinger, () => go(`/sing/listen${section ? `?part=${section.id}` : ''}`)) : null
  const el = kidScreen(root, 'sing-record', singTop(hear), h('h1', { class: 'sr-only' }, S.singAndRecord))
  const area = h('div', { class: 'player-area track-area' })
  const lyrics = words.lines.length ? new LyricsView(words.lines, words.starts, words.ends) : null
  const count = new CountInView()
  const now = h('p', { class: 'sing-now', role: 'status' }, S.gettingReady)
  const time = h('span', { class: 'sing-time' })
  const bars = Array.from({ length: BARS }, () => h('i'))
  const meter = h('p', { class: 'rec-dot sing-meter' }, time, h('span', { class: 'loud-light', 'aria-hidden': 'true' }, ...bars))
  const says = h('div', { class: 'sing-says', 'data-show': 'words' }, now, count.el)
  const row = h('div', { class: 'sing-buttons' })
  const notes = h('div', { class: 'sing-notes' })
  el.append(h('div', { class: `sing-stage${lyrics ? '' : ' no-words'}` }, area, lyrics?.el ?? '', notes, h('div', { class: 'sing-ctl' }, says, row)))

  /** What the line over the buttons shows: words, the count-in, or that she is being recorded. */
  const show = (what: 'words' | 'count' | 'meter', text = '') => {
    says.setAttribute('data-show', what)
    // Only there while she is recorded.
    if (what === 'meter') says.append(meter)
    else meter.remove()
    if (now.textContent !== text) now.textContent = text
  }
  /** While she sings there is nothing else to press. */
  const singing = (on: boolean) => {
    el.classList.toggle('is-singing', on)
    lyrics?.lock(on)
  }

  const left = new AbortController()
  let file: PartMusic | null = null
  let video: Player | null = null
  let ears: Ears | null = null
  /** Her video failed or stopped: the panel in its place says why, and there is nothing to sing with. */
  let without = false
  let last: Go | null = null
  let hers: SoundPlayer | null = null
  let frame = 0
  let stopMixing = (): void => undefined
  /** Ends what is going on. `keep`: what she has sung so far is hers. */
  let end = (_keep?: boolean): void => undefined
  let going = false

  /** Not now, but in a moment: against a second tap. */
  const soon = (b: HTMLButtonElement) => {
    b.disabled = true
    window.setTimeout(() => (b.disabled = false), NOT_YET)
  }

  // ---- Before a go, and after one -----------------------------------------------------------------

  /** Nothing is going on: what she can do. `stopped`: she has only just tapped Stop. */
  function rest(text: string | null, name: { words: string; label?: string } = { words: S.recordShort, label: S.record }, stopped = false): void {
    going = false
    singing(false)
    // Whatever went wrong this time, the go before is still hers to hear and save.
    if (last) {
      listen(last, stopped)
      if (text) show('words', text)
      return
    }
    show('words', without ? '' : (text ?? how()))
    notes.replaceChildren()
    if (without) return row.replaceChildren()
    const b = roundButton('record', name.words, () => void record(), { label: name.label }).el
    if (stopped) soon(b)
    row.replaceChildren(b)
  }
  const how = () => (words.starts ? S.tapRedOrLine : S.tapRed)

  let listenBtn: ReturnType<typeof roundButton> | null = null
  /** Hear it, go again, save it. */
  function listen(x: Go, stopped = false): void {
    const hear = (listenBtn = roundButton('play', S.hearBack, () => (hers?.playing() ? pause() : play(x)), { small: true }))
    const again = roundButton('record', S.goAgain, () => void record()).el
    const keep = roundButton(x.saved ? 'saved' : 'save', x.saved ? S.saved : S.save, () => void saveIt(x, keep), { small: true })
    keep.el.disabled = x.saved
    if (stopped) soon(again)
    row.replaceChildren(hear.el, ...(without ? [] : [again]), keep.el)
    show('words', x.saved ? S.kept : S.goOnOrSave)
  }

  function play(x: Go): void {
    hers ??= soundPlayer(x.sound, x.rate, () => heard(x))
    if (!hers) return
    if (hers.at() < 0.1) lyrics?.near(x.sung.from)
    // Playing only: at full strength, and heard even with the iPad on silent.
    soundIsFor('playback')
    hers.play()
    listenBtn?.set('pause', S.pause)
    if (!x.saved) show('words', S.hereYouAre)
    const follow = () => {
      if (hers) lyrics?.update(x.song(hers.at()), 1)
      frame = requestAnimationFrame(follow)
    }
    cancelAnimationFrame(frame)
    follow()
  }
  function pause(): void {
    hers?.pause()
    if (last) heard(last)
  }
  function heard(x: Go): void {
    cancelAnimationFrame(frame)
    listenBtn?.set('play', S.hearBack)
    show('words', x.saved ? S.kept : S.goOnOrSave)
  }
  function quiet(): void {
    cancelAnimationFrame(frame)
    hers?.destroy()
    hers = null
  }

  async function saveIt(x: Go, b: ReturnType<typeof roundButton>): Promise<void> {
    b.el.disabled = true
    try {
      const part = partSung(d, x.sung.from, x.sung.from + x.sung.seconds)
      const kept = await keepTake(x.samples, x.rate, part, x.sung)
      x.saved = true
      b.set('saved', S.saved)
      if (left.signal.aborted || last !== x || going) return
      show('words', S.kept)
      const name = d.sections.find((s) => s.id === part)?.name
      if (kept.deleted) notes.replaceChildren(h('p', { class: 'notice', role: 'status' }, name ? fill(S.deletedOne, { section: name }) : S.deletedSong))
    } catch (err) {
      console.warn('[solostudio] her recording was not kept', err)
      b.el.disabled = false
      if (last === x && !going) show('words', S.cantKeep)
    }
  }

  // ---- A go ---------------------------------------------------------------------------------------

  /** Her voice with the music, or by itself from where the music began when it was a video. */
  async function mixed(samples: Float32Array, rate: number, music: PartMusic | null, sung: Sung): Promise<{ sound: readonly Float32Array[]; leaked: boolean }> {
    const began = Math.round(sung.musicAt * rate)
    const job = hearBackSoon({ take: samples, rate, music: music?.channels ?? null, musicAt: sung.musicAt, late: readSingLate(), nudge: 0, quiet: sung.quiet, lead: sung.lead, studio: false })
    stopMixing = job.stop
    try {
      const out = await job.done
      if (out.by === 'heard' && readSingLate() === null) writeSingLate(out.late)
      return { sound: music ? out.channels : out.channels.map((c) => c.subarray(began)), leaked: out.by === 'heard' }
    } catch (err) {
      if (!left.signal.aborted) console.warn('[solostudio] her song was not mixed', err)
      return { sound: [samples.subarray(began)], leaked: false }
    }
  }

  async function record(at = from): Promise<void> {
    if (going || without || (!file && !video)) return
    going = true
    from = at
    quiet()
    // She may have started the video herself, to hear it first.
    if (video && busy(video)) video.pause()
    singing(true)
    row.replaceChildren()
    notes.replaceChildren()
    lyrics?.near(from)
    show('words', S.askMic)
    const to = file ? Math.min(file.channels[0].length / file.rate, from + LONGEST_GO) : from + LONGEST_GO
    const pieces: Piece[] = []
    const went = new Went()
    let over = false
    /** The audio clock's time when the music's first sample sounded; for a video, worked out from where it is once it really moves. */
    let musicAt: number | null = null
    let music: SoundPlayer | null = null
    let playing: RangePlayer | null = null
    let cancelCount: (() => void) | null = null
    let follow = 0
    let tail = 0
    let ad = false
    /** Where the song is now. */
    let songAt = from
    const put = () => {
      over = true
      cancelCount?.()
      cancelAnimationFrame(follow)
      window.clearTimeout(tail)
      music?.destroy()
      playing?.destroy()
      ears?.close()
      ears = null
      count.show(null)
      end = () => undefined
    }
    end = (keep) => {
      if (keep && musicAt != null) return void finish(true)
      put()
      // Her music went before she could sing: nothing is going on any more.
      if (keep) rest(null)
    }
    let mic = ''
    try {
      ears = await openEars(left.signal, () => {
        // What she has sung so far is hers.
        if (musicAt != null) return void finish(true, S.micStopped)
        put()
        rest(S.micStopped, { words: S.startAgain })
      })
      mic = ears.name
    } catch (err) {
      if (left.signal.aborted || over) return
      console.warn('[solostudio] microphone failed', err)
      put()
      return rest(S.noMic, { words: KID_COPY.practice.tryAgain })
    }
    // Her music went while the iPad was asking.
    if (over) return put()
    const clock = audioContext()!
    const rate = ears.rate
    const light = loudLight(rate)
    let lit = -1
    let far = false
    ears.to((samples, when) => {
      if (ad) return
      pieces.push({ at: when, samples })
      if (musicAt == null) return light.quiet(samples)
      light.push(samples, hasWords(words, songAt))
      const n = light.bars()
      if (n !== lit) bars.forEach((b, i) => b.classList.toggle('is-on', i < n))
      lit = n
      if (light.far() !== far) show((far = light.far()) ? 'words' : 'meter', far ? S.closer : '')
    })
    let counted = clock.currentTime

    async function finish(stopped: boolean, nothing: string | null = null): Promise<void> {
      if (over) return
      over = true
      const first = pieces[0]?.at ?? 0
      const began = musicAt
      const until = clock.currentTime
      put()
      const samples = joined(pieces, rate)
      // Stopped before the music came in: there is nothing to hear, but the go before is still there.
      if (began == null || samples.length < rate || (stopped && until - began < 1)) return rest(nothing ?? (last ? null : S.nothing), undefined, stopped)
      const at = (t: number) => Math.max(0, Math.round((t - first) * 1000) / 1000)
      const next = words.starts?.find((t) => t > from) ?? from
      const seconds = Math.min(to - from, until - began)
      const sung: Sung = {
        from,
        // What really played: her track may be in the save and not on this iPad.
        on: file ? tuneMusic(d) : `yt:${d.track.standInYoutubeId}`,
        musicAt: at(began),
        seconds,
        quiet: [at(counted + 0.2), at(counted + COUNT_IN_LEAD_MS / 1000 - 0.1)],
        lead: [at(began + 0.1), at(began + Math.max(0.1, next - from))],
        late: null,
      }
      show('words', S.mixing)
      row.replaceChildren()
      const its = file && { rate: file.rate, channels: file.channels.map((c) => c.subarray(Math.round(from * file!.rate), Math.round((from + seconds) * file!.rate))) }
      const start = from
      const { sound, leaked } = await mixed(samples, rate, its, sung)
      if (left.signal.aborted) return
      last = { samples, rate, sung, sound, song: its ? (t) => start + t : (t) => went.when(sung.musicAt + t), saved: false }
      rest(null, undefined, stopped)
      if (micKind(mic) === 'bluetooth') notes.replaceChildren(h('p', { class: 'note mic-note' }, fill(S.micNote, { mic })))
      else if (leaked) notes.replaceChildren(h('p', { class: 'note sing-tip' }, S.headphones))
      play(last)
    }

    // Nor does a second tap on Record stop it again.
    const stop = roundButton('stop', S.stopWhen, () => {
      if (musicAt != null) return void finish(true)
      // Past the count-in, and her music never got going: she may have sung, so she is told.
      const stuck = !cancelCount && !ad && !last
      put()
      rest(stuck ? S.nothing : null, undefined, true)
    }).el
    soon(stop)
    row.replaceChildren(stop)
    /** Count her in, then her music. What the microphone heard before this, an ad say, isn't hers. */
    const countHer = () => {
      ad = false
      pieces.length = 0
      counted = clock.currentTime
      show('count')
      cancelCount = runCountIn(d.tempo.bpm, 1, (w) => count.show(w), () => {
        cancelCount = null
        if (!over) start()
      })
    }
    const lightUp = (t: number, since: number) => {
      songAt = t
      time.textContent = clockTime(since)
      lyrics?.update(t, 1)
    }
    const start = () => {
      time.textContent = clockTime(0)
      show('meter')
      const ended = () => {
        window.clearTimeout(tail)
        tail = window.setTimeout(() => void finish(false), TAIL_MS)
      }
      if (file) {
        const its = file
        music = soundPlayer(its.channels.map((c) => c.subarray(Math.round(from * its.rate), Math.round(to * its.rate))), its.rate, ended)
        const zero = music?.play() ?? clock.currentTime
        musicAt = zero
        const step = () => {
          const since = Math.max(0, clock.currentTime - zero)
          lightUp(from + since, since)
          follow = requestAnimationFrame(step)
        }
        step()
      } else if (video) {
        const p = video
        playing ??= new RangePlayer(p, from, to, 1)
        let before = -Infinity
        playing.onTick = (t) => {
          // A video that only loads says it plays, and may jump to its place while it does: only one that runs is music.
          // Its first moment counts, so a wait later on takes nothing away from what she sang before it.
          if (p.playing() && before >= from - 0.05 && t > before && t < before + 1) musicAt ??= clock.currentTime - (t - from)
          before = t
          if (musicAt == null) return
          if (pieces.length) went.add(clock.currentTime - pieces[0].at, t)
          lightUp(t, Math.max(0, clock.currentTime - musicAt))
        }
        playing.onStop = ended
        playing.onAd = (on) => {
          window.clearTimeout(tail)
          if (!on) return countHer()
          // One in the middle of her song: what she has sung so far is hers.
          if (musicAt != null) return void finish(true)
          ad = true
          show('words', S.afterAd)
          tail = window.setTimeout(() => (put(), rest(null)), AD_WAIT * 1000)
        }
        void playing.playFromTop().then((ok) => ok || over || (put(), rest(S.nothing)))
        // It may take a while to load, but not for ever with the microphone open.
        tail = window.setTimeout(() => void finish(false), (LONGEST_GO + WAIT) * 1000)
      }
    }
    // Still on an ad from before: that comes first, and then her count-in.
    if (video?.ad?.()) start()
    else countHer()
  }

  // ---- Her music ----------------------------------------------------------------------------------

  if (!d.track.mediaId && !d.track.standInYoutubeId) show('words', S.needsMusic)
  else
    void (async () => {
      file = d.track.mediaId ? await partMusic(d.track.mediaId, 0, Infinity) : null
      if (left.signal.aborted) return
      lyrics?.tapped((i) => void record(goFrom(words.starts![i])))
      // Her part's words, once all there is on the page is there.
      const herPart = () => section && lyrics?.near(place ? place.start : from)
      if (file) {
        herPart()
        return rest(null)
      }
      // Her track as a file plays from memory; a video has to be on the page.
      if (!d.track.standInYoutubeId) return show('words', S.needsMusic)
      const lost = () => {
        without = true
        end(true)
        if (!going) rest(null)
      }
      const back = () => {
        without = false
        if (!left.signal.aborted && !going) rest(null)
      }
      video = youTubeIn(area, d.track.standInYoutubeId, lost, undefined, back)
      herPart()
      return video.ready.then(back, () => undefined)
    })()

  return () => {
    left.abort()
    end()
    ears?.close()
    stopMixing()
    quiet()
    video?.destroy()
    soundIsFor('auto')
  }
}
