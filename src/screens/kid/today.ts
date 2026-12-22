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
 */
import { go, save, sectionsInOrder, today, update } from '../../app/ctx'
import { startSession, todaysItems } from '../../app/session'
import { LESSONS } from '../../content/lessons'
import { todayPlan } from '../../model/today'
import { lessonPathView } from '../../ui/path'
import type { SessionItem } from '../../model/session'
import { gateButton } from '../../app/gate'
import { askAgain, hasPicker, me } from '../../app/profiles'
import type { Screen } from '../../app/router'
import { applyUpdateIfSafe, onUpdateReady } from '../../app/sw-register'
import { DANCE_PHASE_ABOUT, PHASE_COPY, blockCopy } from '../../content/blocks'
import { KID_COPY } from '../../content/kid'
import { LADDER_COPY } from '../../content/ladders'
import { daysBetween } from '../../model/dates'
import { ddayLabel } from '../../model/stage'
import { PINNED_TYPES, applyOrder, moveBlock, type Block } from '../../model/plan'
import { dueItems } from '../../model/progress'
import { laddersFor, routineIn } from '../../model/routine-type'
import { button } from '../../ui/components'
import { fill, h, type Child } from '../../ui/dom'
import { icon, type IconName } from '../../ui/icons'
import { homeMode } from '../../model/showday'
import { kidScreen } from './common'
import { showDayView } from './showday'
import { afterShowView, nextShowView } from './aftershow'

const T = KID_COPY.today
const H = KID_COPY.home

function countdownText(days: number, show: string): string {
  if (days <= 0) return fill(T.countdownToday, { show })
  if (days === 1) return fill(T.countdownOne, { show })
  return fill(T.countdown, { days, show })
}

export const todayScreen: Screen = (root) => {
  const d = save()
  const t = today()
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
  // The greeting: above everything on a practice day, beside the D-day on the show day and after it.
  const practising = homeMode(d, t) !== 'showDay' && homeMode(d, t) !== 'afterShow'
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
  if (homeMode(d, t) === 'showDay') {
    head.prepend(h('p', { class: 'dday' }, T.ddayToday))
    headText.append(h('p', { class: 'countdown' }, countdownText(0, showName)))
    top.append(head, showDayView({ tryEarly: false }))
    below.append(h('div', { class: 'nav-row' }, button(KID_COPY.nav.sounds, () => go('/sounds'), { variant: 'quiet' })), h('div', { class: 'row' }, gateButton()))
    return () => stopUpdates()
  }
  const day = todayPlan(d, t)
  /** What this part of her plan is for: shown with the whole path. */
  let about: string | null = null
  // From the day after the show (version 1.5): what she did to get there, her thoughts, the next show.
  if (homeMode(d, t) === 'afterShow') {
    top.append(h('div', { class: 'today__start' }, button(KID_COPY.room.open, () => go('/room'), { class: 'btn--huge room-go' })), head, ...afterShowView())
    below.append(nextShowView())
  } else {
    if (d.show) {
      const dday = ddayLabel(daysBetween(t, d.show.date))
      if (dday) head.prepend(h('p', { class: 'dday' }, dday))
      headText.append(h('p', { class: 'countdown' }, countdownText(daysBetween(t, d.show.date), showName)))
    } else if (day) headText.append(h('p', { class: 'note' }, H.noDates))
    if (day && d.show) headText.append(h('p', { class: 'phase' }, PHASE_COPY[day.phase].name))
    // One main action: the guided session through today's lessons.
    // Beside it (version 1.3), the practice room: any video or her track, her own loops and parts.
    const items = todaysItems()
    top.append(
      h(
        'div',
        { class: 'today__start' },
        items.length ? button(T.startPractice, () => startSession(), { variant: 'primary', class: 'btn--huge' }) : null,
        button(KID_COPY.room.open, () => go('/room'), { class: 'btn--huge room-go' }),
      ),
    )
    top.append(head)
    if (day) top.append(blocksList(day.blocks, items))
    if (!d.tour.seen && day) below.append(tourCard())
    // The day before the show (version 1.5): what the day is for, in place of the light-day line and the phase.
    if (day && d.show && day.daysToShow === 1) below.append(h('p', { class: 'day-before' }, T.dayBefore))
    else {
      if (day?.light && day.phase !== 'showDay') below.append(h('p', { class: 'light-day' }, T.lightDay))
      if (day && d.show) about = d.routine === 'dance' ? DANCE_PHASE_ABOUT[day.phase] : PHASE_COPY[day.phase].about
    }
    const checks = checksList()
    if (checks) below.append(checks)
  }
  below.append(lessonPathView(save(), about))

  below.append(
    h(
      'nav',
      { class: 'home-nav' },
      place('mic', KID_COPY.nav.showtime, '/showtime'),
      place('list', KID_COPY.nav.sections, '/sections'),
      place('book', KID_COPY.nav.lessons, '/lessons'),
      place('dancer', KID_COPY.nav.moves, '/moves'),
      place('film', KID_COPY.nav.clips, '/clips'),
      // Version 1.6: her song library, once a grown-up has added a second song.
      d.songs.length ? place('notes', KID_COPY.songs.nav, '/songs') : null,
      place('sound', KID_COPY.nav.sounds, '/sounds'),
    ),
    h('div', { class: 'row' }, gateButton()),
  )
  return () => stopUpdates()

  function place(pic: IconName, name: string, path: string): HTMLButtonElement {
    return button([icon(pic), h('span', null, name)], () => go(path), { variant: 'quiet', class: 'home-nav__btn' })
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

  function checksList(): HTMLElement | null {
    const names = new Map(sectionsInOrder().map((s) => [s.id, s.name]))
    const items = dueItems(save().progress, sectionsInOrder().map((s) => s.id), t, laddersFor(routineIn(save()))).filter((i) => names.has(i.sectionId))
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
    const wrap = h('section', { class: 'today__blocks today-lessons' }, h('div', { class: 'home-head' }, h('h2', null, H.todayTitle), movable ? order : null))
    // Skill lessons due today, by the block they come just before.
    const skillsBefore = new Map<string, string[]>()
    for (const i of items) if (i.kind === 'lesson') skillsBefore.set(i.before, [...(skillsBefore.get(i.before) ?? []), i.lessonId])
    const note = h('p', { class: 'move-note', role: 'status', hidden: true })
    const list = h('ol', { class: 'blocks' })
    const allDone = h('p', { class: 'note', hidden: true }, T.allDone)
    wrap.append(note, list, allDone)
    const names = new Map([...save().sections.map((s) => [s.id, s.name] as const), ...save().parts.map((p) => [p.id, p.name] as const)])
    const draw = () => {
      const state = save().days[t] ?? { order: [], done: [] }
      const blocks = applyOrder(planned, state.order)
      let n = 0
      order.textContent = moving ? T.orderDone : T.changeOrder
      wrap.classList.toggle('is-moving', moving)
      list.replaceChildren(...blocks.flatMap((b) => [...(skillsBefore.get(b.id) ?? []).map(skillRow), blockRow(b)]))
      allDone.hidden = !blocks.every((b) => state.done.includes(b.id))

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
          { class: `block${done ? ' is-done' : ''}`, 'data-block-id': b.id, 'data-type': b.type, 'data-drill': b.drill },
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
    }
    draw()
    return wrap
  }
}
