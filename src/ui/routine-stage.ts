/**
 * One timed step of the Showtime routine on its own stage, never over a player (version 1.1; shared
 * with Show day in 1.5): the breathing circle (in for 4 seconds, out for 6, for the breaths a grown-up
 * chose), "I'm excited!", the walk to her spot with a countdown, the opening pose held for a spoken
 * "5, 6, 7, 8" on the beat of her track, and the bow steps.
 */
import { hush, say } from '../audio/voice'
import { KID_COPY } from '../content/kid'
import { countInSchedule } from '../model/countin'
import { BREATH_IN_S, BREATH_OUT_S, POSE_CUE_MS, type RoutineStep } from '../model/routine'
import { h } from './dom'

const S = KID_COPY.showtime

/**
 * The stage for step `s`, and run(), which plays it out. `wait` resolves false once the routine has
 * been stopped (then run() resolves false at once); run() resolves true when the step is over.
 */
export function routineStage(s: RoutineStep, wait: (ms: number) => Promise<boolean>, bpm: number | null): { el: HTMLElement; run: () => Promise<boolean> } {
  const stage = h('div', { class: 'routine-stage', 'data-step': s.id })
  const run = async (): Promise<boolean> => {
    if (s.id === 'breathe') {
      const word = h('span', { class: 'breath-word' })
      const circle = h('div', { class: 'breath-circle', 'data-phase': 'out' }, word)
      stage.append(h('p', { class: 'routine-words' }, s.words), h('div', { class: 'breath-wrap' }, circle))
      const breaths = Math.round((s.seconds ?? 0) / (BREATH_IN_S + BREATH_OUT_S))
      for (let k = 0; k < breaths; k++) {
        for (const [phase, secs, text] of [
          ['in', BREATH_IN_S, S.breatheIn],
          ['out', BREATH_OUT_S, S.breatheOut],
        ] as const) {
          circle.style.setProperty('--breath-s', `${secs}s`)
          circle.setAttribute('data-phase', phase)
          word.textContent = text
          say(text)
          if (!(await wait(secs * 1000))) return false
        }
      }
      return true
    }
    stage.append(h('p', { class: 'routine-words' }, s.words))
    if (s.cue) say(s.cue)
    if (s.id === 'walk') {
      const count = h('p', { class: 'walk-count', 'aria-live': 'polite' })
      stage.append(count)
      for (let n = s.seconds ?? 0; n > 0; n--) {
        count.textContent = String(n)
        if (!(await wait(1000))) return false
      }
      return true
    }
    if (s.id === 'pose') {
      const count = h('p', { class: 'count-in' })
      stage.append(count)
      const plan = countInSchedule(bpm, 1, POSE_CUE_MS)
      let at = 0
      for (const [i, ms] of plan.beats.entries()) {
        if (!(await wait(ms - at))) return false
        at = ms
        const w = s.count?.[i] ?? ''
        count.textContent = w
        say(w)
      }
      if (!(await wait(plan.playAt - at))) return false
      hush()
      return true
    }
    return wait((s.seconds ?? 0) * 1000)
  }
  return { el: stage, run }
}
