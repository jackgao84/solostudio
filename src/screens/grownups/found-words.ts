/**
 * The words found for a song (version 1.11): which version was used, its sections, the words to read
 * through, and the other versions behind Change. Shown while a new song is made, and in setup for a
 * song that has none yet.
 */
import { save, update } from '../../app/ctx'
import { findWords, sectionsFromWords, type FoundWords, type WordsVersion } from '../../model/find-words'
import { fillWords, setupUsable } from '../../model/setup'
import { store } from '../../storage/store'
import { button } from '../../ui/components'
import { h } from '../../ui/dom'
import { field } from './common'
import { oops } from './youtube-key-form'

const s = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`

/** Put a version's words into the song she is on (or take them out again). */
export function useWords(v: WordsVersion | null): void {
  update((d) => {
    fillWords(d, v ? sectionsFromWords(v) : [], new Date())
    if (setupUsable(d)) d.setup.complete = true
  })
  store().flush()
}

/** The words as she will see them, section by section. */
function readThrough(): HTMLElement {
  return h(
    'details',
    { class: 'more found-words__read' },
    h('summary', null, 'Read them through'),
    ...save().sections.map((x) => h('div', { class: 'found-words__section' }, h('h4', null, x.name), ...(x.lines.length ? x.lines.map((l) => h('p', null, l.lyric)) : [h('p', { class: 'note' }, 'No words here.')]))),
  )
}

/** One row: what was found, with the other versions behind Change. */
export function foundWordsRow({ versions, error }: FoundWords, onChange: (used: WordsVersion | null) => void): HTMLElement {
  const row = h('section', { class: 'found-words' })
  let used: WordsVersion | null = versions[0] ?? null
  let changing = false
  const about = (v: WordsVersion) => [v.title, v.singer, v.timed ? '' : 'no times'].filter(Boolean).join(' · ')
  const draw = () => {
    const d = save()
    const lines = d.sections.reduce((n, x) => n + x.lines.length, 0)
    row.replaceChildren(
      h(
        'div',
        { class: 'find-kind__head' },
        h(
          'div',
          { class: 'find-kind__text' },
          h('h3', null, 'Her words'),
          h('p', { class: 'note' }, !versions.length ? (error ? 'The lyrics site couldn’t be reached. Setup can look again.' : 'Nothing found. You can paste them in later.') : !used ? 'Left out.' : `${s(d.sections.length, 'section')}, ${s(lines, 'line')} · ${about(used)}`),
          used && d.sections.some((x) => x.lines.some((l) => l.lang === 'ko')) ? h('p', { class: 'find-kind__check' }, 'The Korean lines are written the way they sound. Check them with someone who speaks it.') : null,
        ),
        versions.length ? button(changing ? 'Close' : 'Change', () => {
          changing = !changing
          draw()
        }, { variant: 'quiet', label: `${changing ? 'Close' : 'Change'}: her words` }) : null,
      ),
    )
    if (changing) {
      const choice = (v: WordsVersion | null) => {
        const chip = h('button', { type: 'button', role: 'radio', class: 'chip find-choice', 'aria-checked': v === used ? 'true' : 'false' }, v ? `${about(v)} · ${s(v.lines.length, 'line')}` : 'None')
        chip.addEventListener('click', () => {
          used = v
          useWords(v)
          onChange(v)
          draw()
        })
        return chip
      }
      row.append(h('div', { role: 'radiogroup', 'aria-label': 'Her words', class: 'chips find-choices' }, ...versions.map(choice), choice(null)))
    }
    if (used) row.append(readThrough())
  }
  draw()
  return row
}

/** "Find her words" in setup, for a song with none yet. */
export function wordsFinder(opts: { song: string; onFound: () => void }): HTMLElement {
  const song = h('input', { name: 'words-song', type: 'text', value: opts.song, autocomplete: 'off', maxlength: 120 })
  const status = h('div', { class: 'form-status', role: 'status' })
  const find = button('Find her words', async () => {
    if (!song.value.trim()) return status.replaceChildren(oops('Type the song’s name first. Adding the singer helps.'))
    find.disabled = true
    status.replaceChildren(h('p', { class: 'note' }, 'Looking…'))
    const r = await findWords(song.value)
    find.disabled = false
    if (!status.isConnected) return
    if (r.versions.length) {
      useWords(r.versions[0])
      return opts.onFound()
    }
    status.replaceChildren(oops(r.error === 'offline' ? 'The iPad seems to be offline. Connect to the internet and try again.' : r.error ? 'The lyrics site didn’t answer. Try again in a moment, or paste them below.' : 'Nothing found for that. Add the singer’s name, or paste them below.'))
  }, { variant: 'primary' })
  return h(
    'div',
    { class: 'stack words-finder' },
    field('Song and singer', song, 'Looked up on lrclib.net, a free lyrics site. Only this is sent; the words stay on this iPad.'),
    h('div', { class: 'row' }, find),
    status,
  )
}
