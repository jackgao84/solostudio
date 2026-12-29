/**
 * The steps of singing a part (version 1.18), across the top of each of its pages: numbered, always all there,
 * the one she is on lit. And the way back to the practice step she came from, if she came from one.
 */
import { go } from '../../app/ctx'
import { KID_COPY } from '../../content/kid'
import { singSteps, type SingStep } from '../../model/sing-loops'
import type { Section } from '../../storage/schema'
import { button } from '../../ui/components'
import { fill, h, type Child } from '../../ui/dom'
import { icon } from '../../ui/icons'
import { topbar } from './common'

const S = KID_COPY.sing

/** The practice step she left to record, for this visit to the app only. */
let practice: string | null = null

/** On a practice step: straight to recording this part, and she can come back to exactly here. */
export function recordFromPractice(sectionId: string): HTMLButtonElement {
  return button([icon('mic'), S.record], () => {
    practice = window.location.hash.replace(/^#/, '')
    go(`/sing/${sectionId}/record`)
  }, { class: 'record-voice' })
}
/** Only while she goes from one singing page to the next: from anywhere else, that step is not where she came from. */
window.addEventListener('hashchange', () => {
  if (!window.location.hash.startsWith('#/sing/')) practice = null
})

/** The top of each singing page: back to her practice, or to the list of parts. */
export function singTop(...extra: Child[]): HTMLElement {
  const back = practice
  return topbar(
    ...extra,
    back
      ? button(S.backToPractice, () => go(back))
      : button(S.title, () => go('/sing')),
  )
}

export function stepBar(section: Section, on: SingStep): HTMLElement {
  return h(
    'nav',
    { class: 'sing-steps', 'aria-label': fill(S.steps, { section: section.name }) },
    ...singSteps(section).map((s, i) => {
      const b = button([h('span', { class: 'sing-steps__n', 'aria-hidden': 'true' }, i + 1), s.name], () => go(s.to), { class: 'sing-steps__step' })
      if (s.id === on) b.setAttribute('aria-current', 'step')
      return b
    }),
  )
}
