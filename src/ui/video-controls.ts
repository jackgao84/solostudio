/**
 * Controls for a lesson's video (version 1.2): play and pause, slower and faster, and her own loop.
 * YouTube offers 50%, 75% and 100%; a video on the iPad goes from 50% to 100% in 5% steps.
 */
import { KID_COPY } from '../content/kid'
import { busy, type Player } from '../media/player'
import { button } from './components'
import { fill, h } from './dom'
import { LoopButtons, type Loop } from './loop'

const P = KID_COPY.practice

export interface VideoControls {
  el: HTMLElement
  /** Play one bit round and round, at this speed (version 1.15); every button works on it as on her own loop. `over`: she stopped it, or made her own. */
  around(bit: Loop, speed: number, over: () => void): void
  destroy: () => void
}

export function videoControls(player: Player): VideoControls {
  let speed = 1
  /** What it played at before the app slowed it down for a moment (version 1.15); stopping the loop goes back to it. */
  let before: number | null = null
  let bitOver: (() => void) | null = null
  let raf = 0
  const playBtn = button(P.play, () => {
    if (busy(player)) player.pause()
    else player.play()
  })
  const speedEl = h('p', { class: 'speed' }, fill(P.speed, { speed: 100 }))
  const setSpeed = (to: number) => {
    speed = player.setRate(to)
    speedEl.textContent = fill(P.speed, { speed: Math.round(speed * 100) })
  }
  const change = (dir: -1 | 1) => {
    const steps = player.kind === 'youtube' ? [0.5, 0.75, 1] : Array.from({ length: 11 }, (_, i) => Math.round((0.5 + i * 0.05) * 100) / 100)
    const at = steps.reduce((best, r, i) => (Math.abs(r - speed) < Math.abs(steps[best] - speed) ? i : best), 0)
    before = null
    setSpeed(steps[Math.min(steps.length - 1, Math.max(0, at + dir))])
  }
  const loop = new LoopButtons(
    () => player.time(),
    (l, why) => {
      if (why !== 'nudged') {
        bitOver?.()
        bitOver = null
      }
      if (l && why === 'made') {
        before = null
        player.seek(l.from)
        player.play()
      }
      if (!l && before != null) {
        setSpeed(before)
        before = null
      }
    },
  )
  // A loop to the very end: the video stops there by itself, so it is started again from the loop's start.
  player.onEnded = () => {
    if (!loop.loop) return
    player.seek(loop.loop.from)
    player.play()
  }
  // Keep the button's word and her loop in step with the video.
  const tick = () => {
    const playing = player.playing()
    const word = busy(player) ? P.pause : P.play
    if (playBtn.textContent !== word) playBtn.textContent = word
    if (playing && loop.loop && player.time() >= loop.loop.to) player.seek(loop.loop.from)
    raf = window.requestAnimationFrame(tick)
  }
  raf = window.requestAnimationFrame(tick)
  const el = h('div', { class: 'video-controls stack' }, h('div', { class: 'row' }, playBtn), h('div', { class: 'row video-controls__speed' }, button(P.slower, () => change(-1), { variant: 'quiet' }), speedEl, button(P.faster, () => change(1), { variant: 'quiet' })), loop.el)
  const around = (bit: Loop, at: number, over: () => void) => {
    bitOver = over
    before ??= speed
    loop.set(bit)
    setSpeed(at)
    player.seek(bit.from)
    player.play()
  }
  return { el, around, destroy: () => window.cancelAnimationFrame(raf) }
}
