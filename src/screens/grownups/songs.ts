/**
 * Songs (version 1.6): this child's song library. Each song keeps its own track, lines, sections,
 * tempo, guide and videos (her progress and parts on it too). Pick which one she is working on, rename
 * it, or take one out of her library. Media stays on the iPad either way.
 *
 * Version 1.7: import a song pack (a song's name and its YouTube videos, as text) to start a new song
 * with its videos already in place.
 *
 * Version 1.9: every song is a project that says how far it has got and what comes next. New song is
 * the way to add one (new-song.ts: type it, and its videos fill in); an empty song and a song pack
 * are under "Other ways to add a song".
 */
import { go, save, today, update } from '../../app/ctx'
import { me } from '../../app/profiles'
import type { Screen } from '../../app/router'
import { importPack, missingRoles, parsePack, roleName, type PackProblem } from '../../model/song-pack'
import { projects } from '../../model/song-setup'
import { addSong, pickSong, removeSong, renameSong } from '../../model/songs'
import { SONG_NAME_MAX } from '../../storage/schema'
import { button, confirmButton } from '../../ui/components'
import { h } from '../../ui/dom'
import { field, grownScreen, savedNote } from './common'
import { projectWords, setupDots } from './project'
import { songTitle } from '../kid/songs'

export const songsAdmin: Screen = (root) => {
  const who = me().name
  const el = grownScreen(
    root,
    'grownups-songs',
    who ? `${who}’s songs` : 'Songs',
    '/grownups',
    h('div', { class: 'row' }, button([h('span', { 'aria-hidden': 'true' }, '+'), 'New song'], () => go('/grownups/new-song'), { variant: 'primary', class: 'btn--big', label: 'New song' })),
  )
  const list = h('div', { class: 'stack song-list' })
  const status = h('div', { class: 'form-status', role: 'status' })
  el.append(status, list)

  const draw = () => {
    list.replaceChildren(
      ...projects(save(), today()).map((s, i) => {
        const title = songTitle(s.name, i + 1)
        const name = h('input', { name: `song-name-${s.id}`, type: 'text', value: s.name, maxlength: String(SONG_NAME_MAX), autocomplete: 'off' })
        const work = () => {
          update((d) => pickSong(d, s.id))
          status.replaceChildren(savedNote(`Now working on ${title}.`))
          draw()
        }
        const carryOn = () => {
          update((d) => pickSong(d, s.id))
          go('/grownups/setup')
        }
        return h(
          'section',
          { class: `card stack song-row${s.current ? ' is-current' : ''}`, 'data-song': s.id },
          h('div', { class: 'song-row__head' }, h('h2', null, title), s.current ? h('span', { class: 'song-row__now' }, 'Working on it now') : null),
          setupDots(s),
          h('p', null, projectWords(s)),
          h(
            'div',
            { class: 'row' },
            s.ready ? null : button('Carry on', carryOn, { variant: 'primary' }),
            s.current ? null : button('Work on this song', work, { variant: s.ready ? 'primary' : undefined }),
            s.current && s.ready ? button('Check or change', carryOn) : null,
          ),
          h(
            'details',
            { class: 'more' },
            h('summary', null, s.current ? 'Rename' : 'Rename or take out'),
            field('Name', name),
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
                : confirmButton('Take out of the library', 'Tap again to take it out (its files stay on the iPad)', () => {
                    update((d) => removeSong(d, s.id))
                    status.replaceChildren(savedNote('Taken out of the library.'))
                    draw()
                  }),
            ),
          ),
        )
      }),
    )
  }
  draw()

  const newName = h('input', { name: 'new-song-name', type: 'text', maxlength: String(SONG_NAME_MAX), autocomplete: 'off' })
  const addStatus = h('div', { class: 'form-status', role: 'status' })
  const others = h('details', { class: 'more other-ways' }, h('summary', null, 'Other ways to add a song'))
  el.append(others)
  others.append(
    h(
      'section',
      { class: 'card stack add-song' },
      h('h2', null, 'Start with an empty song'),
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
    importCard(draw),
  )
}

const WHY: Record<PackProblem['why'], string> = {
  'no-link': 'needs a YouTube link after the video’s name',
  'not-youtube': 'has a link that isn’t YouTube',
  twice: 'names a video that is already in the pack',
}

/** Import a song pack (1.7): paste it, check what it holds, then add it as a new song. */
function importCard(redraw: () => void): HTMLElement {
  const box = h('textarea', { name: 'song-pack', rows: 8, autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Song pack', placeholder: 'Solo Studio song pack\nSong: The song’s name\nMirrored follow-along: https://www.youtube.com/watch?v=…' })
  const name = h('input', { name: 'pack-song-name', type: 'text', maxlength: String(SONG_NAME_MAX), autocomplete: 'off' })
  const status = h('div', { class: 'form-status', role: 'status' })

  const read = () => {
    const { pack, problems } = parsePack(box.value)
    if (problems.length) {
      status.replaceChildren(h('div', { class: 'import-error' }, h('p', null, 'Nothing was added. Fix these lines and try again:'), h('ul', null, ...problems.map((p) => h('li', null, `Line ${p.line} ${WHY[p.why]}: ${p.text}`)))))
      return null
    }
    if (!pack || !pack.videos.length) {
      status.replaceChildren(h('p', { class: 'import-error' }, 'Paste a song pack first: the song’s name, then one video per line.'))
      return null
    }
    const songName = name.value.trim() || pack.name
    if (!songName) {
      status.replaceChildren(h('p', { class: 'import-error' }, 'The pack has no Song: line. Type the song’s name above it.'))
      return null
    }
    return { pack, songName }
  }

  const done = (songName: string, videos: number, missing: string[]) => {
    box.value = ''
    name.value = ''
    redraw()
    const added = savedNote(`Added ${songName} with ${videos} ${videos === 1 ? 'video' : 'videos'}. Load its track and type its lines in Set up.`)
    if (missing.length) status.replaceChildren(added, h('p', { class: 'note' }, `Not in the pack, so not added: ${missing.join(', ')}. Add any of them in Videos later.`))
    else status.replaceChildren(added)
  }

  return h(
    'section',
    { class: 'card stack import-pack' },
    h('h2', null, 'Import a song pack'),
    h('p', { class: 'note' }, 'A song pack is a song’s name and its YouTube videos, one per line. Paste one to start a new song with its videos in place. Check each link before you import.'),
    field('Song pack', box),
    field('Song name (optional)', name, 'Leave it empty to use the name in the pack.'),
    h(
      'div',
      { class: 'row' },
      button('Import song', () => {
        const got = read()
        if (!got) return
        update((d) => {
          importPack(d, got.pack, got.songName)
        })
        done(got.songName, got.pack.videos.length, missingRoles(got.pack).map(roleName))
      }),
      button(
        'Import and set it up now',
        () => {
          const got = read()
          if (!got) return
          update((d) => {
            const song = importPack(d, got.pack, got.songName)
            pickSong(d, song.id)
          })
          go('/grownups/setup')
        },
        { variant: 'primary' },
      ),
    ),
    status,
  )
}
