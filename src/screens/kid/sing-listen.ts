/**
 * Hear the singer (version 1.20): the whole song with the singer in it, and the words lighting up. She sings along or
 * only listens; nothing is recorded here.
 */
import { go, save } from '../../app/ctx'
import type { Screen } from '../../app/router'
import { KID_COPY } from '../../content/kid'
import type { Player } from '../../media/player'
import { RepLoop } from '../../media/reploop'
import { routineIn, usesVoice } from '../../model/routine-type'
import { singer, singerFrom, songMoment } from '../../model/sing-with'
import { songLines } from '../../model/song-lines'
import { button } from '../../ui/components'
import { CountInView } from '../../ui/countin'
import { h } from '../../ui/dom'
import { icon } from '../../ui/icons'
import { LyricsView } from '../../ui/lyrics'
import { referencePlayer, trackSource } from '../../ui/video'
import { voiceControl } from '../../ui/voice-control'
import { kidScreen } from './common'
import { singTop } from './sing-top'

const S = KID_COPY.sing
const P = KID_COPY.practice

export const singListenScreen: Screen = (root, { query }) => {
  const d = save()
  if (!usesVoice(routineIn(d))) return go('/today')
  const part = d.sections.find((s) => s.id === query.get('part'))?.id ?? null
  const record = part ? `/sing/${part}/record` : '/sing/song'
  const who = singer(d)
  if (!who) return void window.location.replace(`#${record}`)
  const from = singerFrom(d, who, part)
  const words = songLines(d)
  const lyrics = words.lines.length ? new LyricsView(words.lines, words.starts, words.ends) : null
  const area = h('div', { class: 'player-area' })
  const count = new CountInView()
  const play = button(P.play, () => loop?.toggle(), { variant: 'primary', class: 'btn--huge', disabled: true })
  const says = h('div', { class: 'sing-says', 'data-show': 'words' }, h('p', { class: 'sing-now' }, S.listenHow), count.el)
  const ctl = h('div', { class: 'sing-ctl' }, says, h('div', { class: 'sing-buttons' }, play))
  kidScreen(root, 'sing-listen', singTop(button([icon('mic'), S.singAndRecord], () => go(record), { class: 'record-voice' })), h('h1', { class: 'sr-only' }, S.hearSinger), h('div', { class: `sing-stage${lyrics ? '' : ' no-words'}` }, area, lyrics?.el ?? '', ctl))

  let gone = false
  let player: Player | null = null
  let loop: RepLoop | null = null
  void (async () => {
    if (who.kind === 'video') player = referencePlayer(area, who.ref)
    else {
      const src = await trackSource(area, d, undefined, 'full')
      if (gone) return src?.player.destroy()
      if (!src) return void window.location.replace(`#${record}`)
      player = src.player
      const voice = voiceControl(d, 'full')
      if (voice) {
        voice.attach(player)
        ctl.append(voice.el)
      }
    }
    // The words from where it starts.
    const starts = (who.kind === 'track' ? from : songMoment(d, who.ref, from)) ?? 0
    loop = new RepLoop(
      player,
      () => {
        lyrics?.near(starts)
        return { from, to: Infinity, speed: 1 }
      },
      () => save().tempo.bpm,
    )
    loop.onState = (s) => (play.textContent = s === 'counting' || s === 'playing' || s === 'resting' ? P.pause : P.play)
    loop.onCount = (w) => {
      says.setAttribute('data-show', w ? 'count' : 'words')
      count.show(w)
    }
    loop.onTick = (t) => {
      const at = who.kind === 'track' ? t : songMoment(d, who.ref, t)
      if (at != null) lyrics?.update(at, 1)
    }
    play.disabled = false
  })()

  return () => {
    gone = true
    loop?.destroy()
    player?.destroy()
  }
}
