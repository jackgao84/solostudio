/**
 * Hear it back (version 1.16): one of her recordings, with the music when it is a file on this iPad and by itself
 * when it is a video. Studio sound can be switched on and off while it plays. Nothing is said about how it went.
 */
import { go, save } from '../../app/ctx'
import type { Screen } from '../../app/router'
import { decode } from '../../audio/narration'
import { audioContext } from '../../audio/sfx'
import { KID_COPY } from '../../content/kid'
import { soundIsFor } from '../../media/ears'
import { partMusic, type PartMusic } from '../../media/part-music'
import { soundPlayer, type SoundPlayer } from '../../media/sound-player'
import { hearBackSoon } from '../../media/studio'
import type { BackOut } from '../../model/studio'
import { tuneMusic } from '../../model/tunes-kept'
import { media, type MediaRecord, type Sung } from '../../storage/media'
import { readSingLate, writeSingLate } from '../../storage/sing-late'
import { button, toggle } from '../../ui/components'
import { fill, h } from '../../ui/dom'
import { kidScreen, topbar, whenOf } from './common'
import { takeNotice } from './sing-record'

const S = KID_COPY.sing
/** One tap of Sooner or Later (seconds). */
const NUDGE = 0.04

export const singBackScreen: Screen = (root, { params }) => {
  const el = kidScreen(root, 'sing-back', topbar(button(KID_COPY.nav.clips, () => go('/clips')), button(S.title, () => go('/sing'))), h('h1', null, S.hearBack))
  let gone = false
  let player: SoundPlayer | null = null
  let jobs: (() => void)[] = []
  let frame = 0
  /** The two versions, as each is ready. */
  const made: { plain: BackOut | null; studio: BackOut | null } = { plain: null, studio: null }
  let studioOn = true

  const bar = h('span', { class: 'sing-bar__done' })
  const play = button(S.hearBack, () => (player?.playing() ? stop() : start()), { variant: 'primary', class: 'btn--huge', disabled: true })
  const state = h('p', { class: 'note', role: 'status' }, S.mixing)
  const extra = h('div', { class: 'stack' })
  const draw = () => {
    if (player) bar.style.setProperty('--p', String(player.at() / Math.max(0.1, player.length)))
    if (player?.playing()) frame = requestAnimationFrame(draw)
  }
  const start = () => {
    // Playing only: at full strength, and heard even with the iPad on silent.
    soundIsFor('playback')
    player?.play()
    play.textContent = S.pause
    draw()
  }
  const stop = () => {
    player?.pause()
    ended()
  }
  const ended = () => {
    play.textContent = S.hearBack
    cancelAnimationFrame(frame)
    draw()
  }

  async function open(rec: MediaRecord, sung: Sung): Promise<void> {
    const c = audioContext()
    if (!c) return
    // Read the same way as her track, so both are at the iPad's own rate, whatever it was when she sang.
    const take = await decode(c, await rec.blob.arrayBuffer())
    const d = save()
    const music = d.track.mediaId && sung.on === tuneMusic(d) ? await partMusic(d.track.mediaId, sung.from, sung.from + sung.seconds) : null
    if (!gone) work(take.getChannelData(0), take.sampleRate, music, sung)
  }

  function work(take: Float32Array, rate: number, music: PartMusic | null, sung: Sung): void {
    for (const j of jobs) j()
    jobs = []
    made.plain = made.studio = null
    const ask = (studio: boolean) => {
      const job = hearBackSoon({ take, rate, music: music?.channels ?? null, musicAt: sung.musicAt, late: sung.late ?? readSingLate(), nudge: 0, quiet: sung.quiet, lead: sung.lead, studio })
      jobs.push(job.stop)
      job.done.then(
        (out) => {
          if (gone) return
          made[studio ? 'studio' : 'plain'] = out
          use = () => sound(rate)
          use()
          controls(() => work(take, rate, music, sung), sung)
          if (studio) return
          // Heard over the speaker it is certain, and a better start than a guess for the times it can't be heard. Never
          // over what she has set by hand: headphones are often later than the speaker.
          if (out.by === 'heard' && readSingLate() === null) writeSingLate(out.late)
          ask(true)
        },
        (err: unknown) => {
          if (gone) return
          console.warn('[solostudio] her recording was not mixed', err)
          if (!studio) state.textContent = S.gone
        },
      )
    }
    ask(false)
  }

  /** Play what is ready: the plain one until Studio sound is, then whichever she has chosen, from the same place. */
  let use = (): void => undefined
  function sound(rate: number): void {
    const out = (studioOn && made.studio) || made.plain || made.studio
    if (!out) return
    if (player) player.swap(out.channels)
    else player = soundPlayer(out.channels, rate, ended)
    play.disabled = false
    state.textContent = ''
  }

  /** Only what does something for this recording. */
  function controls(again: () => void, sung: Sung): void {
    const { plain, studio } = made
    if (!plain) return
    const move = (by: number) => {
      sung.late = Math.max(0, plain.late + by)
      writeSingLate(sung.late)
      void media().then((db) => db.note(params.id, { sung }))
      again()
    }
    extra.replaceChildren(
      studio?.touched
        ? toggle(S.studio, studioOn, (on) => {
            studioOn = on
            use()
          })
        : // The music came in through the microphone as well, and couldn't be taken out well enough.
          studio?.musicInTake
          ? h('p', { class: 'note' }, S.studioNeeds)
          : '',
      plain.withTrack && plain.by !== 'heard' ? h('div', { class: 'row' }, h('span', { class: 'note' }, S.notInTime), button(S.sooner, () => move(NUDGE)), button(S.later, () => move(-NUDGE))) : '',
    )
  }

  void (async () => {
    const rec = await (await media()).get(params.id)
    if (gone) return
    if (!rec?.sung || rec.kind !== 'take') {
      el.append(h('p', { class: 'note' }, S.gone))
      return
    }
    const section = save().sections.find((s) => `section:${s.id}` === rec.group)
    const room = takeNotice()
    el.append(
      h(
        'div',
        { class: 'stack sing-back' },
        h('p', { class: 'note' }, [section?.name, whenOf(rec)].filter(Boolean).join(' · ')),
        h('div', { class: 'row' }, play),
        h('div', { class: 'sing-bar', 'aria-hidden': 'true' }, bar),
        state,
        extra,
        h('p', { class: 'note' }, S.kept),
        room ? h('p', { class: 'notice', role: 'status' }, fill(S.deletedOne, { section: room })) : '',
        section ? h('div', { class: 'row' }, button(S.recordAgain, () => go(`/sing/${section.id}/record`))) : '',
      ),
    )
    await open(rec, rec.sung)
  })().catch((err: unknown) => {
    console.warn('[solostudio] her recording could not be opened', err)
    if (!gone) state.textContent = S.gone
  })

  return () => {
    gone = true
    for (const j of jobs) j()
    cancelAnimationFrame(frame)
    player?.destroy()
    soundIsFor('auto')
  }
}
