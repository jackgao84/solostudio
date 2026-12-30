/**
 * Record it all (version 1.16; the last step of singing a part since 1.18): her whole part over her music, kept
 * in My clips. The recording itself is in sing-stage.ts.
 */
import { go, save } from '../../app/ctx'
import type { Screen } from '../../app/router'
import { KID_COPY } from '../../content/kid'
import { keepTake } from '../../media/take-store'
import { LONGEST } from '../../model/sing-loops'
import { lineStarts } from '../../model/sync'
import { playRange, spanOf } from '../../model/timing'
import { bigVideo } from '../../ui/big-video'
import { h } from '../../ui/dom'
import { kidScreen } from './common'
import { singStage } from './sing-stage'
import { singTop, stepBar } from './sing-steps'

const S = KID_COPY.sing
/** Told once on the page she records with, after an older recording made room. */
let madeRoom: string | null = null
export const takeNotice = (): string | null => {
  const was = madeRoom
  madeRoom = null
  return was
}

export const singRecordScreen: Screen = (root, { params }) => {
  const d = save()
  const section = d.sections.find((s) => s.id === params.section)
  if (!section) return go('/sing')
  const big = bigVideo()
  const el = kidScreen(root, 'sing-record', singTop(big.el), h('h1', null, section.name), stepBar(section, 'all'))
  const span = spanOf(section.track)
  if (!d.track.mediaId && !d.track.standInYoutubeId) return void el.append(h('p', { class: 'note' }, S.needsMusic))
  if (!span) return void el.append(h('p', { class: 'note' }, S.needsPlace))

  const range = playRange(span)
  const stage = singStage({
    from: range.from,
    to: Math.min(range.to, range.from + LONGEST),
    sings: span.start,
    lines: section.lines,
    starts: lineStarts(section.lines.map((l) => l.time), span),
    end: span.end,
    how: S.recordHow,
    note: range.to - range.from > LONGEST ? S.longPart : undefined,
    sang: async ({ samples, rate, sung }, signal) => {
      const kept = await keepTake(samples, rate, section.id, sung)
      if (signal.aborted) return
      madeRoom = kept.deleted ? section.name : null
      go(`/sing/back/${kept.id}`)
    },
  })
  big.of(stage.el)
  el.append(stage.el)
  return () => {
    big.destroy()
    stage.destroy()
  }
}
