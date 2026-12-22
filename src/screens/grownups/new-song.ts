/**
 * New song (version 1.9): type a song and it becomes a project. The app finds its videos on YouTube
 * with the grown-ups' own key, fills in one of each kind and makes the song the one being set up;
 * then comes her track. The key is asked for once, the first time. A video can be swapped for another
 * of those found, or left out. If YouTube refuses, it says why and adds nothing; the song can also
 * start without videos. The song she was on waits in her library, and "Do the rest later" puts her
 * back on it.
 */
import { go, save, update } from '../../app/ctx'
import type { Screen } from '../../app/router'
import { watchUrl } from '../../media/youtube-util'
import { autoPicks, findVideos, looksLikeKey, SEARCHES, SONGS_PER_DAY, titleSays, type Candidate, type FindError, type Picks } from '../../model/find-videos'
import { roleName, type PackRole } from '../../model/song-pack'
import { setSongVideos, startSong } from '../../model/song-setup'
import { pickSong, renameSong, songList } from '../../model/songs'
import { SONG_NAME_MAX } from '../../storage/schema'
import { store } from '../../storage/store'
import { readYouTubeKey, writeYouTubeKey } from '../../storage/youtube-key'
import { button, confirmButton } from '../../ui/components'
import { append, h, type Child } from '../../ui/dom'
import { songTitle } from '../kid/songs'
import { field, grownScreen, quietDone, savedNote } from './common'
import { setupDots } from './project'

const FIND_ERRORS: Record<FindError, string> = {
  'no-key': 'Save a YouTube key first.',
  'bad-key': 'YouTube didn’t accept the key. Check it was copied whole, and that it isn’t limited to other websites.',
  'not-enabled': 'The key works, but YouTube Data API v3 isn’t switched on for it yet. Switch it on in Google Cloud, wait a few minutes, then try again.',
  quota: `Today’s searches are used up (about ${SONGS_PER_DAY} songs a day). They start again tomorrow.`,
  offline: 'The iPad seems to be offline. Connect to the internet and try again.',
  other: 'YouTube didn’t answer the search. Try again in a moment.',
}

/** What to look for when a picked video's title doesn't say it is the kind it was picked for. */
const KIND_WORD: Partial<Record<PackRole, string>> = { mirrored: 'mirrored', tutorialFull: 'tutorial', tutorialParts: 'tutorial', slow: 'slow', karaoke: 'karaoke' }

const videosWord = (n: number) => `${n} ${n === 1 ? 'video' : 'videos'}`
const oops = (text: string) => h('p', { class: 'import-error' }, text)

export const newSongScreen: Screen = (root) => {
  const card = h('section', { class: 'card stack new-song' })
  const status = h('div', { class: 'form-status', role: 'status' })
  quietDone(grownScreen(root, 'grownups-new-song', 'New song', '/grownups', card))
  const show = (...children: Child[]) => {
    card.replaceChildren()
    append(card, children)
  }
  const before = save().songId
  let gone = false
  let typed = ''

  /** Step 1: the song. */
  const ask = () => {
    const song = h('input', { name: 'new-song', type: 'text', maxlength: SONG_NAME_MAX, autocomplete: 'off', value: typed, placeholder: 'For example: All By Myself Celine Dion' })
    const make = () => {
      typed = song.value.trim()
      if (!typed) return void status.replaceChildren(oops('Type the song’s name first. Adding the singer helps.'))
      if (readYouTubeKey()) void find()
      else askKey()
    }
    status.replaceChildren()
    show(
      setupDots({ done: [] }),
      h('h2', null, 'What’s the song?'),
      field('Song and singer', song),
      h('div', { class: 'row' }, button('Make this song', make, { variant: 'primary', class: 'btn--big' })),
      status,
      h('p', { class: 'note' }, 'Solo Studio finds its videos on YouTube and fills them in: lyrics, the official video, a live one, mirrored dance practice, tutorials, slow and karaoke. After that: the music, her words, a tap as each section starts, and the show date.'),
      readYouTubeKey() ? keyRow() : null,
    )
  }

  const keyRow = () =>
    h(
      'details',
      { class: 'more' },
      h('summary', null, 'YouTube key'),
      h('p', { class: 'note' }, 'Saved on this iPad. It is never in a backup.'),
      h(
        'div',
        { class: 'row' },
        button('Change the key', () => askKey(), { variant: 'quiet' }),
        confirmButton('Forget the key', 'Tap again to forget it on this iPad', () => {
          writeYouTubeKey('')
          ask()
          status.replaceChildren(savedNote('Key forgotten.'))
        }),
      ),
    )

  /** Once per iPad: the grown-ups' own YouTube key. */
  const askKey = () => {
    const key = h('input', { name: 'youtube-key', type: 'text', autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off' })
    status.replaceChildren()
    show(
      h('h2', null, 'One time only: your YouTube key'),
      h('p', null, 'YouTube asks every app for a key before it can search. Yours is free, and stays on this iPad.'),
      field('YouTube key', key),
      h(
        'div',
        { class: 'row' },
        button(typed ? 'Save key and find the videos' : 'Save key', () => {
          if (!looksLikeKey(key.value)) return status.replaceChildren(oops('That doesn’t look like a YouTube key: it starts with AIza and is 39 characters long.'))
          writeYouTubeKey(key.value)
          if (typed) void find()
          else ask()
        }, { variant: 'primary' }),
        typed ? button('Start it without videos', () => begin({}, {}), { variant: 'quiet' }) : null,
      ),
      status,
      h(
        'details',
        { class: 'more' },
        h('summary', null, 'How to get a key (free, about 10 minutes)'),
        h(
          'ol',
          { class: 'key-steps' },
          h('li', null, 'On a computer, open console.cloud.google.com and sign in with your Google account.'),
          h('li', null, 'In the project picker at the top, choose New project, name it Solo Studio and create it.'),
          h('li', null, 'In APIs & Services, Library, search for YouTube Data API v3 and choose Enable.'),
          h('li', null, 'In APIs & Services, Credentials, choose Create credentials, API key, and copy it.'),
          h('li', null, 'On the key, choose Edit. Limit it to this app’s website and to YouTube Data API v3 (SETUP.md has the exact words), then save.'),
          h('li', null, 'Paste it above.'),
        ),
      ),
    )
  }

  /** Every kind searched, one of each picked, and the song made. */
  const find = async () => {
    show(setupDots({ done: ['song'] }), h('h2', null, `Finding videos for ${typed}…`), h('p', { class: 'note', role: 'status' }, 'A few seconds: one search for each kind of video.'))
    const r = await findVideos(readYouTubeKey(), typed)
    if (gone) return
    const picks = autoPicks(r.found)
    if (!r.error && Object.values(picks).some(Boolean)) return begin(r.found, picks)
    ask()
    status.replaceChildren(
      oops(r.error ? FIND_ERRORS[r.error] : 'YouTube found nothing for that. Check the spelling, or try the song’s name on its own.'),
      h('p', { class: 'note' }, 'Nothing was added.'),
      h(
        'div',
        { class: 'row' },
        r.error === 'bad-key' ? button('Change the key', () => askKey(), { variant: 'quiet' }) : null,
        button('Start it without videos', () => begin({}, {}), { variant: 'quiet' }),
      ),
    )
  }

  const begin = (found: Partial<Record<PackRole, Candidate[]>>, picks: Picks) => {
    update((d) => {
      startSong(d, typed, picks)
    })
    store().flush()
    review(found, picks)
  }

  /** Step 2: what was filled in, each one changeable. */
  const review = (found: Partial<Record<PackRole, Candidate[]>>, picks: Picks) => {
    const id = save().songId
    const searched = Object.keys(found).length > 0
    const title = h('h2')
    const count = () => {
      const n = Object.values(picks).filter(Boolean).length
      title.textContent = searched ? `${videosWord(n)} added` : `${save().profile.songName} is ready for its music`
    }
    count()
    const name = h('input', { name: 'song-name', type: 'text', maxlength: SONG_NAME_MAX, autocomplete: 'off', value: save().profile.songName })
    name.addEventListener('change', () => {
      if (name.value.trim()) update((d) => renameSong(d, id, name.value))
    })
    const last = songList(save()).findIndex((s) => s.id === before)
    const lastName = last >= 0 ? songTitle(songList(save())[last].name, last + 1) : ''
    show(
      setupDots(),
      title,
      searched ? h('p', { class: 'note' }, 'Filled in for you. Watch any you’re unsure of before she uses it.') : h('p', { class: 'note' }, 'Its videos can be added any time in Videos.'),
      searched ? h('div', { class: 'find-results' }, ...SEARCHES.map((s) => kindRow(s.role, found[s.role] ?? [], picks, count))) : null,
      field('Song name', name, 'What she sees it called.'),
      h('div', { class: 'row' }, button('Next: add the music', () => go('/grownups/setup?step=track'), { variant: 'primary', class: 'btn--big' })),
      h(
        'div',
        { class: 'row' },
        button('Do the rest later', () => {
          update((d) => pickSong(d, before))
          go('/grownups/songs')
        }, { variant: 'quiet' }),
        h('span', { class: 'note' }, `She goes back to ${lastName} until you carry on.`),
      ),
    )
    window.scrollTo(0, 0)
  }

  /** One kind of video: what was picked, and the others found behind Change. */
  const kindRow = (role: PackRole, list: Candidate[], picks: Picks, onChange: () => void): HTMLElement => {
    const row = h('section', { class: 'find-kind', 'data-role': role })
    let changing = false
    const draw = () => {
      const picked = list.find((c) => c.youtubeId === picks[role])
      const line = !list.length ? 'Nothing found.' : !picked ? 'Left out.' : picked.channel ? `${picked.title} · ${picked.channel}` : picked.title
      const head = h(
        'div',
        { class: 'find-kind__head' },
        h('div', { class: 'find-kind__text' }, h('h3', null, roleName(role)), h('p', { class: 'note' }, line), picked && !titleSays(role, picked.title) ? h('p', { class: 'find-kind__check' }, `Check this one: its title doesn’t say “${KIND_WORD[role] ?? roleName(role)}”.`) : null),
        list.length
          ? button(changing ? 'Close' : 'Change', () => {
              changing = !changing
              draw()
            }, { variant: 'quiet', label: `${changing ? 'Close' : 'Change'}: ${roleName(role)}` })
          : null,
      )
      row.replaceChildren(head)
      if (!changing) return
      const choice = (label: string, id: string | null) => {
        const chip = h('button', { type: 'button', role: 'radio', class: 'chip find-choice', 'data-video': id ?? '', 'aria-checked': (picks[role] ?? null) === id ? 'true' : 'false' }, label)
        chip.addEventListener('click', () => {
          picks[role] = id
          update((d) => setSongVideos(d, picks))
          onChange()
          draw()
        })
        return chip
      }
      row.append(
        h('div', { role: 'radiogroup', 'aria-label': roleName(role), class: 'chips find-choices' }, ...list.map((c) => choice(c.channel ? `${c.title} · ${c.channel}` : c.title, c.youtubeId)), choice('None', null)),
        ...(picked ? [h('div', { class: 'row' }, h('a', { class: 'btn btn--quiet', target: '_blank', rel: 'noopener noreferrer', href: watchUrl(picked.youtubeId) }, 'Watch on YouTube'))] : []),
      )
    }
    draw()
    return row
  }

  ask()
  return () => {
    gone = true
  }
}
