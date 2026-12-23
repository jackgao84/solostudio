/**
 * Search YouTube for one video (version 1.11): words to look for, up to six videos back, each one
 * watchable here before it is chosen. Used in Videos (add one, or swap one she has) and in Lessons
 * and narration (a lesson's or a move's video). The key is asked for once; nothing is searched until
 * a grown-up asks.
 */
import type { Player } from '../../media/player'
import { searchVideos, type Candidate } from '../../model/find-videos'
import { readYouTubeKey } from '../../storage/youtube-key'
import { button } from '../../ui/components'
import { append, h } from '../../ui/dom'
import { youTubeIn } from '../../ui/video'
import { field, savedNote } from './common'
import { FIND_ERRORS, keyForm, oops } from './youtube-key-form'

export interface VideoSearch {
  el: HTMLElement
  /** Search now, with the words as they are. */
  search: () => void
  destroy: () => void
}

/** `use` is what choosing one is called; onUse says what was done, in the words to show. */
export function videoSearch(opts: { words: string; use: string; onUse: (c: Candidate) => string | null }): VideoSearch {
  const words = h('input', { name: 'find-words', type: 'text', value: opts.words, autocomplete: 'off', maxlength: 120, enterkeyhint: 'search' })
  const status = h('div', { class: 'form-status', role: 'status' })
  const list = h('div', { class: 'found-videos' })
  const form = h('div', { class: 'stack' })
  const el = h('div', { class: 'stack video-search' }, form, list)
  let watching: { player: Player; box: HTMLElement; button: HTMLButtonElement } | null = null
  let run = 0

  const stop = () => {
    watching?.player.destroy()
    watching?.box.remove()
    if (watching) watching.button.textContent = 'Watch'
    watching = null
  }

  const drawForm = () => {
    form.replaceChildren(field('What to look for', words), h('div', { class: 'row' }, button('Search', search, { variant: 'primary' })), status)
  }

  function search(): void {
    status.replaceChildren()
    if (!words.value.trim()) return status.replaceChildren(oops('Type what to look for first.'))
    if (readYouTubeKey()) return void ask()
    form.replaceChildren()
    append(form, keyForm({ save: 'Save key and search', saved: () => (drawForm(), void ask()), status }))
  }

  const ask = async () => {
    const mine = ++run
    stop()
    list.replaceChildren()
    status.replaceChildren(h('p', { class: 'note' }, 'Searching…'))
    const r = await searchVideos(readYouTubeKey(), words.value)
    if (mine !== run) return
    if (r.error || !r.videos.length) return status.replaceChildren(oops(r.error ? FIND_ERRORS[r.error] : 'YouTube found nothing for that. Try fewer words, or other ones.'))
    status.replaceChildren(h('p', { class: 'note' }, 'Watch one through before she uses it.'))
    list.replaceChildren(...r.videos.map(row))
  }

  const row = (c: Candidate): HTMLElement => {
    const box = h('section', { class: 'found-video', 'data-video': c.youtubeId }, h('div', { class: 'found-video__text' }, h('h3', null, c.title), c.channel ? h('p', { class: 'note' }, c.channel) : null))
    const watch = button('Watch', () => {
      const mine = watching?.button === watch
      stop()
      if (mine) return
      const area = h('div', { class: 'player-area' })
      box.append(area)
      watching = { player: youTubeIn(area, c.youtubeId), box: area, button: watch }
      watch.textContent = 'Close'
    }, { variant: 'quiet', label: `Watch: ${c.title}` })
    box.append(
      h(
        'div',
        { class: 'row' },
        watch,
        button(opts.use, () => {
          stop()
          const said = opts.onUse(c)
          list.replaceChildren()
          status.replaceChildren(...(said ? [savedNote(said)] : []))
        }, { label: `${opts.use}: ${c.title}` }),
      ),
    )
    return box
  }

  drawForm()
  return {
    el,
    search,
    destroy: () => {
      run++
      stop()
    },
  }
}

/** "Find another" beside a video: opens a search that starts by itself, and closes once one is used. */
export function findAnother(name: string, words: () => string, onUse: (c: Candidate) => void): { button: HTMLButtonElement; el: HTMLElement; destroy: () => void } {
  const el = h('div', { class: 'find-another', hidden: true })
  let open: VideoSearch | null = null
  const close = () => {
    open?.destroy()
    open = null
    el.hidden = true
    el.replaceChildren()
    toggle.textContent = 'Find another'
  }
  const toggle = button('Find another', () => {
    if (open) return close()
    open = videoSearch({
      words: words(),
      use: 'Use this one',
      onUse: (c) => {
        close()
        onUse(c)
        return null
      },
    })
    el.replaceChildren(open.el)
    el.hidden = false
    toggle.textContent = 'Close the search'
    open.search()
  }, { variant: 'quiet', label: `Find another: ${name}` })
  return { button: toggle, el, destroy: close }
}
