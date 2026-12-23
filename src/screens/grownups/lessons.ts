/**
 * Lessons and narration (version 1.2): turn the coach's reading of lessons on or off, and swap the
 * video of any skill lesson or move (a YouTube link and where to start). Nothing here is required.
 */
import { save, update } from '../../app/ctx'
import type { Screen } from '../../app/router'
import { LESSONS } from '../../content/lessons'
import { MOVES } from '../../content/moves'
import { parseYouTubeId } from '../../media/youtube-util'
import { movesOf } from '../../model/moves'
import type { LessonVideo, SaveData } from '../../storage/schema'
import { lessonWords, moveWords } from '../../model/find-videos'
import { button, toggle } from '../../ui/components'
import { h } from '../../ui/dom'
import { field, grownScreen, savedNote } from './common'
import { findAnother } from './video-search'

/** "1:05", "65" or "65.5" → seconds; null if it isn't a time. */
export function parseStart(v: string): number | null {
  const s = v.trim()
  if (!s) return 0
  const m = /^(?:(\d+):)?(\d+(?:\.\d+)?)$/.exec(s)
  if (!m) return null
  return (m[1] ? Number(m[1]) * 60 : 0) + Number(m[2])
}

const mmss = (t: number) => `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, '0')}`

/** One video she is taught from: swap it for another YouTube link, or go back to the app's own. */
function videoRow(title: string, words: string, own: LessonVideo, data: Record<string, string>, searches: (() => void)[], swap: () => LessonVideo | undefined, set: (d: SaveData, v: LessonVideo | null) => void): HTMLElement {
  const current = swap() ?? own
  const link = h('input', { name: 'lessonVideo', type: 'text', value: current.youtubeId, autocomplete: 'off', 'aria-label': `${title}: video` })
  const start = h('input', { name: 'lessonStart', type: 'text', inputmode: 'numeric', value: mmss(current.start), autocomplete: 'off', 'aria-label': `${title}: start at` })
  const status = h('div', { class: 'form-status' })
  const reset = button('Use the default', () => {
    update((d) => set(d, null))
    link.value = own.youtubeId
    start.value = mmss(own.start)
    reset.hidden = true
    status.replaceChildren(savedNote('Back to the default video.'))
  }, { variant: 'quiet' })
  reset.hidden = !swap()
  // Search YouTube for another (1.11): it plays from its start until a time is set.
  const find = findAnother(title, () => words, (c) => {
    update((d) => set(d, c.youtubeId === own.youtubeId ? null : { youtubeId: c.youtubeId, start: 0 }))
    link.value = c.youtubeId
    start.value = mmss((swap() ?? own).start)
    reset.hidden = !swap()
    status.replaceChildren(savedNote('Saved.'))
  })
  searches.push(find.destroy)
  return h(
    'section',
    { class: 'card stack lesson-admin', ...data },
    h('h2', null, title),
    h('div', { class: 'form-grid' }, field('YouTube link or id', link), field('Start at (m:ss)', start)),
    status,
    h(
      'div',
      { class: 'row' },
      button('Save video', () => {
        const id = parseYouTubeId(link.value)
        const t = parseStart(start.value)
        if (!id || t == null) return status.replaceChildren(h('p', { class: 'import-error' }, 'That isn’t a YouTube link or a time like 0:29.'))
        update((d) => set(d, id === own.youtubeId && t === own.start ? null : { youtubeId: id, start: t }))
        link.value = id
        reset.hidden = !swap()
        status.replaceChildren(savedNote('Saved.'))
      }),
      find.button,
      reset,
    ),
    find.el,
  )
}

export const lessonsAdmin: Screen = (root) => {
  const searches: (() => void)[] = []
  const lessonRows = LESSONS.map((l) =>
    videoRow(l.title, lessonWords(l), l.video, { 'data-lesson': l.id }, searches, () => save().lessons.videos[l.id], (d, v) => {
      if (v) d.lessons.videos[l.id] = v
      else delete d.lessons.videos[l.id]
    }),
  )
  // Her moves (version 1.9): the same card for each, folded away.
  const moveRows = MOVES.map((m) =>
    videoRow(m.title, moveWords(m), m.video, { 'data-move': m.id }, searches, () => save().lessons.moves?.videos[m.id], (d, v) => {
      if (v) movesOf(d).videos[m.id] = v
      else delete movesOf(d).videos[m.id]
    }),
  )

  grownScreen(
    root,
    'grownups-lessons',
    'Lessons and narration',
    '/grownups',
    h(
      'section',
      { class: 'card stack' },
      h('p', null, 'A coach’s recorded voice reads each lesson and move to her, word for word, and says the cues. Turn the reading off and they are text only (the cues stay; she can turn those down or off in Sounds).'),
      toggle('Read lessons aloud', save().narration.on, (on) =>
        update((d) => {
          d.narration.on = on
        }),
      ),
    ),
    h('p', { class: 'note' }, 'Each lesson’s video. Tap Find another to search YouTube, or paste a link, to swap it.'),
    ...lessonRows,
    h('details', { class: 'more' }, h('summary', null, 'Moves: change a video'), h('div', { class: 'stack' }, ...moveRows)),
  )
  return () => {
    for (const stop of searches) stop()
  }
}
