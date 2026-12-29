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
 *
 * Version 1.12: what is left is done on this page. The tap comes first, then the show date, then what
 * was found: the words, and the videos folded away unless one needs a look. The karaoke video picked is
 * the one as long as the song (bestKaraoke). With no words found it leads on to setup, as before.
 */
import { go, save, today, update } from '../../app/ctx'
import type { Screen } from '../../app/router'
import type { Player } from '../../media/player'
import { watchUrl } from '../../media/youtube-util'
import { isDayKey } from '../../model/dates'
import { addLengths, autoPicks, bestKaraoke, findVideos, fitOf, SEARCHES, titleSays, type Candidate, type Picks } from '../../model/find-videos'
import { findWords, sectionsFromWords, songNameFrom, type FoundWords, type WordsVersion } from '../../model/find-words'
import { fillWords, firstLine, musicChanged, needsLineUp, setupUsable, useKaraoke } from '../../model/setup'
import { roleName, type PackRole } from '../../model/song-pack'
import { currentProject, setShow, setSongVideos, showAhead, startSong, stepsLeft } from '../../model/song-setup'
import { pickSong, renameSong, songList } from '../../model/songs'
import { SONG_NAME_MAX } from '../../storage/schema'
import { store } from '../../storage/store'
import { readYouTubeKey, writeYouTubeKey } from '../../storage/youtube-key'
import { button, confirmButton } from '../../ui/components'
import { append, h, type Child } from '../../ui/dom'
import { youTubeIn } from '../../ui/video'
import { songTitle } from '../kid/songs'
import { field, grownScreen, quietDone, savedNote } from './common'
import { foundWordsRow } from './found-words'
import { linedUpControls, lineUpControls, type Controls } from './line-up'
import { newShowForm } from './new-show'
import { askPersistenceOnce } from './plan'
import { setupDots } from './project'
import { FIND_ERRORS, keyForm, oops } from './youtube-key-form'

/** What to look for when a picked video's title doesn't say it is the kind it was picked for. */
const KIND_WORD: Partial<Record<PackRole, string>> = { mirrored: 'mirrored', tutorialFull: 'tutorial', tutorialParts: 'tutorial', slow: 'slow', karaoke: 'karaoke' }

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`
const day = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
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
  /** The karaoke video playing on this page, stopped when it changes or the page closes. */
  let stopMusic = () => {}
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
      h('p', { class: 'note' }, 'Solo Studio finds its videos on YouTube and fills them in: lyrics, the official video, a live one, mirrored dance practice, tutorials, slow and karaoke. It finds the words too, on lrclib.net, a free lyrics site, and marks each section. After that, on the same page: one tap to line them up. A show date is there too, if there is a show.'),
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
    // Her music has to be as long as the song, or the words drift: YouTube says how long each one is.
    const song = words.versions[0]?.length ?? null
    if (!r.error && r.found.karaoke) r.found.karaoke = bestKaraoke(song ? await addLengths(readYouTubeKey(), r.found.karaoke) : r.found.karaoke, song, typed)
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
      startSong(d, songNameFrom(typed, words.versions), picks)
      if (!words.versions.length) return
      fillWords(d, sectionsFromWords(words.versions[0]), new Date())
      useKaraoke(d)
    })
    store().flush()
    review(found, picks, words)
  }

  /** Step 2: what was filled in, each one changeable, and what is left to do. */
  const review = (found: Partial<Record<PackRole, Candidate[]>>, picks: Picks, words: FoundWords) => {
    const id = save().songId
    const searched = Object.keys(found).length > 0
    /** Words were found, so everything left can be done here. */
    const onePage = words.versions.length > 0
    let used: WordsVersion | null = words.versions[0] ?? null

    const dots = h('div')
    const left = h('h2', { class: 'setup-left' })
    const title = h('h2')
    const onward = h('div', { class: 'row' })
    const finish = h('div', { class: 'row' })
    const music = musicBlock(() => refresh())
    const show1 = showBlock(() => refresh())

    const karaoke = () => (found.karaoke ?? []).find((c) => c.youtubeId === picks.karaoke)
    const offBy = () => (fitOf(karaoke()?.length, used?.length ?? null) === 'off' ? karaoke()!.length! - used!.length! : 0)
    const rows = searched ? SEARCHES.map((s) => ({ role: s.role, ...kindRow(s.role, found[s.role] ?? [], picks, () => refresh(), offBy) })) : []
    const look = (role: PackRole) => {
      const c = (found[role] ?? []).find((x) => x.youtubeId === picks[role])
      return !!c && (!titleSays(role, c.title) || (role === 'karaoke' && !!offBy()))
    }
    const wordsRow = foundWordsRow(words, (v) => {
      used = v
      rows.find((r) => r.role === 'karaoke')?.draw()
      refresh()
    })

    function refresh(): void {
      const n = Object.values(picks).filter(Boolean).length
      title.textContent = searched ? `${videosWord(n)} added` : `${save().profile.songName} is ready for its music`
      // Ready to practise while it has its music, words and starts; leaving one out takes that back.
      update((d) => void (d.setup.complete = wasReady || setupUsable(d)))
      const p = currentProject(save(), today())
      const todo = stepsLeft(p).length
      const allSet = !todo
      const next = p.next
      dots.replaceChildren(setupDots(p))
      left.textContent = todo ? `${todo} ${todo === 1 ? 'thing' : 'things'} left` : 'All set: she can practise this song now.'
      const here = music.draw(onePage)
      onward.replaceChildren(
        ...(here || allSet
          ? []
          : [
              next === 'starts' && onePage
                ? button('Next: where each section starts', () => go('/grownups/setup?step=starts'), { variant: 'primary', class: 'btn--big' })
                : next === 'lines' && onePage
                  ? button('Next: her words', () => go('/grownups/setup?step=lines'), { variant: 'primary', class: 'btn--big' })
                  : button('Next: add the music', () => go('/grownups/setup?step=track'), { variant: 'primary', class: 'btn--big' }),
            ]),
      )
      show1.draw()
      finish.replaceChildren(
        ...(allSet ? [button('Back to practice', () => go('/today'), { variant: 'primary', class: 'btn--big' })] : []),
        button(allSet ? 'Keep it for later' : 'Do the rest later', () => {
          update((d) => {
            pickSong(d, before)
            d.setup.complete = wasReady
          })
          go('/grownups/songs')
        }, { variant: 'quiet' }),
        h('span', { class: 'note' }, `She goes back to ${lastName} until you ${allSet ? 'pick this one' : 'carry on'}.`),
      )
    }

    const name = h('input', { name: 'song-name', type: 'text', maxlength: SONG_NAME_MAX, autocomplete: 'off', value: save().profile.songName })
    name.addEventListener('change', () => {
      if (name.value.trim()) update((d) => renameSong(d, id, name.value))
    })
    const nameField = field('Song name', name, 'What she sees it called.')
    const last = songList(save()).findIndex((s) => s.id === before)
    const lastName = last >= 0 ? songTitle(songList(save())[last].name, last + 1) : ''
    refresh()

    if (!onePage) {
      show(
        dots,
        title,
        searched ? h('p', { class: 'note' }, 'Filled in for you. Watch any you’re unsure of before she uses it.') : h('p', { class: 'note' }, 'Its videos can be added any time in Videos.'),
        wordsRow,
        searched ? h('div', { class: 'find-results' }, ...rows.map((r) => r.el)) : null,
        nameField,
        onward,
        finish,
      )
    } else {
      // Folded away, except any that needs a look: that one is seen without opening anything.
      // A karaoke video that doesn't fit comes before the tap, which would be wasted on it.
      const unfit = rows.filter((r) => r.role === 'karaoke' && look(r.role) && !!offBy())
      const first = rows.filter((r) => look(r.role) && !unfit.includes(r))
      const rest = rows.filter((r) => !first.includes(r) && !unfit.includes(r))
      show(
        dots,
        left,
        unfit.length ? h('div', { class: 'find-results', 'data-first': 'karaoke' }, ...unfit.map((r) => r.el)) : null,
        music.el,
        onward,
        show1.el,
        wordsRow,
        searched
          ? h(
              'section',
              { class: 'found-words' },
              title,
              h('p', { class: 'note' }, first.length ? 'Filled in for you. This needs a look:' : 'Filled in for you. Watch any you’re unsure of before she uses it.'),
              first.length ? h('div', { class: 'find-results' }, ...first.map((r) => r.el)) : null,
              rest.length ? h('details', { class: 'more' }, h('summary', null, first.length ? 'See or change the others' : 'See or change them'), h('div', { class: 'find-results' }, ...rest.map((r) => r.el))) : null,
            )
          : null,
        nameField,
        finish,
      )
    }
    window.scrollTo(0, 0)
  }

  /** The one tap, with the karaoke video playing here. Made again only when the video or the words change. */
  const musicBlock = (onChange: () => void) => {
    const el = h('div')
    let made = ''
    const draw = (wanted: boolean): boolean => {
      const d = save()
      const can = wanted && !!d.track.playAlong && !!firstLine(d) && d.sections.every((s) => s.track.start != null)
      const key = can ? [d.track.standInYoutubeId, ...d.sections.map((s) => s.id)].join() : ''
      if (key === made) return can
      made = key
      stopMusic()
      stopMusic = () => {}
      el.replaceChildren()
      if (!can) return false
      const box = h('div', { class: 'player-area' })
      const player: Player = youTubeIn(box, d.track.standInYoutubeId)
      const slot = h('div')
      let controls: Controls | null = null
      const put = (c: Controls) => {
        controls?.destroy()
        controls = c
        slot.replaceChildren(c.el)
      }
      const ask = () => put(lineUpControls(player, lined))
      const lined = (said: string) => {
        player.pause()
        put(
          linedUpControls(player, said, {
            again: () => {
              player.pause()
              update(musicChanged)
              ask()
              onChange()
            },
            fineTune: () => go('/grownups/setup?step=starts'),
          }),
        )
        store().flush()
        onChange()
        if (save().setup.complete) void askPersistenceOnce()
      }
      stopMusic = () => {
        controls?.destroy()
        player.destroy()
      }
      if (needsLineUp(d)) ask()
      else put(linedUpControls(player, 'Lined up.', { again: ask, fineTune: () => go('/grownups/setup?step=starts') }))
      el.append(h('section', { class: 'stack line-up' }, h('h3', null, 'Line up the words'), slot, box, h('p', { class: 'note', 'data-music': 'karaoke' }, 'This karaoke video is her music until you add a file of your own. It needs the internet, and YouTube may show an advert first.')))
      return true
    }
    return { el, draw }
  }

  /** The show date: already set, to set, or the next one once a show has been. */
  const showBlock = (onChange: () => void) => {
    const body = h('div', { class: 'stack' })
    const head = h('h3')
    const el = h('section', { class: 'found-words show-date' }, head, body)
    let drawn = ''
    const draw = () => {
      const d = save()
      const key = !d.show ? 'none' : `${showAhead(d, today()) ? 'ahead' : 'past'} ${d.show.name} ${d.show.date}`
      if (key === drawn) return
      drawn = key
      head.textContent = d.show && showAhead(d, today()) ? 'The show' : 'A show, if there is one'
      if (d.show && showAhead(d, today())) return body.replaceChildren(h('p', { class: 'note' }, `${d.show.name}, ${day(d.show.date)}. Her plan counts back from it.`))
      if (d.show) return body.replaceChildren(h('p', { class: 'note' }, `${d.show.name} was on ${day(d.show.date)}.`), newShowForm(onChange))
      const showName = h('input', { name: 'showName', type: 'text', autocomplete: 'off' })
      const showDate = h('input', { name: 'showDate', type: 'date' })
      const status = h('div', { class: 'form-status', role: 'status' })
      body.replaceChildren(
        h('p', { class: 'note' }, 'With a date, her plan counts back from the show. Without one, she does the next lessons on her path.'),
        h('div', { class: 'form-grid' }, field('Show name', showName), field('Show date', showDate)),
        status,
        h('div', { class: 'row' }, button('Save the date', () => {
          if (!isDayKey(showDate.value) || showDate.value < today()) return status.replaceChildren(oops('Pick a date from today on.'))
          update((s) => {
            setShow(s, { name: showName.value, date: showDate.value }, today())
            if (!s.wizard.done.includes('dates')) s.wizard.done.push('dates')
          })
          store().flush()
          onChange()
        })),
      )
    }
    return { el, draw }
  }

  /** One kind of video: what was picked, and the others found behind Change. */
  const kindRow = (role: PackRole, list: Candidate[], picks: Picks, onChange: () => void, offBy: () => number): { el: HTMLElement; draw: () => void } => {
    const row = h('section', { class: 'find-kind', 'data-role': role })
    let changing = false
    const check = (picked: Candidate): string | null => {
      if (!titleSays(role, picked.title)) return `Check this one: its title doesn’t say “${KIND_WORD[role] ?? roleName(role)}”.`
      const by = role === 'karaoke' ? offBy() : 0
      const far = Math.abs(Math.round(by))
      return by ? `Check this one: it is ${far < 120 ? `${far} seconds` : `${clock(far)} minutes`} ${by > 0 ? 'longer' : 'shorter'} than the song, so the words may not stay with it. Change it, or listen right through.` : null
    }
    const draw = () => {
      const picked = list.find((c) => c.youtubeId === picks[role])
      const line = !list.length ? 'Nothing found.' : !picked ? 'Left out.' : picked.channel ? `${picked.title} · ${picked.channel}` : picked.title
      const warn = picked ? check(picked) : null
      const head = h(
        'div',
        { class: 'find-kind__head' },
        h('div', { class: 'find-kind__text' }, h('h3', null, roleName(role)), h('p', { class: 'note' }, line), warn ? h('p', { class: 'find-kind__check' }, warn) : null),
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
        h('div', { role: 'radiogroup', 'aria-label': roleName(role), class: 'chips find-choices' }, ...list.map((c) => choice([c.title, c.channel, c.length ? clock(c.length) : ''].filter(Boolean).join(' · '), c.youtubeId)), choice('None', null)),
        ...(picked ? [h('div', { class: 'row' }, h('a', { class: 'btn btn--quiet', target: '_blank', rel: 'noopener noreferrer', href: watchUrl(picked.youtubeId) }, 'Watch on YouTube'))] : []),
      )
    }
    draw()
    return { el: row, draw }
  }

  ask()
  return () => {
    gone = true
    stopMusic()
  }
}
