/**
 * Step 2 of singing a part (version 1.18): her own loops, over her music.
 *  - My loops: the ones she has saved, then making a new one. She taps the first and the last line she wants,
 *    hears it, moves either end if it is a little out, and saves it; it is named for her. A part with no lines
 *    (or no place in the song yet) has Loop start and Loop end instead, as the practice room does.
 *  - One loop: the count-in, her music plays it with the microphone on, and she hears herself straight after.
 *    Those goes are never kept, so they push nothing out of My clips; and nothing is said about how it went.
 */
import { go, save, update } from '../../app/ctx'
import type { Screen } from '../../app/router'
import { KID_COPY } from '../../content/kid'
import { soundIsFor } from '../../media/ears'
import { RangePlayer, type Player } from '../../media/player'
import { soundPlayer, type SoundPlayer } from '../../media/sound-player'
import { hearBackSoon } from '../../media/studio'
import { cleanPartName, defaultPartName, nudgeLoop } from '../../model/room'
import { linesIn, loopName, loopOfLines, loopsFor, musicSource, nextLoop, whenSung } from '../../model/sing-loops'
import { activeLine, lineStarts } from '../../model/sync'
import { playRange, spanOf } from '../../model/timing'
import type { MyPart, SaveData, Section } from '../../storage/schema'
import { readSingLate, writeSingLate } from '../../storage/sing-late'
import { button } from '../../ui/components'
import { fill, h } from '../../ui/dom'
import { bigVideo } from '../../ui/big-video'
import { LoopButtons, type Loop } from '../../ui/loop'
import { trackSource } from '../../ui/video'
import { kidScreen } from './common'
import { singStage, type Sang } from './sing-stage'
import { singTop, stepBar } from './sing-steps'

const S = KID_COPY.sing
const R = KID_COPY.room
const V = KID_COPY.video

const hasMusic = (d: SaveData) => !!d.track.mediaId || !!d.track.standInYoutubeId
/** When each of her lines starts on her music, or null when nobody has said where the part is. */
const startsOf = (section: Section) => (section.lines.length ? lineStarts(section.lines.map((l) => l.time), spanOf(section.track)) : null)

// ---- My loops ------------------------------------------------------------------------------------

export const singLoopsScreen: Screen = (root, { params }) => {
  const section = save().sections.find((s) => s.id === params.section)
  if (!section) return go('/sing')
  const el = kidScreen(root, 'sing-loops', singTop(), h('h1', null, section.name), stepBar(section, 'loops'))
  if (!hasMusic(save())) return void el.append(h('p', { class: 'note' }, S.needsMusic))

  let maker: { el: HTMLElement; destroy(): void } | null = null
  const list = h('section', { class: 'stack sing-loops' })
  const make = h('section', { class: 'stack sing-make' })
  el.append(list, make)

  const startMaking = () => {
    maker ??= loopMaker(section, (id) => go(`/sing/${section.id}/loop/${id}`))
    make.replaceChildren(h('h2', null, S.newLoop), maker.el)
  }

  const draw = () => {
    const loops = loopsFor(save(), section)
    list.hidden = !loops.length
    list.replaceChildren(h('h2', null, S.stepLoops), h('ul', { class: 'sing-loops__list' }, ...loops.map(row)))
    if (maker) return
    if (loops.length) make.replaceChildren(h('div', { class: 'row' }, button(S.newLoop, startMaking, { class: 'btn--big' })))
    else startMaking()
  }

  const starts = startsOf(section)
  function row(p: MyPart): HTMLElement {
    const words = section!.lines[linesIn(starts, p)[0]]?.lyric
    const del = button(R.delete, () => {
      if (!del.classList.contains('is-armed')) {
        del.classList.add('is-armed')
        del.textContent = R.deleteSure
        del.setAttribute('aria-label', R.deleteSure)
        return
      }
      update((d) => {
        d.parts = d.parts.filter((x) => x.id !== p.id)
      })
      draw()
    }, { variant: 'quiet', label: fill(R.deleteLabel, { part: p.name }) })
    return h(
      'li',
      { class: 'sing-loop-row card' },
      h('div', { class: 'sing-loop-row__what' }, h('p', { class: 'sing-loop-row__name' }, p.name), words ? h('p', { class: 'note' }, words) : null),
      h('div', { class: 'row' }, button(S.singLoop, () => go(`/sing/${section!.id}/loop/${p.id}`), { variant: 'primary', label: fill(S.singLoopLabel, { loop: p.name }) }), del),
    )
  }

  draw()
  return () => maker?.destroy()
}

/** Making a loop. One line over the buttons always says the next thing to do. */
function loopMaker(section: Section, made: (id: string) => void): { el: HTMLElement; destroy(): void } {
  const d = save()
  const place = spanOf(section.track)
  const starts = startsOf(section)
  let first: number | null = null
  let last: number | null = null
  let loop: Loop | null = null
  let player: Player | null = null
  let range: RangePlayer | null = null
  let hearing = false
  let gone = false

  const area = h('div', { class: 'player-area' })
  const now = h('p', { class: 'sing-now', role: 'status' })
  // Room for the longest of what it says, whatever the letters: no line may move under her finger.
  const says = h('div', { class: 'loop-says' }, now, ...(starts ? [S.pickFirst, S.pickLast, S.picked] : []).map((t) => h('p', { class: 'loop-says__room is-room', 'aria-hidden': 'true' }, t)))
  const row = h('div', { class: 'row sing-row' })
  const nudges = h('div', { class: 'row sing-nudges' })
  const lines = starts ? section.lines.map((l, i) => button(l.lyric, () => pick(i), { class: `loop-line${l.lang === 'ko' ? ' is-ko' : ''}` })) : []
  const byHand = starts
    ? null
    : new LoopButtons(
        () => player?.time() ?? 0,
        (l, why) => {
          if (why === 'made') hush()
          loop = l
          draw()
        },
      )
  const el = h(
    'div',
    { class: `stage${starts ? ' has-side loop-pick' : ''}` },
    h('div', { class: 'player-col' }, area, h('div', { class: 'sing-ctl' }, says, row, byHand?.el ?? null), starts ? nudges : null),
    starts ? h('div', { class: 'side loop-lines' }, ...lines) : null,
  )

  const hush = () => {
    range?.pause()
    hearing = false
  }
  function pick(i: number): void {
    hush()
    // A third tap begins again: whatever she taps, she is never stuck.
    if (first == null || last != null) [first, last, loop] = [i, null, null]
    else {
      last = i
      loop = loopOfLines(starts!, place!.end, first, last)
    }
    draw()
    // A long verse may have taken the buttons off the top of the screen: what to do next comes to her.
    if (loop) says.parentElement!.scrollIntoView({ block: 'nearest' })
  }
  /** Her loop from just before its start, or (making one by hand) her music from where the part begins. */
  function play(): void {
    if (!range) return
    if (hearing) {
      hush()
      return draw()
    }
    const { from, to } = loop ? whenSung(loop) : { from: place ? playRange(place).from : 0, to: Infinity }
    range.from = from
    range.to = to
    hearing = true
    void range.playFromTop()
    draw()
  }

  function draw(): void {
    now.textContent = loop ? S.picked : !starts ? S.byHand : first == null ? S.pickFirst : S.pickLast
    const [a, b] = [Math.min(first ?? -1, last ?? first ?? -1), Math.max(first ?? -1, last ?? first ?? -1)]
    lines.forEach((l, i) => l.setAttribute('aria-pressed', first != null && i >= a && i <= b ? 'true' : 'false'))
    // Making one by hand, she plays her music to find it; otherwise this is only ever for hearing her loop.
    const finding = !starts && !loop
    const [name, stop] = finding ? [KID_COPY.practice.play, KID_COPY.practice.pause] : [S.hear, S.stop]
    const hear = button(hearing ? stop : name, play, { variant: finding ? 'primary' : undefined, class: 'btn--big', disabled: !range })
    // With her lines as the buttons, what she can't use yet only leaves its place empty. By hand there is nothing to keep still.
    const put = (el: HTMLElement, ready: boolean) => (el.classList.toggle('is-room', !ready), ready || starts ? [el] : [])
    row.replaceChildren(
      ...put(hear, !!loop || !starts),
      ...put(button(S.saveLoop, keep, { variant: 'primary', class: 'btn--big' }), !!loop),
      ...put(button(S.pickAgain, again, { variant: 'quiet' }), first != null),
    )
    // By hand, the arrows are on Loop start and Loop end themselves.
    const end = (name: string, which: 'from' | 'to', labels: [string, string]) =>
      h('div', { class: 'loop-end' }, h('span', { class: 'note' }, name), ...([-1, 1] as const).map((way, i) => button(way < 0 ? '◀' : '▶', () => move(which, way), { variant: 'quiet', class: 'nudge', label: labels[i] })))
    nudges.classList.toggle('is-room', !loop)
    nudges.replaceChildren(h('p', { class: 'note' }, S.nudgeHow), end(V.loopStart, 'from', [V.startEarlier, V.startLater]), end(V.loopEnd, 'to', [V.endEarlier, V.endLater]))
  }

  function move(which: 'from' | 'to', way: -1 | 1): void {
    if (!loop) return
    hush()
    loop = nudgeLoop(loop, which, way)
    draw()
  }
  function again(): void {
    hush()
    first = last = loop = null
    draw()
  }

  function keep(): void {
    if (!loop) return
    hush()
    const hers = first != null && last != null ? Array.from({ length: Math.abs(last - first) + 1 }, (_, i) => Math.min(first!, last!) + i) : []
    const name = loopName(section.name, hers) ?? cleanPartName(defaultPartName(loopsFor(save(), section), fill(S.loopOwn, { section: section.name })), S.stepLoops)
    // The same lines again are the same loop, with its ends where she has just put them.
    const same = loopsFor(save(), section).find((p) => p.name === name)
    const id = same?.id ?? `part-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
    const { from, to } = loop
    update((s) => {
      const p = s.parts.find((x) => x.id === id)
      if (p) Object.assign(p, { from, to })
      else s.parts.push({ id, name, source: musicSource(s), from, to, done: [], createdAt: new Date().toISOString() })
    })
    made(id)
  }

  draw()
  void (async () => {
    const src = await trackSource(area, d, undefined, 'full')
    if (gone) return src?.player.destroy()
    if (!src) return void now.replaceChildren(S.needsMusic)
    player = src.player
    range = new RangePlayer(player, 0, Infinity, 1)
    range.onStop = () => {
      hearing = false
      draw()
    }
    range.onTick = (t) => {
      // Nothing lights up while an ad is on or the video loads.
      const at = starts && loop && src.player.playing() ? activeLine(starts, t, 1) : -1
      lines.forEach((l, i) => l.classList.toggle('is-active', i === at && hearing))
    }
    draw()
  })()

  return {
    el,
    destroy: () => {
      gone = true
      range?.destroy()
      player?.destroy()
    },
  }
}

// ---- One loop ------------------------------------------------------------------------------------

export const singLoopScreen: Screen = (root, { params }) => {
  const d = save()
  const section = d.sections.find((s) => s.id === params.section)
  if (!section) return go('/sing')
  const p = loopsFor(d, section).find((x) => x.id === params.id)
  if (!p) return go(`/sing/${section.id}/loops`)
  const next = nextLoop(loopsFor(d, section), p.id)
  const big = bigVideo()
  const el = kidScreen(
    root,
    'sing-loop',
    singTop(big.el),
    h('h1', null, section.name),
    stepBar(section, 'loops'),
    h('div', { class: 'row sing-loop__head' }, h('h2', { class: 'sing-loop__name' }, p.name), next ? button(S.nextLoop, () => go(`/sing/${section.id}/loop/${next.id}`)) : null),
  )

  const { from, to } = whenSung(p)
  const starts = startsOf(section)
  const mine = linesIn(starts, p)
  const after = h('p', { class: 'note' }, S.notKept)
  after.hidden = true
  let hers: SoundPlayer | null = null
  let stopMixing = (): void => undefined
  let frame = 0

  /** Her voice with the music, or by itself from where the music began when it was a video. */
  async function heard(x: Sang): Promise<readonly Float32Array[]> {
    const began = Math.round(x.sung.musicAt * x.rate)
    const { quiet, lead, musicAt } = x.sung
    const job = hearBackSoon({ take: x.samples, rate: x.rate, music: x.music?.channels ?? null, musicAt, late: readSingLate(), nudge: 0, quiet, lead, studio: false })
    stopMixing = job.stop
    try {
      const out = await job.done
      if (out.by === 'heard' && readSingLate() === null) writeSingLate(out.late)
      return x.music ? out.channels : out.channels.map((c) => c.subarray(began))
    } catch (err) {
      console.warn('[solostudio] her loop was not mixed', err)
      return [x.samples.subarray(began)]
    }
  }

  const again = () =>
    button(S.again, () => {
      quiet()
      after.hidden = true
      stage.record()
    }, { variant: 'primary', class: 'btn--huge' })
  const quiet = () => {
    cancelAnimationFrame(frame)
    hers?.destroy()
    hers = null
  }
  function play(sound: readonly Float32Array[], rate: number): void {
    quiet()
    const ended = () => {
      cancelAnimationFrame(frame)
      stage.show(S.goOn, again(), button(S.hearBack, () => play(sound, rate), { class: 'btn--huge' }))
    }
    hers = soundPlayer(sound, rate, ended)
    if (!hers) return ended()
    // Playing only: at full strength, and heard even with the iPad on silent.
    soundIsFor('playback')
    hers.play()
    const follow = () => {
      if (hers) stage.follow(from + hers.at())
      frame = requestAnimationFrame(follow)
    }
    follow()
    stage.show(S.hereYouAre, again(), button(S.pause, () => (hers?.pause(), ended()), { class: 'btn--huge' }))
  }

  const stage = singStage({
    from,
    to,
    sings: p.from,
    lines: mine.map((i) => section.lines[i]),
    starts: starts && mine.map((i) => starts[i]),
    end: p.to,
    how: mine.length ? S.loopHow : S.loopHowNoLines,
    note: to < p.to ? S.longPart : undefined,
    sang: async (x, signal) => {
      stage.show(S.mixing)
      const sound = await heard(x)
      if (signal.aborted) return
      after.hidden = false
      play(sound, x.rate)
    },
  })
  big.of(stage.el)
  el.append(stage.el, after)

  return () => {
    big.destroy()
    stage.destroy()
    stopMixing()
    quiet()
    soundIsFor('auto')
  }
}
