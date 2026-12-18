/**
 * Songs (version 1.6): this child's song library. Each song keeps its own track, lines, sections,
 * tempo, guide and videos (her progress and parts on it too). Add a song, rename it, pick which one
 * she is working on, or take one out of her library. Media stays on the iPad either way.
 */
import { go, save, update } from '../../app/ctx'
import { me } from '../../app/profiles'
import type { Screen } from '../../app/router'
import { addSong, pickSong, removeSong, renameSong, songList } from '../../model/songs'
import { SONG_NAME_MAX } from '../../storage/schema'
import { button, confirmButton } from '../../ui/components'
import { h } from '../../ui/dom'
import { field, grownScreen, savedNote } from './common'
import { songTitle } from '../kid/songs'

export const songsAdmin: Screen = (root) => {
  const who = me().name
  const el = grownScreen(
    root,
    'grownups-songs',
    'Songs',
    '/grownups',
    h('p', null, `${who ? `${who}’s` : 'This child’s'} songs. Each song has its own track, lines, sections, tempo, guide and videos, and keeps the lessons and parts done on it. Only the song being worked on shows in the lessons, the plan and the practice room. Music still comes from Files or from YouTube by name, and stays on this iPad.`),
  )
  const list = h('div', { class: 'stack song-list' })
  const status = h('div', { class: 'form-status', role: 'status' })
  el.append(status, list)

  const draw = () => {
    const songs = songList(save())
    list.replaceChildren(
      ...songs.map((s, i) => {
        const name = h('input', { name: `song-name-${s.id}`, type: 'text', value: s.name, maxlength: String(SONG_NAME_MAX), autocomplete: 'off' })
        const card = h(
          'section',
          { class: `card stack song-row${s.current ? ' is-current' : ''}`, 'data-song': s.id },
          h('h2', null, songTitle(s.name, i + 1), s.current ? ' (working on it now)' : ''),
          h('p', { class: 'note' }, `${s.sections} sections. ${s.hasTrack ? 'Track loaded.' : 'No track loaded yet.'}`),
          field('Song name', name),
          h(
            'div',
            { class: 'row' },
            button('Save name', () => {
              update((d) => renameSong(d, s.id, name.value))
              status.replaceChildren(savedNote('Saved.'))
              draw()
            }),
            s.current
              ? null
              : button(
                  'Work on this song',
                  () => {
                    update((d) => pickSong(d, s.id))
                    status.replaceChildren(savedNote(`Now working on ${songTitle(s.name, i + 1)}.`))
                    draw()
                  },
                  { variant: 'primary' },
                ),
            s.current ? button('Set up this song', () => go('/grownups/setup'), { variant: 'primary' }) : null,
            s.current
              ? null
              : confirmButton('Take out of the library', 'Tap again to take it out (its files stay on the iPad)', () => {
                  update((d) => removeSong(d, s.id))
                  status.replaceChildren(savedNote('Taken out of the library.'))
                  draw()
                }),
          ),
        )
        return card
      }),
    )
  }
  draw()

  const newName = h('input', { name: 'new-song-name', type: 'text', maxlength: String(SONG_NAME_MAX), autocomplete: 'off' })
  const addStatus = h('div', { class: 'form-status', role: 'status' })
  el.append(
    h(
      'section',
      { class: 'card stack add-song' },
      h('h2', null, 'Add a song'),
      field('Song name', newName, 'The new song starts empty: load its track and type its lines in Set up.'),
      addStatus,
      h(
        'div',
        { class: 'row' },
        button('Add song', () => {
          if (!newName.value.trim()) return addStatus.replaceChildren(h('p', { class: 'import-error' }, 'Type the song’s name first.'))
          update((d) => addSong(d, newName.value))
          newName.value = ''
          addStatus.replaceChildren(savedNote('Added. Tap Work on this song when it’s time to switch.'))
          draw()
        }),
        button(
          'Add and set it up now',
          () => {
            if (!newName.value.trim()) return addStatus.replaceChildren(h('p', { class: 'import-error' }, 'Type the song’s name first.'))
            update((d) => {
              const song = addSong(d, newName.value)
              pickSong(d, song.id)
            })
            go('/grownups/setup')
          },
          { variant: 'primary' },
        ),
      ),
    ),
    h('div', { class: 'row' }, button('Back to Grown-ups', () => go('/grownups'))),
  )
}
