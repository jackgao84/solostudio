/**
 * The big round buttons for singing (version 1.20): red to record, a square to stop, and smaller ones to hear herself,
 * go again and save. The word is always under the picture. What it does is in the drawing and the word, never only the colour.
 */
import { h } from './dom'

export type RoundKind = 'record' | 'stop' | 'play' | 'pause' | 'save' | 'saved'

export interface RoundButton {
  el: HTMLButtonElement
  set(kind: RoundKind, words: string): void
}

/** `label`: its full name, when the word under it is short for it. */
export function roundButton(kind: RoundKind, words: string, onClick: () => void, opts: { small?: boolean; label?: string } = {}): RoundButton {
  const under = h('span', { class: 'round__words' }, words)
  const el = h('button', { type: 'button', class: `round${opts.small ? ' round--small' : ''}`, 'data-kind': kind, 'aria-label': opts.label, onclick: onClick }, h('span', { class: 'round__ring', 'aria-hidden': 'true' }, h('span', { class: 'round__sign' })), under)
  return {
    el,
    set: (k, w) => {
      el.setAttribute('data-kind', k)
      under.textContent = w
    },
  }
}
