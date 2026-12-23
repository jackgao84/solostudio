/** What every grown-ups' screen says about a song's setup (version 1.9): six dots and the next step. */
import { today, save } from '../../app/ctx'
import { currentProject, PROJECT_STEPS, type Project } from '../../model/song-setup'
import { h } from '../../ui/dom'

const NEXT_WORDS: Record<NonNullable<Project['next']>, string> = {
  track: 'Next: add the music.',
  lines: 'Next: add her words.',
  starts: 'Next: tap where each section starts.',
  lineUp: 'Ready to practise. One tap still lines the words up with the music.',
  date: 'Ready to practise. A show date is still to add.',
}

export function projectWords(p: Project): string {
  return p.next ? NEXT_WORDS[p.next] : 'Ready to practise.'
}

/** One dot per step, filled as each is done. */
export function setupDots(p: Pick<Project, 'done'> = currentProject(save(), today())): HTMLElement {
  return h('div', { class: 'setup-dots', role: 'img', 'aria-label': `${p.done.length} of ${PROJECT_STEPS.length} done` }, ...PROJECT_STEPS.map((_, i) => h('span', { class: i < p.done.length ? 'is-on' : '' })))
}
