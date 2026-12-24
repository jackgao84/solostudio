/**
 * Children (version 1.6): who practises on this iPad. Each child has a name and a colour (typed here,
 * never in the app), their own save and their own routine type. With two or more children the app
 * opens on "Who's practising?". Taking a child off the list keeps their save in the iPad's storage.
 */
import { go } from '../../app/ctx'
import { addChild, editChild, me, profiles, profilesError, removeChild, routineOf, setRoutineOf } from '../../app/profiles'
import type { Screen } from '../../app/router'
import { ROUTINE_TYPE_NAMES } from '../../model/routine-type'
import { FIRST_PROFILE } from '../../storage/keys'
import { MAX_PROFILES, PROFILE_COLOURS, PROFILE_NAME_MAX, type ProfileColour } from '../../storage/profiles'
import { ROUTINE_TYPES, type RoutineType } from '../../storage/schema'
import { button, confirmButton } from '../../ui/components'
import { h } from '../../ui/dom'
import { field, grownScreen, savedNote } from './common'

const COLOUR_NAMES: Record<ProfileColour, string> = { pink: 'Pink', violet: 'Violet', cyan: 'Blue', lime: 'Green', gold: 'Gold' }

/** A radiogroup with one option picked. */
function pickOne<T extends string>(label: string, options: readonly T[], names: Record<T, string>, picked: T, onPick: (v: T) => void, cls = ''): HTMLDivElement {
  const group = h('div', { role: 'radiogroup', 'aria-label': label, class: `chips ${cls}`.trim() })
  for (const o of options) {
    const chip = h('button', { type: 'button', role: 'radio', class: 'chip', 'data-value': o, 'aria-checked': o === picked ? 'true' : 'false' }, names[o])
    chip.addEventListener('click', () => {
      for (const c of Array.from(group.querySelectorAll('[role="radio"]'))) c.setAttribute('aria-checked', c === chip ? 'true' : 'false')
      onPick(o)
    })
    group.append(chip)
  }
  return group
}

export const childrenScreen: Screen = (root) => {
  const el = grownScreen(
    root,
    'grownups-children',
    'Children',
    '/grownups',
    h('p', null, 'Each child has their own save on this iPad: their show date, plan, lessons, stage, parts, notes and songs. With two or more children, Solo Studio opens on “Who’s practising?” and each child taps their own tile. There are no passwords. To set up a child’s song or plan, tap their tile first: the grown-ups’ area works on whoever is practising.'),
  )
  const list = h('div', { class: 'stack' })
  const status = h('div', { class: 'form-status', role: 'status' })
  el.append(list, status)
  if (profilesError()) el.append(h('p', { class: 'import-error' }, 'The list of children could not be saved on this iPad (its storage may be full). It will be made again next time Solo Studio opens.'))

  const draw = () => {
    const current = me().id
    list.replaceChildren(
      ...profiles().map((p, i) => {
        const name = h('input', { name: `child-name-${p.id}`, type: 'text', value: p.name, maxlength: String(PROFILE_NAME_MAX), autocomplete: 'off', autocapitalize: 'words' })
        const isNow = p.id === current
        const card = h(
          'section',
          { class: 'card stack profile-row', 'data-colour': p.colour, 'data-profile': p.id },
          h('h2', null, p.name || `Child ${i + 1}`, isNow ? ' (practising now)' : ''),
          field('Name', name),
          h('div', { class: 'row' }, button('Save name', () => {
            editChild(p.id, { name: name.value })
            status.replaceChildren(savedNote('Saved.'))
            draw()
          })),
          h('p', { class: 'note' }, 'Colour of their tile'),
          pickOne('Colour', PROFILE_COLOURS, COLOUR_NAMES, p.colour, (c) => {
            editChild(p.id, { colour: c })
            draw()
          }),
        )
        card.append(
          h('p', { class: 'note' }, 'Routine'),
          pickOne('Routine', ROUTINE_TYPES, ROUTINE_TYPE_NAMES, routineOf(p.id), (r: RoutineType) => {
            try {
              if (setRoutineOf(p.id, r)) status.replaceChildren(savedNote('Saved. Their lessons and plan follow the new routine.'))
              else status.replaceChildren(h('p', { class: 'import-error' }, 'That didn’t save. Switch to them on Today and try again.'))
            } catch (err) {
              console.warn('[solostudio] routine change failed', err)
              status.replaceChildren(h('p', { class: 'import-error' }, 'That didn’t save: the iPad’s storage may be full.'))
            }
          }),
        )
        if (p.id !== FIRST_PROFILE && !isNow) {
          card.append(
            h(
              'div',
              { class: 'row' },
              confirmButton('Take off this iPad’s list', 'Tap again to take them off (their save, videos and recordings stay on the iPad)', () => {
                removeChild(p.id)
                status.replaceChildren(savedNote('Taken off the list. Their save, videos and recordings are still kept on this iPad.'))
                draw()
              }),
            ),
          )
        }
        return card
      }),
    )
  }
  draw()

  // Add a child.
  const newName = h('input', { name: 'new-child-name', type: 'text', maxlength: String(PROFILE_NAME_MAX), autocomplete: 'off', autocapitalize: 'words' })
  const taken = new Set(profiles().map((p) => p.colour))
  let colour: ProfileColour = PROFILE_COLOURS.find((c) => !taken.has(c)) ?? PROFILE_COLOURS[0]
  let routine: RoutineType = 'rapDance'
  const addStatus = h('div', { class: 'form-status', role: 'status' })
  el.append(
    h(
      'section',
      { class: 'card stack add-child' },
      h('h2', null, 'Add a child'),
      field('Name', newName, 'Typed here on the iPad. It shows on their tile.'),
      h('p', { class: 'note' }, 'Colour of their tile'),
      pickOne('New child’s colour', PROFILE_COLOURS, COLOUR_NAMES, colour, (c) => (colour = c)),
      h('p', { class: 'note' }, 'Routine'),
      pickOne('New child’s routine', ROUTINE_TYPES, ROUTINE_TYPE_NAMES, routine, (r) => (routine = r)),
      addStatus,
      h(
        'div',
        { class: 'row' },
        button(
          'Add child',
          () => {
            if (!newName.value.trim()) return addStatus.replaceChildren(h('p', { class: 'import-error' }, 'Type their name first.'))
            if (profiles().length >= MAX_PROFILES) return addStatus.replaceChildren(h('p', { class: 'import-error' }, `This iPad has room for ${MAX_PROFILES} children.`))
            try {
              const p = addChild(newName.value, colour, routine)
              if (!p) return addStatus.replaceChildren(h('p', { class: 'import-error' }, `This iPad has room for ${MAX_PROFILES} children.`))
              newName.value = ''
              addStatus.replaceChildren(savedNote(`Added ${p.name}. They can tap their tile on “Who’s practising?” and a grown-up can set up their song.`))
              draw()
            } catch (err) {
              console.warn('[solostudio] adding a child failed', err)
              addStatus.replaceChildren(h('p', { class: 'import-error' }, 'That didn’t save: the iPad’s storage may be full.'))
            }
          },
          { variant: 'primary' },
        ),
      ),
    ),
    h('div', { class: 'row' }, button('Back to Grown-ups', () => go('/grownups'))),
  )
}
