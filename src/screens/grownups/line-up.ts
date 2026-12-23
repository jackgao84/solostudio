/**
 * Lining the words up with the music (version 1.11): everything is marked already, so one tap as the
 * first words start moves it all to fit. Shared by setup and, since 1.12, the New song page, which can
 * then play a section or two on the spot to check. The video itself is never moved on the page (that
 * would load it again), so only the controls are made here.
 */
import { save, sectionsInOrder, update } from '../../app/ctx'
import type { Player } from '../../media/player'
import { firstLine, lineUp } from '../../model/setup'
import { tapToMediaTime } from '../../model/timing'
import { button } from '../../ui/components'
import { h } from '../../ui/dom'
import { savedNote } from './common'
import { playWhenReady } from './tapper'

export interface Controls {
  el: HTMLElement
  destroy(): void
}

/** Play, and one big tap as the first words start. `done` gets what to say about it. */
export function lineUpControls(player: Player, done: (said: string) => void): Controls {
  const first = firstLine(save())!
  const finish = (at: number | null) => {
    update((d) => {
      if (at == null) delete d.wizard.lineUp
      else lineUp(d, at, save().track.duration ?? player.duration())
    })
    const by = at == null ? 0 : Math.round((at - first.at) * 10) / 10
    done(at == null ? 'Kept as they are.' : `Lined up${by ? `: every section moved ${Math.abs(by)} seconds ${by > 0 ? 'later' : 'earlier'}` : ''}.`)
  }
  const play = button('Play the music', () => (player.playing() ? player.pause() : player.play()), { variant: 'primary' })
  playWhenReady(play, player)
  // Only while the song itself is playing: before that, or during a YouTube advert, a tap would move everything wrongly.
  const now = button('The words start now', () => player.playing() && finish(tapToMediaTime(player.time(), player.rate())), { class: 'tap-big', variant: 'primary', disabled: true })
  const watch = window.setInterval(() => {
    const on = player.playing()
    now.disabled = !on
    play.textContent = on ? 'Pause' : 'Play the music'
  }, 100)
  const el = h(
    'div',
    { class: 'stack' },
    h('p', null, 'Play the music and tap once, right when this would start:'),
    h('p', { class: 'line-up__first' }, first.text),
    h('div', { class: 'row tap-starts' }, play, now, button('Keep them as they are', () => finish(null), { variant: 'quiet' })),
    save().track.mediaId ? null : h('p', { class: 'note' }, 'If an advert plays first, wait for the song.'),
  )
  return { el, destroy: () => window.clearInterval(watch) }
}

/** After the tap (1.12): hear an early section and the last one, where a different cut would show. */
export function linedUpControls(player: Player, said: string, opts: { again: () => void; fineTune: () => void }): Controls {
  const marked = sectionsInOrder().filter((s) => s.track.start != null && s.lines.length)
  const early = marked.find((s) => /^chorus/i.test(s.name)) ?? marked[1] ?? marked[0]
  const last = marked.at(-1)
  const hear = [early, last !== early ? last : undefined].flatMap((s) =>
    s
      ? [
          button(`Hear the ${s.name}`, () => {
            player.seek(Math.max(0, save().sections.find((x) => x.id === s.id)!.track.start! - 1))
            player.play()
          }),
        ]
      : [],
  )
  const stop = button('Stop', () => player.pause(), { variant: 'quiet', disabled: true })
  const watch = window.setInterval(() => (stop.disabled = !player.playing()), 100)
  const el = h(
    'div',
    { class: 'stack' },
    savedNote(said),
    h('p', { class: 'note' }, 'Each of these should start a second before its words. If only the last one is out, the video is a different version of the song: change it below.'),
    h('div', { class: 'row' }, ...hear, stop),
    h('div', { class: 'row' }, button('Do it again', opts.again, { variant: 'quiet' }), button('Fine-tune each section', opts.fineTune, { variant: 'quiet' })),
  )
  return { el, destroy: () => window.clearInterval(watch) }
}
