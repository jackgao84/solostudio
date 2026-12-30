/**
 * Home (version 1.2): lessons are the home page. The top shows only the big "Start today's
 * practice", the D-day and today's lessons (the plan's blocks, with any skill lesson due today just
 * before the block that needs it). Below: notes, the tour, checks that are due, then her whole
 * lesson path with finished lessons folded away and her stage lights on every section lesson.
 * She can move blocks (warm-up, water and cool-down stay put); a move that would strain her voice or
 * skip water is refused with a kind note. With no dates set yet, today is the next lessons on her path.
 *
 * Version 1.9: tidier, so an ordinary day fits on one screen. Today is one slim row a step, and a tap
 * anywhere on it opens it; the arrows come with "Change the order"; her path shows the next few
 * lessons until she asks for all of it; the other pages are one row of buttons with pictures.
 *
 * Version 1.13: one button for the day. Home is the big button (what comes first and how long; Carry on
 * part way through, at the place she left), the D-day, today's steps and More. The practice room, her
 * path, the other pages and Change the order wait behind More; once today is done they are simply there.
 *
 * Version 1.17: songs first. Her songs and the parts of the one she is on are at the top, so she picks
 * what to practise; the big button still takes her through it. A show that is coming is one quiet line,
 * and a few days after one home is ordinary practice again.
 */
import { go, save, sectionsInOrder, today, update } from '../../app/ctx'
import { begunToday, startSession, todaysItems } from '../../app/session'
import { LESSONS } from '../../content/lessons'
import { todayPlan } from '../../model/today'
import { lessonPathView } from '../../ui/path'
import { aheadToday, type SessionItem } from '../../model/session'
import { gateButton } from '../../app/gate'
import { askAgain, hasPicker, me } from '../../app/profiles'
import type { Screen } from '../../app/router'
import { applyUpdateIfSafe, onUpdateReady } from '../../app/sw-register'
import { DANCE_PHASE_ABOUT, PHASE_COPY, blockCopy } from '../../content/blocks'
import { KID_COPY } from '../../content/kid'
import { LADDER_COPY } from '../../content/ladders'
import { daysBetween } from '../../model/dates'
import { ddayLabel } from '../../model/stage'
import { stepById } from '../../model/ladders'
import { PINNED_TYPES, applyOrder, moveBlock, type Block, type PlanDay } from '../../model/plan'
import { dueItems } from '../../model/progress'
import { laddersFor, routineIn, usesVoice } from '../../model/routine-type'
import { button } from '../../ui/components'
import { fill, h, type Child } from '../../ui/dom'
import { icon, type IconName } from '../../ui/icons'
import { homeMode, lookingBack } from '../../model/showday'
import { kidScreen } from './common'
import { showDayView } from './showday'
import { songShelf } from './song-shelf'
import { afterShowView, nextShowView } from './aftershow'

const T = KID_COPY.today
const H = KID_COPY.home

/** More stays open while she looks around, and is folded again once she practises. */
let moreOpen = false

function countdownText(days: number, show: string): string {
  if (days <= 0) return fill(T.countdownToday, { show })
  if (days === 1) return fill(T.countdownOne, { show })
  return fill(T.countdown, { days, show })
}

export const todayScreen: Screen = (root) => {
  let stop = homeView(root, again)
  return () => stop()

  /** Another song is the one she is on: home again, for that song. */
  function again(): void {
    stop()
    root.replaceChildren()
    stop = homeView(root, again)
    root.querySelector<HTMLElement>('.song-tile.is-current')?.focus()
  }
}

function homeView(root: HTMLElement, again: () => void): () => void {
  const d = save()
  const t = today()
  // The look back lasts a few days; then practice, whether or not there is another show (1.17).
  const mode = homeMode(d, t) === 'afterShow' && !lookingBack(d, t) ? 'plan' : homeMode(d, t)
  const coming = d.show && d.show.date >= t ? d.show : null
  const el = kidScreen(root, 'today')
  const updateSlot = h('div', { class: 'update-banner', hidden: true })
  const stopUpdates = onUpdateReady(() => {
    updateSlot.hidden = false
    updateSlot.replaceChildren(button(KID_COPY.nav.newVersion, () => applyUpdateIfSafe(), { variant: 'primary' }))
  })

  // The top: Start, the D-day, today's lessons. Everything else sits below it.
  const top = h('div', { class: 'home-top' })
  const head = h('header', { class: 'today__head dday-row' })
  const hello = h('h1', { class: 'today__hello' }, d.profile.name ? fill(T.hello, { name: d.profile.name }) : T.helloNoName)
  const headText = h('div', { class: 'dday-row__text' })
  head.append(headText)
  // The greeting: above everything, or beside the D-day on the show day.
  const practising = mode !== 'showDay'
  const greet = practising ? h('div', { class: 'home-hello' }, hello) : head
  if (practising) el.append(greet)
  else headText.append(hello)
  // Version 1.6: with two or more children, a way back to "Who's practising?".
  if (hasPicker()) {
    const who = me().name || KID_COPY.who.unnamed
    greet.append(
      button(
        KID_COPY.who.switch,
        () => {
          askAgain()
          go('/who')
        },
        { variant: 'quiet', class: 'who-switch', label: fill(KID_COPY.who.switchLabel, { name: who }) },
      ),
    )
  }
  if (practising) el.append(songShelf(t, again))
  el.append(top, updateSlot)
  const below = h('div', { class: 'home-below' })
  el.append(below)
  const forHer = d.notes.forHer
  if (forHer && !forHer.seen) {
    const card = h(
      'section',
      { class: 'note-for-her card', role: 'note' },
      h('h2', null, T.noteTitle),
      h('p', { class: 'note-for-her__text' }, forHer.text),
      button(T.noteGotIt, () => {
        update((s) => {
          if (s.notes.forHer) s.notes.forHer.seen = true
        })
        card.remove()
      }),
    )
    below.append(card)
  }

  const showName = d.show?.name || T.showFallback
  // On the show date (version 1.5): the calm Show day page in place of the plan.
  if (mode === 'showDay') {
    head.prepend(h('p', { class: 'dday' }, T.ddayToday))
    headText.append(h('p', { class: 'countdown' }, countdownText(0, showName)))
    top.append(head, showDayView({ tryEarly: false }))
    below.append(h('div', { class: 'nav-row' }, button(KID_COPY.nav.sounds, () => go('/sounds'), { variant: 'quiet' })), h('div', { class: 'row' }, gateButton()))
    return () => stopUpdates()
  }
  const day = todayPlan(d, t)
  /** What this part of her plan is for: shown with the whole path. */
  let about: string | null = null
  /** What More shows and hides (1.13); null on a day with no practice left, when it is all there. */
  let folds: ((open: boolean) => void)[] | null = null
  // From the day after the show (version 1.5): what she did to get there, her thoughts, the next show.
  if (mode === 'afterShow') {
    top.append(startRow(button(KID_COPY.room.open, () => go('/room'), { class: 'btn--huge room-go' })), ...afterShowView())
    below.append(nextShowView())
  } else {
    if (coming) {
      const dday = ddayLabel(daysBetween(t, coming.date))
      if (dday) head.prepend(h('p', { class: 'dday' }, dday))
      headText.append(h('p', { class: 'countdown' }, countdownText(daysBetween(t, coming.date), showName)))
    }
    if (day && coming) headText.append(h('p', { class: 'phase' }, PHASE_COPY[day.phase].name))
    // One main action: the guided session through today's lessons.
    const items = todaysItems()
    // Version 1.13: the practice room is behind More, and the button says what comes first.
    if (items.length) folds = []
    top.append(startRow(items.length && day ? startButton(day, items) : doneCard()))
    if (coming) top.append(head)
    if (day) top.append(blocksList(day.blocks, items))
    if (!d.tour.seen && day) below.append(tourCard())
    // The day before the show (version 1.5): what the day is for, in place of the light-day line and the phase.
    if (day && coming && day.daysToShow === 1) below.append(h('p', { class: 'day-before' }, T.dayBefore))
    else {
      if (day?.light && day.phase !== 'showDay') below.append(h('p', { class: 'light-day' }, T.lightDay))
      if (day && coming) about = d.routine === 'dance' ? DANCE_PHASE_ABOUT[day.phase] : PHASE_COPY[day.phase].about
    }
    const checks = checksList(items)
    if (checks) below.append(checks)
  }
  const pages = h(
    'nav',
    { class: 'home-nav' },
    place('mic', KID_COPY.nav.showtime, '/showtime'),
    place('list', KID_COPY.nav.sections, '/sections'),
    place('book', KID_COPY.nav.lessons, '/lessons'),
    place('dancer', KID_COPY.nav.moves, '/moves'),
    // Version 1.16: only when the routine uses her voice.
    usesVoice(routineIn(d)) ? place('sing', KID_COPY.sing.learnTune, '/sing') : null,
    place('film', KID_COPY.nav.clips, '/clips'),
    place('sound', KID_COPY.nav.sounds, '/sounds'),
  )
  const path = lessonPathView(save(), about)
  if (mode === 'afterShow') {
    below.append(path, pages, h('div', { class: 'row' }, gateButton()))
    return () => stopUpdates()
  }
  const rest = h('section', { class: 'home-more', id: 'home-more' }, folds ? null : h('h2', null, T.moreAfter), button(KID_COPY.room.open, () => go('/room'), { class: 'btn--huge room-go' }), path, pages)
  if (folds) {
    const more = button('', () => {
      moreOpen = !moreOpen
      draw()
      if (moreOpen) rest.scrollIntoView({ block: 'nearest' })
    }, { class: 'more-btn' })
    more.setAttribute('aria-controls', 'home-more')
    const draw = () => {
      more.textContent = moreOpen ? T.less : T.more
      more.setAttribute('aria-expanded', moreOpen ? 'true' : 'false')
      rest.hidden = !moreOpen
      for (const f of folds!) f(moreOpen)
    }
    draw()
    below.append(h('div', { class: 'row' }, more, gateButton()), rest)
  } else below.append(rest, h('div', { class: 'row' }, gateButton()))
  return () => stopUpdates()

  function place(pic: IconName, name: string, path: string): HTMLButtonElement {
    return button([icon(pic), h('span', null, name)], () => go(path), { variant: 'quiet', class: 'home-nav__btn' })
  }

  /** The one button (1.13): what comes first, or next, and about how long. */
  function startButton(day: PlanDay, items: SessionItem[]): HTMLButtonElement {
    const begun = begunToday()
    const name = begun ? T.carryOn : T.startPractice
    const ahead = aheadToday(save(), day, items)
    const line = ahead ? h('span', { class: 'start-line', id: 'start-line' }, fill(begun ? T.aheadLeft : T.ahead, ahead)) : null
    const b = button([h('span', null, name), line], () => {
      moreOpen = false
      startSession()
    }, { variant: 'primary', class: 'btn--huge', label: name })
    if (line) b.setAttribute('aria-describedby', 'start-line')
    return b
  }

  /** The top of home: what comes first today, and singing beside it. */
  function startRow(first: HTMLElement): HTMLElement {
    return h('div', { class: 'today__go' }, h('div', { class: 'today__start' }, first), singButton())
  }

  /** Singing whenever she likes (1.20), beside her practice: one red button. */
  function singButton(): HTMLButtonElement | null {
    if (!usesVoice(routineIn(d))) return null
    const { singAndRecord, stopWhen } = KID_COPY.sing
    const b = button([h('span', { class: 'sing-go__name' }, h('span', { class: 'sing-go__dot', 'aria-hidden': 'true' }), singAndRecord), h('span', { class: 'sing-go__line', id: 'sing-line' }, stopWhen)], () => go('/sing/song'), { class: 'btn--huge sing-go', label: singAndRecord })
    b.setAttribute('aria-describedby', 'sing-line')
    return b
  }

  function doneCard(): HTMLElement {
    return h('div', { class: 'today-done', role: 'status' }, h('h2', null, T.allDone), h('p', null, T.allDoneRest))
  }

  function tourCard(): HTMLElement {
    const seen = () =>
      update((s) => {
        s.tour.seen = true
      })
    const card = h(
      'section',
      { class: 'tour-card card' },
      h('h2', null, T.tourTitle),
      h('p', null, T.tourHow),
      h(
        'div',
        { class: 'row' },
        button(T.tourGo, () => go('/tour')),
        button(T.tourLater, () => {
          seen()
          card.remove()
        }, { variant: 'quiet' }),
      ),
    )
    return card
  }

  /** Checks that are due and that today's practice doesn't already cover (1.13). */
  function checksList(session: SessionItem[]): HTMLElement | null {
    const names = new Map(sectionsInOrder().map((s) => [s.id, s.name]))
    const items = dueItems(save().progress, sectionsInOrder().map((s) => s.id), t, laddersFor(routineIn(save()))).filter((i) => names.has(i.sectionId) && !session.some((x) => x.kind === 'practice' && x.sectionId === i.sectionId && stepById(x.stepId)?.ladder === i.ladder))
    if (!items.length) return null
    return h(
      'section',
      { class: 'checks card' },
      h('h2', null, T.checksTitle),
      h(
        'div',
        { class: 'row' },
        ...items.map((i) => {
          const label = fill(T.checkLine, { section: names.get(i.sectionId) ?? '', ladder: LADDER_COPY[i.ladder].name }) + (i.shaky ? ` (${T.shakyTag})` : '')
          return button(label, () => go(`/section/${i.sectionId}`))
        }),
      ),
    )
  }

  function blocksList(planned: Block[], items: SessionItem[]): HTMLElement {
    let moving = false
    const movable = planned.filter((b) => !PINNED_TYPES.includes(b.type)).length > 1
    const order = button(T.changeOrder, () => {
      moving = !moving
      note.hidden = true
      draw()
    }, { variant: 'quiet', class: 'order-btn' })
    const wrap = h('section', { class: 'today__blocks today-lessons' }, h('div', { class: 'home-head' }, h('h2', null, H.todayTitle), movable && items.length ? order : null))
    // Skill lessons due today, by the block they come just before.
    const skillsBefore = new Map<string, string[]>()
    for (const i of items) if (i.kind === 'lesson') skillsBefore.set(i.before, [...(skillsBefore.get(i.before) ?? []), i.lessonId])
    const note = h('p', { class: 'move-note', role: 'status', hidden: true })
    const list = h('ol', { class: 'blocks' })
    wrap.append(note, list)
    // Moving steps comes with More (1.13), and stops when it is folded.
    folds?.push((open) => {
      order.hidden = !open
      if (open || !moving) return
      moving = false
      note.hidden = true
      draw()
    })
    const names = new Map([...save().sections.map((s) => [s.id, s.name] as const), ...save().parts.map((p) => [p.id, p.name] as const)])
    const draw = () => {
      const state = save().days[t] ?? { order: [], done: [] }
      const blocks = applyOrder(planned, state.order)
      let n = 0
      /** The step the big button opens. */
      const nextId = blocks.find((b) => !state.done.includes(b.id))?.id
      order.textContent = moving ? T.orderDone : T.changeOrder
      wrap.classList.toggle('is-moving', moving)
      list.replaceChildren(...blocks.flatMap((b) => [...(skillsBefore.get(b.id) ?? []).map(skillRow), blockRow(b)]))

      /** One step of today: the whole row is its button. */
      function rowButton(label: string, path: string, info: Child[], side: Child): HTMLButtonElement {
        n += 1
        return button([h('span', { class: 'block__n', 'aria-hidden': 'true' }, String(n)), h('span', { class: 'block__info' }, ...info), side], () => go(path), { class: 'block__go', label })
      }
      function skillRow(id: string): HTMLElement {
        const lesson = LESSONS.find((l) => l.id === id)!
        return h(
          'li',
          { class: 'today-skill', 'data-lesson': id },
          rowButton(
            fill(H.openLesson, { title: lesson.title }),
            `/lesson/${id}`,
            [h('span', { class: 'block__title' }, lesson.title), h('span', { class: 'today-skill__tag' }, H.lessonTag)],
            h('span', { class: 'block__meta block__side' }, fill(KID_COPY.lessons.minutes, { n: lesson.minutes })),
          ),
        )
      }
      function blockRow(b: Block): HTMLElement {
        const done = state.done.includes(b.id)
        const title = blockCopy(b).title
        const focus = [...b.sectionIds, ...(b.partIds ?? [])].map((id) => names.get(id)).filter(Boolean).join(', ')
        const arrows =
          moving && !PINNED_TYPES.includes(b.type)
            ? h('div', { class: 'block__actions' }, button('▲', () => move(blocks, b.id, -1), { label: T.moveUp, class: 'move' }), button('▼', () => move(blocks, b.id, 1), { label: T.moveDown, class: 'move' }))
            : null
        return h(
          'li',
          { class: `block${done ? ' is-done' : ''}${b.id === nextId && begunToday() ? ' is-next' : ''}`, 'data-block-id': b.id, 'data-type': b.type, 'data-drill': b.drill },
          rowButton(
            fill(T.startLabel, { title }),
            `/block/${b.id}`,
            [h('span', { class: 'block__title' }, title), focus ? h('span', { class: 'block__meta' }, focus) : null, b.headset ? h('span', { class: 'headset-note' }, T.headset) : null],
            done ? h('span', { class: 'block__done block__side' }, T.doneMark) : h('span', { class: 'block__meta block__side' }, fill(T.about, { minutes: b.minutes })),
          ),
          arrows,
        )
      }
    }
    const move = (blocks: Block[], id: string, dir: -1 | 1) => {
      const r = moveBlock(blocks, id, dir, save().routine)
      if (!r.ok) {
        if (r.reason === 'voice' || r.reason === 'water') {
          note.textContent = r.reason === 'voice' ? T.moveVoice : T.moveWater
          note.hidden = false
        }
        return
      }
      note.hidden = true
      update((s) => {
        const day = (s.days[t] ??= { order: [], done: [] })
        day.order = r.blocks.map((b) => b.id)
      })
      draw()
      // The big button says what is next now (1.13).
      top.querySelector('.today__start')?.replaceChildren(startButton(day!, todaysItems()))
    }
    draw()
    return wrap
  }
}
