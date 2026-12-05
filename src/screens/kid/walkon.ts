/**
 * The walk-on on its own (version 1.5, the day before the show): Showtime's walk to her spot with a
 * countdown, then the opening pose held for a spoken "5, 6, 7, 8". No music. A press-and-hold stops
 * it. With autoStart (in the guided session) it begins once the session's cue has been said.
 */
import { save } from '../../app/ctx'
import { GATE_HOLD_MS } from '../../app/gate'
import { hush } from '../../audio/voice'
import { KID_COPY } from '../../content/kid'
import { walkOnRoutine } from '../../model/routine'
import { button, holdButton } from '../../ui/components'
import { h } from '../../ui/dom'
import { routineStage } from '../../ui/routine-stage'

const S = KID_COPY.showtime
/** In the session: time for "Next: Walk-on" to be said first. */
const AUTO_START_MS = 2500

export function walkOnRun(opts: { autoStart?: boolean } = {}): { el: HTMLElement; destroy: () => void } {
  const stageSlot = h('div', { class: 'walkon-stage' })
  const actions = h('div', { class: 'row walkon-actions' })
  const el = h('section', { class: 'walkon stack' }, stageSlot, actions)
  let run = 0
  let gone = false
  /** A walk-on is under way (only then does leaving the page hush the coach). */
  let running = false
  const timers = new Set<number>()

  /** Wait, unless this run is stopped meanwhile (then false). */
  const wait = (ms: number, id: number) =>
    new Promise<boolean>((resolve) => {
      const t = window.setTimeout(() => {
        timers.delete(t)
        resolve(id === run && !gone)
      }, Math.max(0, ms))
      timers.add(t)
    })

  /** Stops the walk-on, and a start still to come. */
  const cancel = () => {
    run++
    for (const t of timers) window.clearTimeout(t)
    timers.clear()
    if (running) hush()
    running = false
  }

  /** Before (or after) the walk-on: the button to start it, and once done, the line that says so. */
  function idle(done: boolean): void {
    stageSlot.replaceChildren(...(done ? [h('p', { class: 'routine-done', role: 'status' }, S.walkOnDone)] : []))
    actions.replaceChildren(button(S.practiseWalkOn, () => void start(), { variant: done ? undefined : 'primary', class: 'btn--huge' }))
  }

  async function start(): Promise<void> {
    cancel()
    const id = run
    running = true
    actions.replaceChildren(
      holdButton(S.stopHold, GATE_HOLD_MS, () => {
        cancel()
        idle(false)
      }, 'stop-hold'),
    )
    for (const s of walkOnRoutine(save().showtime)) {
      const r = routineStage(s, (ms) => wait(ms, id), save().tempo.bpm)
      stageSlot.replaceChildren(r.el)
      if (!(await r.run())) return
    }
    running = false
    idle(true)
  }

  idle(false)
  if (opts.autoStart) {
    const t = window.setTimeout(() => {
      timers.delete(t)
      if (!gone) void start()
    }, AUTO_START_MS)
    timers.add(t)
  }

  return {
    el,
    destroy: () => {
      gone = true
      cancel()
    },
  }
}
