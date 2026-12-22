/**
 * Moves (version 1.9): skills for any song, in four groups. A move shows its steps beside a video she
 * can slow down and loop; "I did it" ticks it, and the tick can come off again. Nothing here needs a
 * song, and nothing in her plan waits for it.
 */
import { go, save, update } from '../../app/ctx'
import type { Screen } from '../../app/router'
import { KID_COPY } from '../../content/kid'
import { MOVES, MOVE_GROUPS, moveVideo } from '../../content/moves'
import { isMoveDone, tickMove } from '../../model/moves'
import { button } from '../../ui/components'
import { h } from '../../ui/dom'
import { youTubeIn } from '../../ui/video'
import { videoControls } from '../../ui/video-controls'
import { kidScreen, topbar } from './common'

const M = KID_COPY.moves

export const movesScreen: Screen = (root) => {
  const card = (m: (typeof MOVES)[number]) => {
    const done = isMoveDone(save(), m.id)
    const b = button([h('span', { class: 'move-card__title' }, m.title), done ? h('span', { class: 'lesson-card__done', role: 'img', 'aria-label': M.done }, '✓') : null], () => go(`/move/${m.id}`), { class: `move-card${done ? ' is-done' : ''}` })
    b.setAttribute('data-move', m.id)
    return b
  }
  kidScreen(
    root,
    'moves',
    topbar(),
    h('h1', null, M.title),
    h('p', { class: 'note' }, M.intro),
    ...MOVE_GROUPS.map((g) => h('section', { class: 'move-group' }, h('h2', null, g.title), h('p', { class: 'note' }, g.about), h('div', { class: 'move-cards' }, ...MOVES.filter((m) => m.group === g.id).map(card)))),
  )
}

export const moveScreen: Screen = (root, { params }) => {
  const move = MOVES.find((x) => x.id === params.id)
  if (!move) {
    go('/moves')
    return
  }
  const videoBox = h('div', { class: 'player-area lesson-video' })
  const row = h('div', { class: 'row' })
  const draw = () => {
    const done = isMoveDone(save(), move.id)
    row.replaceChildren(
      done
        ? button(M.untick, () => tick(false), { variant: 'quiet' })
        : button(M.didIt, () => tick(true), { variant: 'primary', class: 'btn--huge' }),
    )
  }
  const tick = (on: boolean) => {
    update((d) => tickMove(d, move.id, on))
    if (on) go('/moves')
    else draw()
  }
  draw()
  kidScreen(
    root,
    'move',
    topbar(button(M.title, () => go('/moves'))),
    h('h1', null, move.title),
    h(
      'div',
      { class: 'lesson-layout' },
      h('div', { class: 'lesson-script' }, h('p', null, move.what), h('ol', { class: 'move-steps' }, ...move.steps.map((s) => h('li', null, s))), h('p', { class: 'card try-it' }, move.tryIt), h('p', { class: 'teachers-first' }, move.teachersFirst)),
      h('div', { class: 'lesson-side' }, videoBox, row),
    ),
  )
  const video = moveVideo(move.id, save())
  const player = youTubeIn(videoBox, video.youtubeId, undefined, video.start)
  const ctl = videoControls(player)
  videoBox.after(ctl.el)
  return () => {
    ctl.destroy()
    player.destroy()
  }
}
