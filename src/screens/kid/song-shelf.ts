/**
 * Her songs, first thing on home (version 1.17). A big tile a song: tapping one switches to it on the
 * spot. Under them, the parts of the song she is on, each with its stage lights and one tap from
 * practising. A grown-up adds a song from here with a press and hold.
 */
import { go, save, unlockGrownups, update } from '../../app/ctx'
import { GATE_HOLD_MS } from '../../app/gate'
import { KID_COPY } from '../../content/kid'
import { followAlongParts } from '../../model/path'
import { pickSong, songList, type SongEntry } from '../../model/songs'
import { stageRigs } from '../../model/stage'
import { PART_SPEEDS } from '../../storage/schema'
import { button, holdButton } from '../../ui/components'
import { fill, h, type Child } from '../../ui/dom'
import { icon } from '../../ui/icons'
import { songTitle } from './songs'

const S = KID_COPY.songs

/** More songs than this and the rest are on My songs, so practising stays on the first screen. */
export const SHELF_SONGS = 4

/** The songs on the shelf, in their usual order: the first few, the one she is on always among them. */
function onShelf(all: (SongEntry & { n: number })[]): (SongEntry & { n: number })[] {
  if (all.length <= SHELF_SONGS) return all
  const first = all.slice(0, SHELF_SONGS)
  return first.some((s) => s.current) ? first : [...first.slice(0, -1), all.find((s) => s.current)!]
}

/** `today`: for her stage lights. `picked`: called once another song is the one she is on. */
export function songShelf(today: string, picked: () => void): HTMLElement {
  const all = songList(save()).map((s, i) => ({ ...s, n: i + 1 }))
  const tiles = onShelf(all).map((s) => {
    const words: Child[] = [icon('notes'), h('span', { class: 'song-tile__words' }, h('span', { class: 'song-tile__name' }, songTitle(s.name, s.n)), h('span', { class: 'song-tile__how' }, s.current ? S.current : S.tapToPick))]
    if (s.current) return h('div', { class: 'song-tile is-current', 'data-song': s.id, 'aria-current': 'true', tabindex: '-1' }, words)
    const b = button(words, () => {
      update((d) => pickSong(d, s.id))
      picked()
    }, { class: 'song-tile' })
    b.setAttribute('data-song', s.id)
    return b
  })
  const more = all.length > SHELF_SONGS ? button(fill(S.all, { n: all.length }), () => go('/songs'), { variant: 'quiet', class: 'song-all' }) : null
  const add = holdButton(S.add, GATE_HOLD_MS, () => {
    unlockGrownups()
    go('/grownups/new-song')
  }, 'song-add')
  add.querySelector('.hold__label')!.append(h('span', { class: 'song-add__how' }, S.addHow))
  return h('section', { class: 'home-songs' }, h('h2', null, S.home), h('div', { class: 'song-tiles' }, ...tiles, more, add), partsRow(today))
}

function partsRow(today: string): HTMLElement {
  const d = save()
  const part = (id: string, name: string, lights: { ladder: string; on: boolean }[], path: string) => {
    const b = button([h('span', { class: 'song-part__name' }, name), h('span', { class: 'song-part__lights', 'aria-hidden': 'true' }, ...lights.map((l) => h('span', { class: `lamp lamp--${l.ladder}${l.on ? ' is-on' : ''}` })))], () => go(path), { class: 'song-part' })
    b.setAttribute('data-part', id)
    return b
  }
  const parts = d.sections.length
    ? stageRigs(d, today).rigs.map((r) => part(r.sectionId, r.name, r.lights, `/section/${r.sectionId}`))
    : followAlongParts(d).map((p) => part(p.id, p.name, PART_SPEEDS.map((sp) => ({ ladder: 'dance', on: p.done.includes(sp) })), `/room?part=${encodeURIComponent(p.id)}`))
  if (parts.length) return h('div', { class: 'song-pick', role: 'group', 'aria-labelledby': 'song-pick' }, h('p', { class: 'note', id: 'song-pick' }, S.pickPart), h('div', { class: 'song-parts' }, ...parts))
  // Nothing set up yet: she can still practise with any of the videos.
  return h('div', { class: 'song-pick song-pick--none' }, h('p', { class: 'note' }, S.notSetUp), button(S.withVideo, () => go('/room'), { class: 'song-video' }))
}
