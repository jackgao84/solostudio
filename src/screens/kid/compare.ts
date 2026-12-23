/**
 * Her video in time with the demo (version 1.14): the two side by side at the same moment of the song,
 * at any speed, with her own loop. The app knows where each is in the song by its sound, its marks, or
 * having started the music itself; when it doesn't, one tap on the same move in both matches them, and
 * that is kept. Nothing here says how well she did: she picks one thing that went well and one to work on.
 */
import { go, save, sectionById, update } from '../../app/ctx'
import type { Screen } from '../../app/router'
import { KID_COPY } from '../../content/kid'
import { hear, hearDemo, onDemo, onTrack } from '../../media/hear-song'
import { localVideoPlayer, setMirrored } from '../../media/local-video'
import { pairPlayer, type PairPlayer } from '../../media/pair-player'
import type { Player } from '../../media/player'
import { clipFromPair, clipLine, demoChoices, demoKey, demoLine, lineFromPair, pairOf, sharedPart, trackKey, type Pair } from '../../model/in-time'
import { videoName } from '../../model/room'
import { spanOf } from '../../model/timing'
import { media, type MediaMeta } from '../../storage/media'
import type { Reference } from '../../storage/schema'
import { button, chips, toggle } from '../../ui/components'
import { h } from '../../ui/dom'
import { reflectView } from '../../ui/reflect'
import { referencePlayer } from '../../ui/video'
import { videoControls } from '../../ui/video-controls'
import { kidScreen, topbar } from './common'

const T = KID_COPY.inTime
/** One nudge moves her video this much (seconds). */
const NUDGE_S = 0.1

export const compareScreen: Screen = (root, { params }) => {
  const id = params.clip
  const title = h('h1', null, T.title)
  const demoTitle = h('h2', { class: 'pane-title' })
  const demoBox = h('div', { class: 'ref-pane' })
  const demoPane = h('div', { class: 'demo-pane' }, demoTitle, demoBox)
  const myBox = h('div')
  const myPane = h('div', { class: 'my-pane' }, h('h2', { class: 'pane-title' }, T.you), myBox)
  const panes = h('div', { class: 'side-by-side' }, demoPane, myPane)
  const pick = h('div')
  const status = h('p', { class: 'note compare-status', role: 'status' })
  const controls = h('div', { class: 'stack' })
  const after = h('div')
  kidScreen(root, 'compare', topbar(button(KID_COPY.clips.title, () => go('/clips'), { variant: 'quiet' })), title, pick, panes, status, controls, after)

  let gone = false
  let clip: MediaMeta | null = null
  let mine: Player | null = null
  let demo: Player | null = null
  let ref: Reference | null = null
  let pair: PairPlayer | null = null
  let stopControls: (() => void) | null = null
  /** Which demo is being looked at: an answer about an earlier one is dropped. */
  let turn = 0

  const say = (words: string) => {
    status.textContent = words
    status.hidden = !words
  }
  const clearControls = () => {
    stopControls?.()
    stopControls = null
    pair?.destroy()
    pair = null
    controls.replaceChildren()
  }
  const note = async (change: Partial<Pick<MediaMeta, 'lined' | 'pairs' | 'thought'>>) => {
    if (!clip) return
    clip = { ...clip, ...change }
    await (await media()).note(clip.id, change)
  }
  const keepPair = (r: Reference, p: Pair) => note({ pairs: { ...clip?.pairs, [demoKey(r)]: p } })

  /** Where her video belongs beside this demo, looking it up first and listening only when it must. */
  async function findPair(r: Reference): Promise<Pair | null> {
    if (!clip) return null
    const kept = clip.pairs?.[demoKey(r)]
    if (kept) return kept
    const section = clip.group === 'run' ? null : clip.group.replace(/^section:/, '')
    const blob = async (mediaId: string) => (await (await media()).get(mediaId))?.blob
    let heard: Awaited<ReturnType<typeof hear>> = null
    if (clip.lined?.track !== trackKey(save()) && save().track.mediaId) {
      say(T.listening)
      const b = await blob(clip.id)
      heard = b ? await hear(b) : null
      const s = section ? sectionById(section) : null
      const line = heard && (await onTrack(save(), heard, s ? spanOf(s.track) : null))
      if (line) await note({ lined: line })
    }
    const where = clipLine(save(), clip)
    let demoWhere = demoLine(save(), r, section)
    if (!demoWhere && r.kind === 'local' && save().track.mediaId) {
      say(T.listening)
      demoWhere = (await hearDemo(save(), r))?.line ?? null
    }
    if (where && demoWhere) return pairOf(demoWhere, where)
    if (r.kind !== 'local' || !r.mediaId) return null
    say(T.listening)
    const a = await blob(r.mediaId)
    const b = heard ? null : await blob(clip.id)
    const [demoHeard, mineHeard] = [a ? await hear(a) : null, heard ?? (b ? await hear(b) : null)]
    const found = demoHeard && mineHeard ? await onDemo(demoHeard, mineHeard) : null
    if (found) await keepPair(r, found)
    return found
  }

  const showControls = (player: Player, more: HTMLElement[]) => {
    const vc = videoControls(player)
    stopControls = vc.destroy
    controls.replaceChildren(vc.el, ...more)
  }

  const flipper = () =>
    toggle(T.flip, !!myBox.querySelector('video.is-mirrored'), (on) => setMirrored(myBox, on))

  function together(r: Reference, p: Pair): boolean {
    if (!demo || !mine) return false
    const part = sharedPart(p, demo.duration(), mine.duration())
    if (!part) return false
    clearControls()
    say('')
    let now = p
    const both = pairPlayer(demo, mine, p, part, { joins: true })
    pair = both
    mine.setMuted(true)
    demo.setMuted(false)
    both.seek(part.from)
    const nudges = h('div', { class: 'row nudge-mine', hidden: true })
    const nudge = (by: number) => {
      const next = { ...now, shift: now.shift + by }
      const where = sharedPart(next, demo?.duration() ?? null, mine?.duration() ?? null)
      if (!where) return
      now = next
      both.setPair(next, where)
      void keepPair(r, next)
      learnDemo(r, next)
    }
    nudges.append(button(T.sooner, () => nudge(NUDGE_S)), button(T.later, () => nudge(-NUDGE_S)), button(T.matchAgain, () => matchUp(r), { variant: 'quiet' }))
    const fix = button(T.notInTime, () => {
      nudges.hidden = !nudges.hidden
    }, { variant: 'quiet' })
    showControls(both, [
      h(
        'div',
        { class: 'row' },
        toggle(T.hearMine, false, (on) => {
          mine?.setMuted(!on)
          demo?.setMuted(on)
        }),
        flipper(),
        fix,
      ),
      nudges,
    ])
    return true
  }

  /** A demo she matched by hand is known from now on, so her next video needs no matching. */
  function learnDemo(r: Reference, p: Pair): void {
    const where = clip && clipLine(save(), clip)
    if (!where) return
    update((d) => {
      const x = d.refs.find((x) => x.id === r.id && demoKey(x) === demoKey(r))
      if (x && (x.lined?.by === 'hand' || !demoLine(d, x, null))) x.lined = lineFromPair(p, where, 'hand')
    })
  }

  /** Match them by one move: Now! on it in the demo, then Now! on it in her video. */
  function matchUp(r: Reference): void {
    if (!demo || !mine) return
    clearControls()
    say('')
    const d = demo
    const m = mine
    let at = 0
    const words = h('p', { class: 'match-up__how' })
    const box = h('section', { class: 'match-up card stack', 'data-step': 'demo' }, h('h2', null, T.matchTitle), words)
    const row = h('div', { class: 'row' })
    box.append(row)
    const step = (player: Player, how: string, onNow: () => void) => {
      words.textContent = how
      const play = button(KID_COPY.practice.play, () => {
        if (player.playing()) player.pause()
        else player.play()
      })
      const now = button(T.now, onNow, { variant: 'primary', class: 'btn--big' })
      const tick = window.setInterval(() => {
        const w = player.playing() ? KID_COPY.practice.pause : KID_COPY.practice.play
        if (play.textContent !== w) play.textContent = w
      }, 150)
      stopControls = () => window.clearInterval(tick)
      row.replaceChildren(play, now)
    }
    m.setMuted(false)
    d.setMuted(false)
    d.setRate(1)
    m.setRate(1)
    m.pause()
    step(d, T.matchDemo, () => {
      at = d.time()
      d.pause()
      stopControls?.()
      box.setAttribute('data-step', 'mine')
      m.seek(0)
      step(m, T.matchMine, () => {
        const t = m.time()
        m.pause()
        const where = clip && clipLine(save(), clip)
        const rate = 1 / (where?.speed ?? 1)
        const p = { shift: t - at * rate, rate }
        void keepPair(r, p)
        learnDemo(r, p)
        const demoWhere = demoLine(save(), r, null)
        if (clip && !where && demoWhere) void note({ lined: clipFromPair(p, demoWhere, 'hand') })
        if (!together(r, p)) matchUp(r)
      })
    })
    controls.replaceChildren(box)
  }

  async function show(r: Reference): Promise<void> {
    const my = ++turn
    clearControls()
    demo?.destroy()
    demoBox.replaceChildren()
    ref = r
    demoTitle.textContent = videoName({ role: r.role, ref: r })
    say(T.listening)
    // Hers the same way round as the demo, so the same arm is on the same side.
    setMirrored(myBox, r.kind === 'local' ? r.mirror : r.alreadyMirrored)
    const d = referencePlayer(demoBox, r)
    demo = d
    const p = await findPair(r)
    await Promise.all([d.ready, mine!.ready]).catch(() => undefined)
    if (gone || my !== turn) return
    if (p && together(r, p)) return
    matchUp(r)
    say(T.notFound)
  }

  void (async () => {
    clip = await (await media()).meta(id)
    if (gone) return
    if (!clip || clip.kind !== 'clip') return go('/clips')
    const section = clip.group === 'run' ? null : sectionById(clip.group.replace(/^section:/, ''))
    title.textContent = section?.name ?? KID_COPY.clips.whole
    const demos = demoChoices(save())
    mine = localVideoPlayer(myBox, id, !clip.added && save().settings.mirrorClips)
    if (demos.length) {
      const known = demos.find((r) => clip?.pairs?.[demoKey(r)] || demoLine(save(), r, section?.id ?? null))
      const first = demos.find((r) => r.kind === 'local') ?? known ?? demos[0]
      if (demos.length > 1) {
        const names = demos.map((r) => videoName({ role: r.role, ref: r })).map((n, i, all) => (all.indexOf(n) === i ? n : `${n} (${all.slice(0, i + 1).filter((x) => x === n).length})`))
        const group = chips(T.watchWith, names, (name) => {
          const r = demos[names.indexOf(name)]
          if (r !== ref) void show(r)
        })
        group.querySelectorAll('[role="radio"]')[demos.indexOf(first)]?.setAttribute('aria-checked', 'true')
        pick.append(h('p', { class: 'note' }, T.watchWith), group)
      }
      void show(first)
    } else {
      demoPane.remove()
      panes.classList.add('is-alone')
      say(T.noDemo)
      await mine.ready.catch(() => undefined)
      if (!gone) showControls(mine, [h('div', { class: 'row' }, flipper())])
    }
    // A video from Photos hasn't been thought about yet; one she filmed here was, straight after.
    if (clip.added && !clip.thought) {
      const target = section?.id ?? 'run'
      after.replaceChildren(
        reflectView((r) => {
          update((d) => {
            d.reflections.push({ id: `refl-${Date.now()}`, at: new Date().toISOString(), kind: 'clip', target, wentWell: r.wentWell, workOn: r.workOn })
          })
          void note({ thought: true })
        }),
      )
    }
  })()

  return () => {
    gone = true
    clearControls()
    demo?.destroy()
    mine?.destroy()
  }
}
