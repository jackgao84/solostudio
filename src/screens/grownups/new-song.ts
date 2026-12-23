/**
 * New song (version 1.9): type a song and it becomes a project. The app finds its videos on YouTube
 * with the grown-ups' own key, fills in one of each kind and makes the song the one being set up;
 * then comes her track. The key is asked for once, the first time. A video can be swapped for another
 * of those found, or left out. If YouTube refuses, it says why and adds nothing; the song can also
 * start without videos. The song she was on waits in her library, and "Do the rest later" puts her
 * back on it.
 *
 * Version 1.11: the words come too, with their times (find-words.ts), split into sections, and the
 * karaoke video found is her music, so what is left is one tap to line them up.
 */
import { go, save, today, update } from '../../app/ctx'
import type { Screen } from '../../app/router'
import { watchUrl } from '../../media/youtube-util'
import { autoPicks, findVideos, SEARCHES, titleSays, type Candidate, type Picks } from '../../model/find-videos'
import { findWords, sectionsFromWords, type FoundWords } from '../../model/find-words'
import { fillWords, setupUsable, useKaraoke } from '../../model/setup'
import { roleName, type PackRole } from '../../model/song-pack'
import { currentProject, setSongVideos, startSong } from '../../model/song-setup'
import { pickSong, renameSong, songList } from '../../model/songs'
import { SONG_NAME_MAX } from '../../storage/schema'
import { store } from '../../storage/store'
import { readYouTubeKey, writeYouTubeKey } from '../../storage/youtube-key'
import { button, confirmButton } from '../../ui/components'
import { append, h, type Child } from '../../ui/dom'
import { songTitle } from '../kid/songs'
import { field, grownScreen, quietDone, savedNote } from './common'
import { foundWordsRow } from './found-words'
import { setupDots } from './project'
import { FIND_ERRORS, keyForm, oops } from './youtube-key-form'

/** What to look for when a picked video's title doesn't say it is the kind it was picked for. */
const KIND_WORD: Partial<Record<PackRole, string>> = { mirrored: 'mirrored', tutorialFull: 'tutorial', tutorialParts: 'tutorial', slow: 'slow', karaoke: 'karaoke' }

const videosWord = (n: number) => `${n} ${n === 1 ? 'video' : 'videos'}`

export const newSongScreen: Screen = (root) => {
  const card = h('section', { class: 'card stack new-song' })
  const status = h('div', { class: 'form-status', role: 'status' })
  quietDone(grownScreen(root, 'grownups-new-song', 'New song', '/grownups', card))
  const show = (...children: Child[]) => {
    card.replaceChildren()
    append(card, children)
  }
  const before = save().songId
  /** She had a song she could practise before this one. */
  const wasReady = save().setup.complete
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
      h('p', { class: 'note' }, 'Solo Studio finds its videos on YouTube and fills them in: lyrics, the official video, a live one, mirrored dance practice, tutorials, slow and karaoke. It finds the words too, on lrclib.net, a free lyrics site, and marks each section. After that: one tap to line them up, and the show date.'),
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
    status.replaceChildren()
    show(
      ...keyForm({
        save: typed ? 'Save key and find the videos' : 'Save key',
        saved: () => {
          if (typed) void find()
          else ask()
        },
        status,
        also: typed ? button('Start it without videos', () => void withoutVideos(), { variant: 'quiet' }) : null,
      }),
    )
  }

  /** Every kind searched, one of each picked, and the song made. */
  const find = async () => {
    show(setupDots({ done: ['song'] }), h('h2', null, `Finding videos for ${typed}…`), h('p', { class: 'note', role: 'status' }, 'A few seconds: one search for each kind of video, and one for the words.'))
    const [r, words] = await Promise.all([findVideos(readYouTubeKey(), typed), findWords(typed)])
    if (gone) return
    const picks = autoPicks(r.found)
    if (!r.error && Object.values(picks).some(Boolean)) return begin(r.found, picks, words)
    ask()
    status.replaceChildren(
      oops(r.error ? FIND_ERRORS[r.error] : 'YouTube found nothing for that. Check the spelling, or try the song’s name on its own.'),
      h('p', { class: 'note' }, 'Nothing was added.'),
      h(
        'div',
        { class: 'row' },
        r.error === 'bad-key' ? button('Change the key', () => askKey(), { variant: 'quiet' }) : null,
        button('Start it without videos', () => void withoutVideos(), { variant: 'quiet' }),
      ),
    )
  }

  /** No videos: the words are still looked up. */
  const withoutVideos = async () => {
    show(setupDots({ done: ['song'] }), h('h2', null, `Finding the words for ${typed}…`))
    const words = await findWords(typed)
    if (!gone) begin({}, {}, words)
  }

  /** The song is made with everything found: its videos, and its words with the karaoke video as her music. */
  const begin = (found: Partial<Record<PackRole, Candidate[]>>, picks: Picks, words: FoundWords) => {
    update((d) => {
      startSong(d, typed, picks)
      if (!words.versions.length) return
      fillWords(d, sectionsFromWords(words.versions[0]), new Date())
      useKaraoke(d)
    })
    store().flush()
    review(found, picks, words)
  }

  /** Step 2: what was filled in, each one changeable. */
  const review = (found: Partial<Record<PackRole, Candidate[]>>, picks: Picks, words: FoundWords) => {
    const id = save().songId
    const searched = Object.keys(found).length > 0
    const title = h('h2')
    const count = () => {
      const n = Object.values(picks).filter(Boolean).length
      title.textContent = searched ? `${videosWord(n)} added` : `${save().profile.songName} is ready for its music`
      // Ready to practise while it has its music, words and starts; leaving one out takes that back.
      update((d) => void (d.setup.complete = wasReady || setupUsable(d)))
      const next = currentProject(save(), today()).next
      music.hidden = !save().track.playAlong
      onward.replaceChildren(
        next === 'lineUp' || (next === 'starts' && words.versions.length)
          ? button(next === 'lineUp' ? 'Next: line up the words' : 'Next: where each section starts', () => go('/grownups/setup?step=starts'), { variant: 'primary', class: 'btn--big' })
          : next === 'lines' && words.versions.length
            ? button('Next: her words', () => go('/grownups/setup?step=lines'), { variant: 'primary', class: 'btn--big' })
            : button('Next: add the music', () => go('/grownups/setup?step=track'), { variant: 'primary', class: 'btn--big' }),
      )
    }
    const onward = h('div', { class: 'row' })
    const music = h('section', { class: 'found-words', 'data-music': 'karaoke' }, h('h3', null, 'Her music'), h('p', { class: 'note' }, 'The karaoke video, until you add a file of your own. It needs the internet, and YouTube may show an advert first.'))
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
      foundWordsRow(words, count),
      music,
      searched ? h('div', { class: 'find-results' }, ...SEARCHES.map((s) => kindRow(s.role, found[s.role] ?? [], picks, count))) : null,
      field('Song name', name, 'What she sees it called.'),
      onward,
      h(
        'div',
        { class: 'row' },
        button('Do the rest later', () => {
          update((d) => {
            pickSong(d, before)
            d.setup.complete = wasReady
          })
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
