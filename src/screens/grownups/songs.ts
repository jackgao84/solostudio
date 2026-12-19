/**
 * Songs (version 1.6): this child's song library. Each song keeps its own track, lines, sections,
 * tempo, guide and videos (her progress and parts on it too). Add a song, rename it, pick which one
 * she is working on, or take one out of her library. Media stays on the iPad either way.
 *
 * Version 1.7: import a song pack (a song's name and its YouTube videos, as text) to start a new song
 * with its videos already in place.
 *
 * Version 1.8: Find videos searches YouTube for a song's videos with the grown-ups' own YouTube key,
 * offers up to three of each kind to pick from, and adds the song.
 */
import { go, save, update } from '../../app/ctx'
import { me } from '../../app/profiles'
import type { Screen } from '../../app/router'
import { findVideos, looksLikeKey, packFromPicks, SEARCHES, SONGS_PER_DAY, type Candidate, type FindError } from '../../model/find-videos'
import { importPack, missingRoles, parsePack, roleName, type PackProblem, type PackRole } from '../../model/song-pack'
import { watchUrl } from '../../media/youtube-util'
import { readYouTubeKey, writeYouTubeKey } from '../../storage/youtube-key'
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
    findCard(draw),
    importCard(draw),
    h('div', { class: 'row' }, button('Back to Grown-ups', () => go('/grownups'))),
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
    h('p', { class: 'note' }, 'A song pack is a song’s name and its YouTube videos, one per line. Paste one to start a new song with its videos in place. The app doesn’t search YouTube itself: check each link before you import.'),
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

const FIND_ERRORS: Record<FindError, string> = {
  'no-key': 'Save a YouTube key first.',
  'bad-key': 'YouTube didn’t accept the key. Check it was copied whole, and that it isn’t limited to other websites.',
  'not-enabled': 'The key works, but YouTube Data API v3 isn’t switched on for it yet. Switch it on in Google Cloud, wait a few minutes, then try again.',
  quota: `Today’s searches are used up (about ${SONGS_PER_DAY} songs a day). They start again tomorrow; a song pack still works meanwhile.`,
  offline: 'The iPad seems to be offline. Connect to the internet and try again.',
  other: 'YouTube didn’t answer the search. Try again in a moment.',
}

/** Find videos (1.8): search YouTube for a song's videos with the grown-ups' own key, pick, and add the song. */
function findCard(redraw: () => void): HTMLElement {
  const card = h('section', { class: 'card stack find-videos' })
  const status = h('div', { class: 'form-status', role: 'status' })
  const results = h('div', { class: 'stack find-results' })

  const keyForm = () => {
    const keyInput = h('input', { name: 'youtube-key', type: 'text', autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off' })
    return h(
      'div',
      { class: 'stack' },
      h('p', { class: 'note' }, 'Find videos uses your own free YouTube key, made once in Google Cloud (the steps are in SETUP.md, “Find videos”). It stays on this iPad and is never in a backup.'),
      field('YouTube key', keyInput),
      h(
        'div',
        { class: 'row' },
        button('Save key', () => {
          if (!looksLikeKey(keyInput.value)) return status.replaceChildren(h('p', { class: 'import-error' }, 'That doesn’t look like a YouTube key: it starts with AIza and is 39 characters long.'))
          writeYouTubeKey(keyInput.value)
          status.replaceChildren(savedNote('Key saved on this iPad.'))
          draw()
        }, { variant: 'primary' }),
      ),
    )
  }

  const searchForm = () => {
    const song = h('input', { name: 'find-song', type: 'text', autocomplete: 'off', placeholder: 'For example: All By Myself Celine Dion' })
    const go_ = button('Find videos', async () => {
      const q = song.value.trim()
      if (!q) return status.replaceChildren(h('p', { class: 'import-error' }, 'Type the song’s name first. Adding the singer helps.'))
      go_.disabled = true
      results.replaceChildren()
      status.replaceChildren(h('p', { class: 'note' }, 'Searching YouTube…'))
      const r = await findVideos(readYouTubeKey(), q)
      go_.disabled = false
      if (r.error) return status.replaceChildren(h('p', { class: 'import-error' }, FIND_ERRORS[r.error]))
      status.replaceChildren()
      showPicks(q, r.found)
    }, { variant: 'primary' })
    return h(
      'div',
      { class: 'stack' },
      field('Song and singer', song, 'The app searches YouTube for each kind of video: lyrics, the official video, a live one, mirrored dance practice, tutorials, slow and karaoke.'),
      h(
        'div',
        { class: 'row' },
        go_,
        confirmButton('Forget the key', 'Tap again to forget it on this iPad', () => {
          writeYouTubeKey('')
          results.replaceChildren()
          status.replaceChildren(savedNote('Key forgotten.'))
          draw()
        }),
      ),
    )
  }

  const showPicks = (query: string, found: Partial<Record<PackRole, Candidate[]>>) => {
    const picks: Partial<Record<PackRole, string | null>> = {}
    const rows = SEARCHES.map((s) => {
      const list = found[s.role] ?? []
      picks[s.role] = list[0]?.youtubeId ?? null
      const open = h('a', { class: 'btn btn--quiet', target: '_blank', rel: 'noopener noreferrer' }, 'Watch on YouTube')
      const setOpen = () => {
        const id = picks[s.role]
        open.style.display = id ? '' : 'none'
        if (id) open.setAttribute('href', watchUrl(id))
      }
      const group = h('div', { role: 'radiogroup', 'aria-label': roleName(s.role), class: 'chips find-choices' })
      const choice = (label: string, id: string | null) => {
        const chip = h('button', { type: 'button', role: 'radio', class: 'chip find-choice', 'data-video': id ?? '', 'aria-checked': picks[s.role] === id ? 'true' : 'false' }, label)
        chip.addEventListener('click', () => {
          picks[s.role] = id
          for (const c of Array.from(group.querySelectorAll('[role="radio"]'))) c.setAttribute('aria-checked', c === chip ? 'true' : 'false')
          setOpen()
        })
        return chip
      }
      group.append(...list.map((c) => choice(c.channel ? `${c.title} · ${c.channel}` : c.title, c.youtubeId)), choice('None', null))
      setOpen()
      return h('section', { class: 'stack find-kind', 'data-role': s.role }, h('h3', null, roleName(s.role)), list.length ? null : h('p', { class: 'note' }, 'Nothing found.'), group, open)
    })
    const name = h('input', { name: 'find-song-name', type: 'text', maxlength: String(SONG_NAME_MAX), autocomplete: 'off', value: query.slice(0, SONG_NAME_MAX) })
    const add = (setUp: boolean) => {
      const pack = packFromPicks(name.value.trim() || query, picks)
      if (!pack.videos.length) return status.replaceChildren(h('p', { class: 'import-error' }, 'Pick at least one video, or try other words.'))
      update((d) => {
        const song = importPack(d, pack, pack.name)
        if (setUp) pickSong(d, song.id)
      })
      if (setUp) return go('/grownups/setup')
      results.replaceChildren()
      redraw()
      status.replaceChildren(savedNote(`Added ${pack.name} with ${pack.videos.length} ${pack.videos.length === 1 ? 'video' : 'videos'}. Load its track and type its lines in Set up.`))
    }
    results.replaceChildren(
      h('p', { class: 'note' }, 'The first of each is picked. Watch any you’re unsure of before she uses it; pick None to leave one out.'),
      ...rows,
      field('Song name', name),
      h('div', { class: 'row' }, button('Add this song', () => add(false)), button('Add and set it up now', () => add(true), { variant: 'primary' })),
    )
  }

  const draw = () => {
    card.replaceChildren(h('h2', null, 'Find a song’s videos'), readYouTubeKey() ? searchForm() : keyForm(), status, results)
  }
  draw()
  return card
}
