/**
 * Learn a tune (version 1.16; behind More since 1.20): copying short tunes, which needs nothing set up, and the tunes
 * a grown-up has kept for her own lines, one line at a time. Singing with her music is on one page: sing-song.ts.
 */
import { go, save, sectionsInOrder } from '../../app/ctx'
import { me } from '../../app/profiles'
import type { Screen } from '../../app/router'
import { KID_COPY } from '../../content/kid'
import { copyTune, HOME, nextHome, TUNES } from '../../model/copy-tune'
import { usesVoice, routineIn } from '../../model/routine-type'
import { inHerOctave, tuned } from '../../model/tunes-kept'
import { button } from '../../ui/components'
import { h } from '../../ui/dom'
import { kidScreen, topbar } from './common'
import { singSongScreen } from './sing-song'
import { singTop } from './sing-top'
import { singTurns } from './sing-turns'

const S = KID_COPY.sing
const back = () => button(S.learnTune, () => go('/sing'))

export const singScreen: Screen = (root) => {
  if (!usesVoice(routineIn(save()))) return go('/today')
  const parts = sectionsInOrder().filter((s) => tuned(s).length)
  kidScreen(
    root,
    'sing',
    topbar(),
    h('h1', null, S.learnTune),
    h('section', { class: 'card stack' }, h('h2', null, S.copyTune), h('p', null, S.copyHow), h('div', { class: 'row' }, button(S.copyStart, () => go('/sing/copy'), { variant: 'primary', class: 'btn--big' }))),
    parts.length ? h('section', { class: 'card stack' }, h('h2', null, S.yourSong), h('p', null, S.partsHow), h('div', { class: 'row sing-parts' }, ...parts.map((s) => button(s.name, () => go(`/sing/${s.id}`), { class: 'btn--big' })))) : null,
  )
}

/** Where her voice sat last time, so the next tunes start there: for this visit to the app only, never kept. */
const homes = new Map<string, number>()

export const singCopyScreen: Screen = (root) => {
  const el = kidScreen(root, 'sing-copy', topbar(back()), h('h1', null, S.copyTune))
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
  const lines = section ? tuned(section) : []
  if (!section || !lines.length) return singSongScreen(root, ctx)
  const record = () => go(`/sing/${section.id}/record`)
  // Only when there is something to sing it with.
  const music = !!save().track.mediaId || !!save().track.standInYoutubeId
  const el = kidScreen(root, 'sing-lines', singTop(back()), h('h1', null, section.name), h('p', { class: 'note' }, S.lineHow))
  return singTurns(el, {
    total: lines.length,
    item: (n) => ({ notes: inHerOctave(lines[n].tune!.notes), line: lines[n] }),
    heard: () => undefined,
    count: KID_COPY.quiz.lineOf,
    end: music ? { words: S.lastLine, go: { name: S.record, to: record } } : { words: S.lastLineOnly, go: null },
  })
}

/** A page of the 1.18 steps, from a bookmark or an open tab: that part, on the one page. */
export const singOldScreen: Screen = (_root, { params }) => void window.location.replace(`#/sing/${params.section}/record`)
