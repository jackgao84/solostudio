/**
 * Show day (version 1.5). On the show date home is this calm page in place of the plan (see
 * today.ts): no new learning, no ladder steps, just five steps to get ready, in order: the warm-up, one
 * marking run of the whole routine with her track, the Showtime walk-on and bow with no song, the
 * breathing circle, and "I'm excited". "Let's get ready" opens the next step she hasn't done; each step
 * says what it is first (as in the guided session) and starts by itself, then Next goes on.
 *
 * The marking run: "mark through your solo once at half energy", the count-in, then her whole track
 * from the top with the words (as in Showtime), a progress bar and a press-and-hold to stop. Nothing is
 * ever said over it. The audience (if it is on): applause at the bow, the crowd during "I'm excited".
 *
 * A grown-up can open /showday early to try it: the page says so, and nothing is kept in her days.
 * Everything here is in the app's bundle, her track is on the iPad and the coach's clips are cached,
 * so it all works offline.
 */
import { go, save, today, update } from '../../app/ctx'
import { GATE_HOLD_MS } from '../../app/gate'
import type { Screen } from '../../app/router'
import { playApplause, startCrowd, type SoundHandle } from '../../audio/sfx'
import { sayMs } from '../../audio/speech-plan'
import { hush, say } from '../../audio/voice'
import { KID_COPY } from '../../content/kid'
import { ROUTINES } from '../../content/routines'
import { COUNT_IN_WORDS, countInSchedule } from '../../model/countin'
import { START_CHOICES } from '../../model/guide'
import {
  SHOW_DAY_STEPS,
  isShowDay,
  isShowDayStep,
  nextShowDayStep,
  showDayCue,
  showDayDone,
  showDayDoneId,
  showDayDoneLine,
  showDayHow,
  showDayRoutine,
  showDayTitle,
  type ShowDayStep,
} from '../../model/showday'
import { LINE_LEAD } from '../../model/sync'
import { RangePlayer } from '../../media/player'
import type { VoiceLevel } from '../../storage/schema'
import { button, holdButton, toggle } from '../../ui/components'
import { fill, h } from '../../ui/dom'
import { routineStage } from '../../ui/routine-stage'
import { trackSource, type TrackSource } from '../../ui/video'
import { voiceControl } from '../../ui/voice-control'
import { kidScreen, topbar } from './common'
import { songLines } from './showtime'

const D = KID_COPY.showDay
const S = KID_COPY.showtime
/** In "Let's get ready": the least time for "Next: …" before a step starts by itself. */
const AUTO_START_MS = 2500

/** Where "Let's get ready" goes: the next step she hasn't done (from the top once all are done). */
function getReadyRoute(done: readonly ShowDayStep[]): string {
  return `/showday/${nextShowDayStep(done) ?? SHOW_DAY_STEPS[0]}?go=1`
}

/**
 * The Show day page: what today is about, "Let's get ready" and the five steps with a Done mark on
 * each she has done. Home shows it on the show date; /showday shows it any day (a grown-up trying it).
 */
export function showDayView(opts: { tryEarly: boolean }): HTMLElement {
  const done = opts.tryEarly ? [] : showDayDone(save(), today())
  const ready = done.length === SHOW_DAY_STEPS.length
  return h(
    'section',
    { class: 'showday' },
    opts.tryEarly ? h('p', { class: 'showday-try note' }, D.tryEarly) : null,
    h('p', { class: 'showday-intro' }, D.intro),
    h('div', { class: 'today__start' }, button(D.start, () => go(getReadyRoute(done)), { variant: 'primary', class: 'btn--huge' })),
    ready ? h('p', { class: 'showday-ready', role: 'status' }, D.ready) : null,
    h(
      'ol',
      { class: 'showday-steps' },
      ...SHOW_DAY_STEPS.map((s) => {
        const isDone = done.includes(s)
        const title = showDayTitle(s)
        return h(
          'li',
          { class: `showday-step${isDone ? ' is-done' : ''}`, 'data-step': s },
          h('div', { class: 'block__info' }, h('p', { class: 'block__title' }, title), h('p', { class: 'block__meta' }, showDayHow(s)), isDone ? h('p', { class: 'block__done' }, KID_COPY.today.doneMark) : null),
          h('div', { class: 'block__actions' }, button(KID_COPY.today.start, () => go(`/showday/${s}`), { label: fill(KID_COPY.today.startLabel, { title }) })),
        )
      }),
    ),
  )
}

/** /showday: the same page on any day (a grown-up opens it early from the grown-ups' area to try it). */
export const showDayScreen: Screen = (root) => {
  kidScreen(root, 'showday', topbar(), h('h1', null, D.title), showDayView({ tryEarly: !isShowDay(save(), today()) }))
}

/** /showday/:step: one step. With ?go=1 ("Let's get ready" or Next) it says what it is and starts by itself. */
export const showDayStepScreen: Screen = (root, { params, query }) => {
  const param = params.step
  if (!isShowDayStep(param)) {
    go('/showday')
    return
  }
  const step: ShowDayStep = param
  // The day this step counts for, fixed as it opens (a step that ends after midnight still counts for it).
  const date = today()
  const real = isShowDay(save(), date)
  const home = real ? '/today' : '/showday'
  const back = button(real ? KID_COPY.nav.today : D.title, () => go(home), { variant: 'quiet' })
  const el = kidScreen(root, 'showday-step', h('nav', { class: 'topbar' }, back, h('span', { class: 'topbar__spacer' })))
  el.setAttribute('data-step', step)
  const top = h('div', { class: 'stack showtime-top' })
  const playerArea = h('div', { class: 'player-area', hidden: true })
  const bottom = h('div', { class: 'stack showtime-bottom' })
  el.append(top, playerArea, bottom)

  let run = 0
  let gone = false
  const timers = new Set<number>()
  let keepTimer = 0
  let autoTimer = 0
  let autoDue = false
  let range: RangePlayer | null = null
  let src: TrackSource | null = null
  let loaded = step !== 'mark'
  let crowd: SoundHandle | null = null
  let clap: SoundHandle | null = null
  let words = save().settings.showtimeLyrics
  /** The voice (1.4): like Showtime, it starts at Off; Light is her choice before she begins. */
  let voice: VoiceLevel = 'off'

  /** Wait, unless this run is stopped meanwhile (then false). */
  const wait = (ms: number, id: number) =>
    new Promise<boolean>((resolve) => {
      const t = window.setTimeout(() => {
        timers.delete(t)
        resolve(id === run && !gone)
      }, Math.max(0, ms))
      timers.add(t)
    })

  /** Stops whatever is running, and a start still to come (the audience too, unless `keepAudience`: its fade carries on). */
  const cancel = (keepAudience = false) => {
    run++
    window.clearTimeout(autoTimer)
    autoDue = false
    for (const t of timers) window.clearTimeout(t)
    timers.clear()
    window.clearTimeout(keepTimer)
    hush()
    range?.destroy()
    range = null
    playerArea.hidden = true
    if (!keepAudience) {
      crowd?.stop()
      clap?.stop()
      crowd = clap = null
    }
  }

  const audienceOn = () => save().sound.audience
  const stopHold = () => h('div', { class: 'row' }, holdButton(S.stopHold, GATE_HOLD_MS, () => startView(), 'stop-hold'))

  function startView(): void {
    cancel()
    drawStart()
  }

  /** The step before it starts: what it is, and Start (drawn again once her track has loaded, without stopping anything). */
  function drawStart(): void {
    top.replaceChildren(h('h1', null, showDayTitle(step)), h('p', null, showDayHow(step)))
    if (step === 'warmup') {
      top.append(h('ol', { class: 'routine' }, ...ROUTINES.warmup.steps.map((s) => h('li', { class: 'routine-step' }, s))))
      bottom.replaceChildren(h('div', { class: 'answer main-actions' }, button(KID_COPY.block.allDone, () => finish(), { variant: 'primary', class: 'btn--huge' })))
      return
    }
    if (step === 'mark') {
      if (src?.sayStandIn) top.append(h('p', { class: 'note' }, S.standIn))
      if (loaded && !src) top.append(h('p', { class: 'note' }, KID_COPY.practice.needsTrack))
      const vc = src && !src.standIn ? voiceControl(save(), voice, START_CHOICES) : null
      if (vc && src) {
        vc.attach(src.player)
        vc.el.addEventListener('click', () => (voice = vc.level()))
      }
      bottom.replaceChildren(
        h(
          'div',
          { class: 'row' },
          toggle(S.showWords, words, (on) => {
            words = on
            update((d) => (d.settings.showtimeLyrics = on))
          }),
        ),
        ...(vc ? [vc.el] : []),
        h(
          'div',
          { class: 'row' },
          button(KID_COPY.today.start, () => void mark(), { variant: 'primary', class: 'btn--huge', disabled: !loaded || !src }),
          // With no track on the iPad she can still mark it through, and carry on.
          loaded && !src ? button(KID_COPY.block.allDone, () => finish()) : null,
        ),
      )
      return
    }
    bottom.replaceChildren(h('div', { class: 'row' }, button(KID_COPY.today.start, () => void routine(), { variant: 'primary', class: 'btn--huge' })))
  }

  /** The walk-on and bow, the breathing circle, or "I'm excited": Showtime's own steps. */
  async function routine(): Promise<void> {
    cancel()
    const id = run
    for (const s of showDayRoutine(step, save().showtime)) {
      if (s.id === 'excited' && audienceOn()) crowd = startCrowd()
      if (s.id === 'bow' && audienceOn()) clap = playApplause()
      const r = routineStage(s, (ms) => wait(ms, id), save().tempo.bpm)
      top.replaceChildren(r.el)
      bottom.replaceChildren(stopHold())
      if (!(await r.run())) return
    }
    // The crowd fades as "I'm excited" ends; the applause plays out by itself.
    crowd?.stop(1.2)
    crowd = null
    finish()
  }

  /** The marking run: how to do it, the count-in, then her whole track from the top. */
  async function mark(): Promise<void> {
    if (!src) return
    cancel()
    const id = run
    const stage = h('div', { class: 'routine-stage', 'data-step': 'mark' }, h('p', { class: 'routine-words' }, D.markHow))
    top.replaceChildren(stage)
    bottom.replaceChildren(stopHold())
    say(D.markHow)
    if (!(await wait(sayMs(D.markHow) + 300, id))) return
    const count = h('p', { class: 'count-in' })
    stage.append(count)
    const plan = countInSchedule(save().tempo.bpm, 1)
    let at = 0
    for (const [i, ms] of plan.beats.entries()) {
      if (!(await wait(ms - at, id))) return
      at = ms
      count.textContent = COUNT_IN_WORDS[i]
      say(COUNT_IN_WORDS[i])
    }
    if (!(await wait(plan.playAt - at, id))) return
    hush()
    if (await track(id)) finish()
  }

  /** Her whole track from the top: no pause, keep going, a press-and-hold to stop. */
  function track(id: number): Promise<boolean> {
    if (!src) return Promise.resolve(false)
    const lines = songLines()
    const lyric = h('span', { class: 'showtime-lyric is-idle' }, D.markTitle)
    const keep = h('span', { class: 'keep-going', role: 'status', hidden: true }, h('span', null, S.keepGoing), h('span', { class: 'note' }, S.keepGoingMore))
    const bar = h('div', { class: 'progress__bar' })
    const stageEl = h('button', { type: 'button', class: 'showtime-stage' }, lyric, keep)
    stageEl.addEventListener('click', () => {
      keep.hidden = false
      window.clearTimeout(keepTimer)
      keepTimer = window.setTimeout(() => (keep.hidden = true), 2500)
    })
    top.replaceChildren(stageEl)
    playerArea.hidden = !src.standIn
    bottom.replaceChildren(h('p', { class: 'mark-note' }, KID_COPY.practice.energyHalf), h('div', { class: 'progress', 'aria-hidden': 'true' }, bar), stopHold())
    const player = src.player
    const r = new RangePlayer(player, 0, player.duration() ?? Infinity, 1)
    range = r
    r.onTick = (t) => {
      if (words) {
        let current = ''
        for (const l of lines) if (l.start - LINE_LEAD <= t) current = l.text
        const text = current || D.markTitle
        if (lyric.textContent !== text) lyric.textContent = text
        lyric.classList.toggle('is-idle', !current)
      }
      const d = player.duration()
      if (d) bar.style.width = `${Math.min(100, (t / d) * 100)}%`
    }
    return new Promise((resolve) => {
      r.onStop = () => resolve(id === run && !gone)
      void r.playFromTop().then((ok) => !ok && resolve(false))
    })
  }

  /** The step is done: kept with the day (on the show date), then Next, or "you're ready". */
  function finish(): void {
    cancel(true)
    if (real) {
      update((d) => {
        const s = (d.days[date] ??= { order: [], done: [] })
        const id = showDayDoneId(step)
        if (!s.done.includes(id)) s.done.push(id)
      })
    }
    const at = SHOW_DAY_STEPS.indexOf(step)
    const next = real ? nextShowDayStep(showDayDone(save(), date), step) : (SHOW_DAY_STEPS[at + 1] ?? null)
    const ready = real ? showDayDone(save(), date).length === SHOW_DAY_STEPS.length : !next
    top.replaceChildren(
      h('h1', null, showDayTitle(step)),
      h('p', { class: 'routine-done', role: 'status' }, showDayDoneLine(step)),
      ...(ready ? [h('p', { class: 'showday-ready' }, D.ready)] : []),
    )
    bottom.replaceChildren(...(next ? [h('div', { class: 'answer main-actions' }, button(KID_COPY.session.next, () => go(`/showday/${next}?go=1`), { variant: 'primary', class: 'btn--huge' }))] : []))
    if (ready) say(D.ready)
  }

  /** "Let's get ready" and Next: once the step has been said, it starts by itself (the warm-up is hers to do). */
  const maybeAuto = () => {
    if (!autoDue || gone) return
    if (step === 'mark' && !loaded) return
    autoDue = false
    if (step === 'mark') {
      if (src) void mark()
    } else void routine()
  }

  startView()
  if (step === 'mark') {
    void (async () => {
      src = await trackSource(playerArea, save(), undefined, voice)
      if (gone) return src?.player.destroy()
      loaded = true
      playerArea.hidden = true
      // Redraw Start (now enabled) without hushing "Next: Marking run", which may still be being said.
      if (!top.querySelector('.routine-stage, .showtime-stage, .routine-done')) drawStart()
      maybeAuto()
    })()
  }
  if (query.get('go') === '1') {
    const cue = showDayCue(step)
    if (cue) say(cue)
    if (step !== 'warmup') {
      autoTimer = window.setTimeout(() => {
        autoDue = true
        maybeAuto()
      }, Math.max(AUTO_START_MS, cue ? sayMs(cue) + 300 : 0))
    }
  }

  return () => {
    gone = true
    window.clearTimeout(autoTimer)
    cancel()
    src?.player.destroy()
  }
}
