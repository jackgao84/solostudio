/**
 * Her video in time with the demo (version 1.14): the two side by side at the same moment of the song,
 * at any speed, with her own loop. The app knows where each is in the song by its sound, its marks, or
 * having started the music itself; when it doesn't, one tap on the same move in both matches them, and
 * that is kept. Nothing here says how well she did: she picks one thing that went well and one to work on.
 */
import { go, save, sectionById, update } from '../../app/ctx'
import type { Screen } from '../../app/router'
import { KID_COPY } from '../../content/kid'
import { hear, hearDemo, onDemo, onTrack, unheard } from '../../media/hear-song'
import { localVideoPlayer, setMirrored } from '../../media/local-video'
import { pairPlayer, type PairPlayer } from '../../media/pair-player'
import type { Player } from '../../media/player'
import { clipFromPair, clipLine, demoChoices, demoKey, demoLine, firstDemo, knownSpan, lineFromPair, outOfDate, pairOf, sharedPart, trackKey, type Pair } from '../../model/in-time'
import { videoName } from '../../model/room'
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
/** A video on the iPad gets this long to load before she is offered another try; a busy one can take a while. */
const LOAD_MS = 20_000
/** YouTube is told to be quiet this long before hers is heard: an iPad plays one video with sound at a time. */
const QUIET_MS = 300

const pause = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms))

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
  /** The section her video is of; null for the whole routine. */
  let section: string | null = null
  let mine: Player | null = null
  let demo: Player | null = null
  let ref: Reference | null = null
  let demos: Reference[] = []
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
    // Known for this visit even when it can't be written down (a full iPad).
    try {
      await (await media()).note(clip.id, change)
    } catch (err) {
      console.warn('[solostudio] not kept with the clip', err)
    }
  }
  const keepPair = (r: Reference, p: Pair) => note({ pairs: { ...clip?.pairs, [demoKey(r)]: p } })

  /** Where her video belongs beside this demo, looking it up first and listening only when it must. */
  async function findPair(r: Reference, here: () => boolean): Promise<Pair | null> {
    if (!clip) return null
    const kept = clip.pairs?.[demoKey(r)]
    if (kept) return kept
    const blob = async (mediaId: string) => (await (await media()).get(mediaId))?.blob
    let heard: Awaited<ReturnType<typeof hear>> = null
    if (clip.lined?.track !== trackKey(save()) && save().track.mediaId) {
      say(T.listening)
      const b = await blob(clip.id)
      heard = b && here() ? await hear(b) : null
      if (!here()) return null
      const s = section ? sectionById(section) : null
      const line = heard && (await onTrack(save(), heard, s && knownSpan(save(), s.id)))
      if (line) await note({ lined: line })
      if (!here()) return null
    }
    const where = clipLine(save(), clip)
    let demoWhere = demoLine(save(), r, section)
    // One heard on an earlier track is listened to again; what its marks say stands in when that finds nothing.
    const again = outOfDate(save(), r) && !unheard(r)
    if ((!demoWhere || again) && r.kind === 'local' && save().track.mediaId) {
      say(T.listening)
      demoWhere = (await hearDemo(save(), r))?.line ?? demoWhere
      if (!here()) return null
    }
    if (where && demoWhere) return pairOf(demoWhere, where)
    if (r.kind !== 'local' || !r.mediaId) return null
    say(T.listening)
    const a = await blob(r.mediaId)
    const b = heard ? null : await blob(clip.id)
    const [demoHeard, mineHeard] = [a ? await hear(a) : null, heard ?? (b ? await hear(b) : null)]
    const found = demoHeard && mineHeard && here() ? await onDemo(demoHeard, mineHeard) : null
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

  /** Her video by itself, with its own sound: there is no demo, or it can't be played now. */
  const showMine = (match?: Reference) => {
    if (!mine) return
    clearControls()
    mine.setMuted(false)
    // The pair may have left it at another speed.
    mine.setRate(1)
    showControls(mine, [h('div', { class: 'row' }, flipper(), match ? button(T.matchAgain, () => matchUp(match), { variant: 'quiet' }) : null)])
  }

  /** Whose sound is heard. The one going quiet goes first, or an iPad pauses it when the other is heard. */
  let sounds = 0
  function hearHers(hers: boolean): void {
    const my = ++sounds
    const [d, m] = [demo, mine]
    if (!d || !m) return
    if (!hers) {
      m.setMuted(true)
      d.setMuted(false)
      return
    }
    d.setMuted(true)
    const now = () => {
      if (!gone && my === sounds && d === demo) m.setMuted(false)
    }
    if (d.kind === 'youtube') window.setTimeout(now, QUIET_MS)
    else now()
  }

  function together(r: Reference, p: Pair): boolean {
    if (!demo || !mine) return false
    const part = sharedPart(p, demo.duration(), mine.duration())
    if (!part) return false
    clearControls()
    say('')
    let now = p
    const both = pairPlayer(demo, mine, p, part, { joins: true })
    pair = both
    hearHers(false)
    both.seek(part.from)
    const nudges = h('div', { class: 'row nudge-mine', hidden: true })
    const nudge = (by: number) => {
      const next = { ...now, shift: now.shift + by }
      const where = sharedPart(next, demo?.duration() ?? null, mine?.duration() ?? null)
      if (!where) return
      now = next
      both.setPair(next, where)
      void keepPair(r, next)
      learn(r, next)
    }
    nudges.append(button(T.sooner, () => nudge(NUDGE_S)), button(T.later, () => nudge(-NUDGE_S)), button(T.matchAgain, () => matchUp(r), { variant: 'quiet' }))
    const fix = button(T.notInTime, () => {
      nudges.hidden = !nudges.hidden
    }, { variant: 'quiet' })
    showControls(both, [h('div', { class: 'row' }, toggle(T.hearMine, false, hearHers), flipper(), fix), nudges])
    return true
  }

  /**
   * What a match by hand says about where each video is in the song. When the demo's place is known and
   * hers was only a guess by hand, hers is put right; otherwise the demo's is kept, so her next video
   * needs no matching. A place the app heard is never changed by hand: that was about this one video.
   */
  function learn(r: Reference, p: Pair): void {
    const where = clip && clipLine(save(), clip)
    const demoWhere = demoLine(save(), r, section)
    if (demoWhere && (!where || where.by === 'hand')) return void note({ lined: clipFromPair(p, demoWhere, 'hand') })
    if (!where || (demoWhere && demoWhere.by !== 'hand')) return
    update((d) => {
      const x = d.refs.find((x) => x.id === r.id && demoKey(x) === demoKey(r))
      if (x) x.lined = lineFromPair(p, where, 'hand')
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
      const from = player.time()
      const play = button(KID_COPY.practice.play, () => {
        if (player.playing()) player.pause()
        else player.play()
      })
      // Only once the video has played: a tap before that would match the two very starts.
      const now = button(T.now, onNow, { variant: 'primary', class: 'btn--big', disabled: true })
      const tick = window.setInterval(() => {
        const w = player.playing() ? KID_COPY.practice.pause : KID_COPY.practice.play
        if (play.textContent !== w) play.textContent = w
        if (now.disabled && player.playing() && player.time() !== from) now.disabled = false
      }, 100)
      stopControls = () => window.clearInterval(tick)
      row.replaceChildren(play, now)
    }
    sounds++
    m.pause()
    m.setMuted(false)
    d.setMuted(false)
    d.setRate(1)
    m.setRate(1)
    step(d, T.matchDemo, () => {
      at = d.time()
      d.pause()
      stopControls?.()
      box.setAttribute('data-step', 'mine')
      m.seek(0)
      step(m, T.matchMine, () => {
        const t = m.time()
        m.pause()
        // At the speed the music runs in each, when that is known.
        const rate = (demoLine(save(), r, section)?.speed ?? 1) / ((clip && clipLine(save(), clip)?.speed) ?? 1)
        const p = { shift: t - at * rate, rate }
        void keepPair(r, p)
        learn(r, p)
        if (!together(r, p)) matchUp(r)
      })
    })
    controls.replaceChildren(box)
  }

  /** A file that never loaded: say so, and let her ask for it again. */
  function notLoaded(again: () => unknown): void {
    clearControls()
    say(KID_COPY.practice.videoNotLoaded)
    controls.replaceChildren(
      h('div', { class: 'row' }, button(KID_COPY.practice.tryAgain, () => {
        if (mine?.duration() == null) openMine()
        void again()
      }, { variant: 'primary' })),
    )
  }

  function openMine(): void {
    mine?.destroy()
    mine = localVideoPlayer(myBox, id, !clip?.added && save().settings.mirrorClips)
  }

  /** Whether a video is there to be played. YouTube's own player says when it can't load. */
  const loaded = (p: Player): Promise<boolean> => {
    const ok = p.ready.then(() => p.kind === 'youtube' || p.duration() != null, () => false)
    return p.kind === 'youtube' ? ok : Promise.race([ok, pause(LOAD_MS).then(() => false)])
  }

  async function show(r: Reference): Promise<void> {
    const my = ++turn
    const here = () => !gone && my === turn
    clearControls()
    mine?.pause()
    demo?.destroy()
    demoBox.replaceChildren()
    ref = r
    demoTitle.textContent = videoName({ role: r.role, ref: r })
    say(T.loading)
    // Hers the same way round as the demo, so the same arm is on the same side.
    setMirrored(myBox, r.kind === 'local' ? r.mirror : r.alreadyMirrored)
    let found: Pair | null = null
    /** YouTube can't play it now (its box says why), and whether she has been given anything to play yet. */
    let down = false
    let ready = false
    const alone = () => {
      say('')
      showMine()
    }
    const begin = async () => {
      ready = false
      clearControls()
      mine?.pause()
      say(T.loading)
      const [demoIn, mineIn] = await Promise.all([loaded(d), loaded(mine!)])
      if (!here()) return
      if (!mineIn || (!demoIn && d.kind === 'local')) return notLoaded(() => show(r))
      ready = true
      if (down || !demoIn) return alone()
      const p = clip?.pairs?.[demoKey(r)] ?? found
      if (p && together(r, p)) return
      if (p) {
        // Both places are known, and they don't meet.
        showMine(r)
        return say(demos.length > 1 ? `${T.notInIt} ${T.tryOther}` : T.notInIt)
      }
      matchUp(r)
      say(r.kind === 'local' ? T.notFound : T.matchFirst)
    }
    const d = referencePlayer(
      demoBox,
      r,
      () => {
        down = true
        if (here() && ready) alone()
      },
      () => {
        down = false
        if (here() && ready) void begin()
      },
    )
    demo = d
    found = await findPair(r, here).catch((err: unknown) => {
      console.warn('[solostudio] finding the place failed', err)
      return null
    })
    if (here()) void begin()
  }

  void (async () => {
    clip = await (await media()).meta(id)
    if (gone) return
    if (!clip || clip.kind !== 'clip') return go('/clips')
    const s = clip.group === 'run' ? null : sectionById(clip.group.replace(/^section:/, ''))
    section = s?.id ?? null
    title.textContent = s?.name ?? KID_COPY.clips.whole
    demos = demoChoices(save())
    openMine()
    if (demos.length) {
      const where = clipLine(save(), clip)
      // How long hers is says which demo has the most of it.
      if (where && demos.length > 1) await Promise.race([mine!.ready.catch(() => undefined), pause(3000)])
      if (gone) return
      const pairFor = (r: Reference) => {
        const line = demoLine(save(), r, section)
        return clip?.pairs?.[demoKey(r)] ?? (line && where ? pairOf(line, where) : null)
      }
      const first = firstDemo(demos, pairFor, mine!.duration())!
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
      const alone = async (): Promise<void> => {
        say(T.noDemo)
        const ok = await loaded(mine!)
        if (gone) return
        if (ok) showMine()
        else notLoaded(alone)
      }
      void alone()
    }
    // A video from Photos hasn't been thought about yet; one she filmed here was, straight after.
    if (clip.added && !clip.thought) {
      const target = section ?? 'run'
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
