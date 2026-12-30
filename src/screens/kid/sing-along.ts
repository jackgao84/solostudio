/**
 * Step 1 of singing a part (version 1.18): sing along with the singer, round and round, with the words lighting
 * up. It plays her track with the singer turned up when there is a guide file, or else a video with the singer in
 * it. When nobody has marked her part on that video it starts close to it, and she makes her own loop there.
 */
import { go, save } from '../../app/ctx'
import type { Screen } from '../../app/router'
import { KID_COPY } from '../../content/kid'
import type { Player } from '../../media/player'
import { RepLoop } from '../../media/reploop'
import { singWith } from '../../model/sing-loops'
import { lineStarts } from '../../model/sync'
import { mapTime, playRange, spanOf } from '../../model/timing'
import { button } from '../../ui/components'
import { CountInView } from '../../ui/countin'
import { h } from '../../ui/dom'
import { bigVideo } from '../../ui/big-video'
import { LoopButtons } from '../../ui/loop'
import { LyricsView } from '../../ui/lyrics'
import { referencePlayer, trackSource } from '../../ui/video'
import { voiceControl } from '../../ui/voice-control'
import { kidScreen } from './common'
import { singTop, stepBar } from './sing-steps'

const S = KID_COPY.sing
const P = KID_COPY.practice

export const singAlongScreen: Screen = (root, { params }) => {
  const d = save()
  const section = d.sections.find((s) => s.id === params.section)
  if (!section) return go('/sing')
  const big = bigVideo()
  const el = kidScreen(root, 'sing-along', singTop(big.el), h('h1', null, section.name), stepBar(section, 'along'))
  const plan = singWith(d, section)
  if (!plan) return void el.append(h('p', { class: 'note' }, S.needsMusic))

  const place = spanOf(section.track)
  /** Her part's start and end on what plays; with no end, she makes her own loop. */
  const { from, to } = plan.kind === 'video' ? { from: plan.from, to: plan.to ?? Infinity } : place ? playRange(place) : { from: 0, to: Infinity }
  const own = to === Infinity
  const lyrics = section.lines.length ? new LyricsView(section.lines, lineStarts(section.lines.map((l) => l.time), place), place?.end ?? null) : null
  const area = h('div', { class: 'player-area' })
  const count = new CountInView()
  const play = button(P.play, () => loop?.toggle(), { variant: 'primary', class: 'btn--huge', disabled: true })
  const next = button(S.alongNext, () => go(`/sing/${section.id}/loops`), { class: 'btn--huge' })
  const controls = h('div', { class: 'controls' }, count.el)
  const stage = h('div', { class: `stage${lyrics ? ' has-side' : ''}` }, h('div', { class: 'player-col' }, area, h('div', { class: 'answer main-actions' }, play, next), controls), lyrics ? h('div', { class: 'side' }, lyrics.el) : null)
  big.of(stage)
  el.append(h('p', { class: 'sing-how' }, own ? S.alongFind : plan.kind === 'track' && !plan.singer ? S.alongOwn : S.alongHow), stage)

  let gone = false
  let player: Player | null = null
  let loop: RepLoop | null = null

  /** The moment of her music for a moment of what plays, when that is known. */
  const onTrack = (t: number): number | null => {
    if (!place || own) return null
    if (plan.kind === 'track') return t
    return plan.inTime && plan.span ? mapTime(plan.span, place, t) : null
  }

  void (async () => {
    if (plan.kind === 'video') player = referencePlayer(area, plan.ref)
    else {
      const src = await trackSource(area, d, undefined, plan.singer ? 'full' : 'off')
      if (gone) return src?.player.destroy()
      if (!src) return void el.append(h('p', { class: 'note' }, S.needsMusic))
      player = src.player
      const voice = plan.singer && !src.standIn ? voiceControl(d, 'full') : null
      if (voice) {
        voice.attach(player)
        controls.after(voice.el)
      }
    }
    const p = player
    // Her loop goes round as soon as she has made it; a nudge counts from the next time round.
    const mine = own ? new LoopButtons(() => p.time(), (_l, why) => why !== 'nudged' && loop?.again()) : null
    if (mine) controls.after(mine.el)
    loop = new RepLoop(p, () => ({ from: mine?.loop?.from ?? from, to: mine?.loop?.to ?? to, speed: 1 }), () => save().tempo.bpm)
    loop.onState = (s) => (play.textContent = s === 'counting' || s === 'playing' || s === 'resting' ? P.pause : P.play)
    loop.onCount = (w) => count.show(w)
    loop.onTick = (t) => {
      const at = onTrack(t)
      if (at != null) lyrics?.update(at, 1)
    }
    play.disabled = false
  })()

  return () => {
    gone = true
    big.destroy()
    loop?.destroy()
    player?.destroy()
  }
}
