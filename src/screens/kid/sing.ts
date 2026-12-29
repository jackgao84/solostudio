/**
 * Sing (version 1.16): copying short tunes, which needs nothing set up, and the parts of her song. A part opens
 * on the first of its steps (version 1.18): learning the tune line by line when a grown-up has kept one for it,
 * and singing along when not.
 */
import { go, save, sectionsInOrder } from '../../app/ctx'
import { me } from '../../app/profiles'
import type { Screen } from '../../app/router'
import { KID_COPY } from '../../content/kid'
import { copyTune, HOME, nextHome, TUNES } from '../../model/copy-tune'
import { usesVoice, routineIn } from '../../model/routine-type'
import { singSteps } from '../../model/sing-loops'
import { spanOf } from '../../model/timing'
import { inHerOctave, tuned } from '../../model/tunes-kept'
import { button } from '../../ui/components'
import { h } from '../../ui/dom'
import { kidScreen, topbar } from './common'
import { singRecordScreen } from './sing-record'
import { singTop, stepBar } from './sing-steps'
import { singTurns } from './sing-turns'

const S = KID_COPY.sing
const backToSing = () => topbar(button(S.title, () => go('/sing')))

export const singScreen: Screen = (root) => {
  if (!usesVoice(routineIn(save()))) return go('/today')
  const parts = sectionsInOrder()
  kidScreen(
    root,
    'sing',
    topbar(),
    h('h1', null, S.title),
    h('section', { class: 'card stack' }, h('h2', null, S.copyTune), h('p', null, S.copyHow), h('div', { class: 'row' }, button(S.copyStart, () => go('/sing/copy'), { variant: 'primary', class: 'btn--big' }))),
    h(
      'section',
      { class: 'card stack' },
      h('h2', null, S.yourSong),
      parts.length ? h('p', null, S.partsHow) : null,
      parts.length ? h('div', { class: 'row sing-parts' }, ...parts.map((s) => button(s.name, () => go(singSteps(s)[0].to), { class: 'btn--big' }))) : h('p', { class: 'note' }, S.noParts),
    ),
  )
}

/** Where her voice sat last time, so the next tunes start there: for this visit to the app only, never kept. */
const homes = new Map<string, number>()

export const singCopyScreen: Screen = (root) => {
  const el = kidScreen(root, 'sing-copy', backToSing(), h('h1', null, S.copyTune))
  const who = me().id
  let home = homes.get(who) ?? HOME
  return singTurns(el, {
    total: TUNES,
    item: (n) => ({ notes: copyTune(n, home, Math.random), line: null }),
    heard: (all) => homes.set(who, (home = nextHome(home, all))),
    count: S.tuneOf,
    end: { words: S.lastTune, go: null },
  })
}

export const singPartScreen: Screen = (root, ctx) => {
  const section = save().sections.find((s) => s.id === ctx.params.section)
  if (!section) return go('/sing')
  const lines = tuned(section)
  if (!lines.length) return singRecordScreen(root, ctx)
  const record = () => go(`/sing/${section.id}/record`)
  // Only when there is something to sing it with.
  const music = (!!save().track.mediaId || !!save().track.standInYoutubeId) && !!spanOf(section.track)
  const el = kidScreen(root, 'sing-lines', singTop(), h('h1', null, section.name), stepBar(section, 'tune'), h('p', { class: 'note' }, S.lineHow))
  return singTurns(el, {
    total: lines.length,
    item: (n) => ({ notes: inHerOctave(lines[n].tune!.notes), line: lines[n] }),
    heard: () => undefined,
    count: KID_COPY.quiz.lineOf,
    end: music ? { words: S.lastLine, go: { name: S.record, to: record } } : { words: S.lastLineOnly, go: null },
  })
}
