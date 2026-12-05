/**
 * Home from the day after the show (version 1.5): a short celebration of what she did to get there
 * (days practised, parts learned, stage lights: counts above zero, nothing scored), then her one thing
 * that went well and one to work on, asked once per show and kept as the show's note. Below it, a
 * grown-up's press and hold opens the next show, which restarts the plan and keeps her parts and lights.
 */
import { go, save, unlockGrownups, update } from '../../app/ctx'
import { GATE_HOLD_MS } from '../../app/gate'
import { KID_COPY } from '../../content/kid'
import { celebrationLines, showCelebration, showReflection } from '../../model/aftershow'
import { holdButton } from '../../ui/components'
import { h } from '../../ui/dom'
import { reflectView } from '../../ui/reflect'

const A = KID_COPY.afterShow
const R = KID_COPY.reflect

/** The celebration, and her thoughts on the show while they are still to come. */
export function afterShowView(): HTMLElement[] {
  const d = save()
  const lines = celebrationLines(showCelebration(d))
  const card = h(
    'section',
    { class: 'after-show card' },
    h('h2', null, A.title),
    ...(lines.length ? [h('p', { class: 'after-show__intro' }, A.intro), h('ul', { class: 'after-show__lines' }, ...lines.map((l) => h('li', null, l)))] : []),
  )
  const show = d.show
  if (!show || showReflection(d)) return [card]
  const brave = [h('p', null, R.braveNote), h('a', { class: 'btn upanyway-link', href: d.settings.upAnywayUrl, target: '_blank', rel: 'noopener noreferrer' }, R.upAnyway)]
  const think = h(
    'div',
    { class: 'after-show__think stack' },
    h('p', { class: 'after-show__think-intro' }, A.thinkBack),
    reflectView(
      (r) =>
        update((s) => {
          s.reflections.push({ id: `refl-${Date.now()}`, at: new Date().toISOString(), kind: 'show', target: show.date, wentWell: r.wentWell, workOn: r.workOn })
        }),
      brave,
    ),
  )
  return [card, think]
}

/** "The show has happened", and the grown-ups' way to the next one. */
export function nextShowView(): HTMLElement {
  return h(
    'section',
    { class: 'next-show stack' },
    h('p', { class: 'show-over' }, KID_COPY.today.showOver),
    h(
      'div',
      { class: 'row' },
      holdButton(A.nextShowHold, GATE_HOLD_MS, () => {
        unlockGrownups()
        go('/grownups/next-show')
      }, 'next-show-hold'),
    ),
  )
}
