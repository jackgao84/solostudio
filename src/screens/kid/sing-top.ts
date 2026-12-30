/**
 * The top of the singing pages, and the way back to the practice step she came from, if she came from one
 * (version 1.18; the steps that were here went in 1.20).
 */
import { go } from '../../app/ctx'
import { KID_COPY } from '../../content/kid'
import { button } from '../../ui/components'
import type { Child } from '../../ui/dom'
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

/** The top of each singing page: Today, back to her practice if that is where she was, and the page's own. */
export function singTop(...extra: Child[]): HTMLElement {
  const back = practice
  return topbar(back ? button(S.backToPractice, () => go(back)) : null, ...extra)
}
