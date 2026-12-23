/**
 * Her clips, kept on this iPad: the newest 3 per section and 3 run-throughs. Version 1.14: she adds a
 * video from Photos too. The app listens for her song in it to know which part it is of, and asks only
 * when it can't tell; every clip plays in time with the demo (see compare.ts).
 */
import { go, save, sectionsInOrder } from '../../app/ctx'
import type { Screen } from '../../app/router'
import { KID_COPY } from '../../content/kid'
import { media, type MediaMeta } from '../../storage/media'
import { keepClip } from '../../media/clip-store'
import { hear, onTrack, type Heard } from '../../media/hear-song'
import { partOf, type SongLine } from '../../model/in-time'
import { spanOf } from '../../model/timing'
import { button, confirmButton, filePick } from '../../ui/components'
import { fill, h } from '../../ui/dom'
import { kidScreen, topbar } from './common'
import { revokeLater } from '../../media/blob-url'
import { clipsOf } from '../../model/clips'
import { me } from '../../app/profiles'

const C = KID_COPY.clips

/** How long a video lasts (seconds; 0 when the file doesn't say), or null when this iPad can't play it. */
function videoLength(f: Blob): Promise<number | null> {
  return new Promise((resolve) => {
    const v = document.createElement('video')
    const url = URL.createObjectURL(f)
    const done = (n: number | null) => {
      window.clearTimeout(late)
      v.removeAttribute('src')
      v.load()
      revokeLater(url)
      resolve(n)
    }
    const late = window.setTimeout(() => done(null), 15_000)
    v.preload = 'metadata'
    v.muted = true
    v.playsInline = true
    v.onloadedmetadata = () => done(v.videoWidth > 0 ? (Number.isFinite(v.duration) ? v.duration : 0) : null)
    v.onerror = () => done(null)
    v.src = url
  })
}

/** A clip of another song has nothing here to be in time with. (Which song an older run-through was of wasn't kept.) */
const inThisSong = (c: MediaMeta) => c.group === 'run' ? !c.song || c.song === save().songId : save().sections.some((s) => `section:${s.id}` === c.group)

export const clipsScreen: Screen = (root) => {
  const el = kidScreen(root, 'clips', topbar(), h('h1', null, C.title), h('p', { class: 'note' }, C.keepNote))
  const list = h('div', { class: 'clip-list' })
  const viewer = h('div', { class: 'clip-view' })
  const added = h('section', { class: 'clip-added card stack', role: 'status', hidden: true })
  const pick = filePick(C.add, 'myVideo', 'video/*,.mp4,.mov,.m4v', (f) => void add(f))
  el.append(h('div', { class: 'row' }, pick), added, viewer, list)
  let url: string | null = null
  let gone = false

  const watch = async (m: MediaMeta) => {
    const rec = await (await media()).get(m.id)
    if (!rec || gone) return
    revokeLater(url)
    url = URL.createObjectURL(rec.blob)
    const v = h('video', { class: `clip-player${save().settings.mirrorClips ? ' is-mirrored' : ''}`, controls: true, playsinline: true, autoplay: true, src: url })
    viewer.replaceChildren(v, button(C.close, () => viewer.replaceChildren()))
  }

  const tell = (...what: (Node | string)[]) => {
    added.hidden = false
    added.replaceChildren(...what.map((w) => (typeof w === 'string' ? h('p', null, w) : w)))
  }
  const partName = (part: string) => (part === 'run' ? C.whole : (save().sections.find((s) => s.id === part)?.name ?? C.whole))
  /** Only one video is being added at a time. */
  let adding = 0

  async function add(f: File): Promise<void> {
    const mine = ++adding
    const still = () => !gone && mine === adding
    tell(C.listening)
    const length = await videoLength(f)
    if (!still()) return
    if (length == null) return tell(C.notVideo)
    const heard = save().track.mediaId ? await hear(f) : null
    const line = heard && (await onTrack(save(), heard))
    if (!still()) return
    const part = line && partOf(save(), line, length || heard!.print.length)
    if (part) return keep(f, part, line, true)
    const sections = sectionsInOrder()
    if (!sections.length) return keep(f, 'run', line, false)
    tell(C.which, h('div', { class: 'row' }, ...sections.map((s) => button(s.name, () => void keepAs(f, s.id, heard))), button(C.whole, () => void keepAs(f, 'run', heard))))
  }

  /** She said which part it is: with that known, the app may hear its place after all. */
  async function keepAs(f: File, part: string, heard: Heard | null): Promise<void> {
    tell(C.listening)
    const span = spanOf(save().sections.find((s) => s.id === part)?.track)
    await keep(f, part, heard && span ? await onTrack(save(), heard, span) : null, false)
  }

  async function keep(f: File, part: string, lined: SongLine | null, heardIt: boolean): Promise<void> {
    try {
      const kept = await keepClip(f, part, { added: true, ...(lined ? { lined } : {}) })
      if (gone) return
      tell(
        fill(heardIt ? C.heard : C.kept, { part: partName(part) }),
        ...(kept.deleted ? [h('p', { class: 'notice' }, part === 'run' ? KID_COPY.record.deletedRun : fill(KID_COPY.record.deletedOne, { section: partName(part) }))] : []),
        h('div', { class: 'row' }, button(C.together, () => go(`/compare/${kept.id}`), { variant: 'primary', class: 'btn--big' })),
      )
      await draw()
    } catch (err) {
      console.warn('[solostudio] video not kept', err)
      if (!gone) tell(C.cantKeep)
    }
  }

  const draw = async () => {
    const clips = clipsOf(await (await media()).list('clip'), me().id)
    if (gone) return
    if (!clips.length) return list.replaceChildren(h('p', { class: 'note' }, C.none))
    const names = new Map(save().sections.map((s) => [`section:${s.id}`, s.name]))
    const groups = [...new Set(clips.map((c) => c.group))].sort((a, b) => (a === 'run' ? 1 : b === 'run' ? -1 : 0))
    list.replaceChildren(
      ...groups.map((g) =>
        h(
          'section',
          { class: 'clip-group card' },
          h('h2', null, g === 'run' ? C.runs : (names.get(g) ?? '')),
          ...clips
            .filter((c) => c.group === g)
            .reverse()
            .map((c) =>
              h(
                'div',
                { class: 'clip-row' },
                h('p', { class: 'clip-row__when' }, new Date(c.createdAt).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })),
                button(C.watch, () => void watch(c)),
                inThisSong(c) ? button(C.together, () => go(`/compare/${c.id}`)) : null,
                confirmButton(C.delete, C.deleteSure, async () => {
                  await (await media()).delete(c.id)
                  viewer.replaceChildren()
                  await draw()
                }),
              ),
            ),
        ),
      ),
    )
  }
  void draw()
  return () => {
    gone = true
    revokeLater(url)
  }
}
