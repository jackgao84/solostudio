/**
 * My songs (version 1.6): her song library. She picks the song she is working on; each keeps its own
 * track, lines, videos, lessons and parts. Adding, renaming and removing songs is for a grown-up.
 */
import { save, update } from '../../app/ctx'
import type { Screen } from '../../app/router'
import { KID_COPY } from '../../content/kid'
import { pickSong, songList } from '../../model/songs'
import { button } from '../../ui/components'
import { fill, h } from '../../ui/dom'
import { kidScreen, topbar } from './common'

const S = KID_COPY.songs

export function songTitle(name: string, n: number): string {
  return name || fill(S.unnamed, { n })
}

export const songsScreen: Screen = (root) => {
  const status = h('p', { class: 'note', role: 'status' })
  const list = h('div', { class: 'song-list' })
  const draw = () => {
    const songs = songList(save())
    list.replaceChildren(
      ...songs.map((s, i) => {
        const title = songTitle(s.name, i + 1)
        const about = s.sections === 0 ? S.notSetUp : s.sections === 1 ? S.sectionOne : fill(S.sections, { n: s.sections })
        return h(
          'section',
          { class: `song-row card${s.current ? ' is-current' : ''}`, 'data-song': s.id },
          h('p', { class: 'song-row__name' }, title),
          h('p', { class: 'note' }, about),
          s.current
            ? h('p', { class: 'song-row__current' }, S.working)
            : button(
                S.pick,
                () => {
                  update((d) => pickSong(d, s.id))
                  status.textContent = fill(S.picked, { song: title })
                  draw()
                },
                { variant: 'primary', class: 'btn--big', label: fill(S.pickLabel, { song: title }) },
              ),
        )
      }),
    )
  }
  draw()
  kidScreen(root, 'songs', topbar(), h('h1', null, S.title), h('p', null, S.intro), status, list, h('p', { class: 'note' }, S.addHint))
}
