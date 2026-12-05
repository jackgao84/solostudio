/**
 * A new show: the next show's name and date. Resetting starts the plan again from today, counting
 * back from the new date; her sections, lines, marks, parts and everything she has ticked (her stage
 * lights) stay. The save is backed up first. On Show and plan, and (version 1.5) on its own screen,
 * which home offers a grown-up from the day after the show.
 */
import { go, save, today } from '../../app/ctx'
import type { Screen } from '../../app/router'
import { isDayKey } from '../../model/dates'
import { resetForNewShow } from '../../model/shows'
import { store } from '../../storage/store'
import { button, confirmButton } from '../../ui/components'
import { h } from '../../ui/dom'
import { field, grownScreen, savedNote } from './common'

/** The form; `onReset` runs once the plan counts back from the new show. */
export function newShowForm(onReset: () => void = () => undefined): HTMLFormElement {
  const input = (name: string, type = 'text') => h('input', { name, type, value: '', autocomplete: 'off' })
  const newName = input('newShowName')
  const newDate = input('newShowDate', 'date')
  const resetStatus = h('div', { class: 'form-status' })
  const reset = h(
    'form',
    { class: 'reset-form card stack' },
    h('h2', null, 'A new show'),
    h('p', { class: 'note' }, 'For the next show (the talent show after the showcase): the plan starts again from today and counts back from the new date. Sections, lines, marks and everything she has ticked stay as they are.'),
    h('div', { class: 'form-grid' }, field('New show name', newName), field('New show date', newDate)),
    resetStatus,
    h(
      'div',
      { class: 'row' },
      confirmButton('Reset the plan for this show', 'Yes, reset it', () => {
        if (!isDayKey(newDate.value) || newDate.value < today()) {
          resetStatus.replaceChildren(h('p', { class: 'import-error' }, 'Pick a new show date from today on.'))
          return
        }
        store().writeBackup()
        store().replace(resetForNewShow(save(), { name: newName.value.trim() || 'the show', date: newDate.value }, today()))
        resetStatus.replaceChildren(savedNote('Done. The plan now counts back from the new show.'))
        onReset()
      }),
    ),
  )
  reset.addEventListener('submit', (e) => e.preventDefault())
  return reset
}

/** The next show (version 1.5), from home after the show: the form, then back to her plan. */
export const nextShowScreen: Screen = (root) => {
  const back = h('div', { class: 'row' }, button('Back to practice', () => go('/today'), { variant: 'primary' }))
  const last = save().show
  grownScreen(
    root,
    'grownups-next-show',
    'The next show',
    '/grownups',
    h('p', null, last ? `${last.name} was on ${last.date}. Set the next show and her plan starts again from today. Her parts and her stage lights stay.` : 'Set the next show and her plan starts again from today. Her parts and her stage lights stay.'),
    newShowForm(),
    back,
  )
}
