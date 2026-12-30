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
import { demoChoices, knownSpan, partOf, type SongLine } from '../../model/in-time'
import { button, confirmButton, filePick } from '../../ui/components'
import { fill, h } from '../../ui/dom'
import { kidScreen, topbar, whenOf } from './common'
import { getReady } from './moments'
import { songTitle } from './songs'
import { revokeLater } from '../../media/blob-url'
import { clipsOf } from '../../model/clips'
import { songList } from '../../model/songs'
import { me } from '../../app/profiles'

const C = KID_COPY.clips

/** How long a video lasts (seconds; 0 when the file or a busy iPad doesn't say), or null when this iPad can't play it. */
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
    // Slow is not broken: only the iPad's own word makes it a file it can't play.
    const late = window.setTimeout(() => done(0), 15_000)
    v.preload = 'metadata'
    v.muted = true
    v.playsInline = true
    v.onloadedmetadata = () => done(v.videoWidth > 0 ? (Number.isFinite(v.duration) ? v.duration : 0) : null)
    v.onerror = () => done(null)
    v.src = url
  })
}

/** A clip of another song has nothing here to be in time with. (Which song an older run-through was of wasn't kept.) */
const inThisSong = (c: MediaMeta) => (c.group === 'run' ? !c.song || c.song === save().songId : save().sections.some((s) => `section:${s.id}` === c.group))

/**
 * A video is listened to in the background, so she can leave this page meanwhile: what came of it, or the
 * question which part it is, waits here until she is back (`arrived` is this page, when it is open).
 */
let adding = false
let news: { owner: string; said: () => (Node | string)[] } | null = null
interface Waiting {
  file: File
  owner: string
  song: string
  heard: Heard | null
  /** Where it is in the song, when that was heard but not which part it is. */
  line: SongLine | null
}
/** One for each child and song, so a sister's video doesn't push hers out. */
const unasked = new Map<string, Waiting>()
const turnOf = () => `${me().id}|${save().songId}`
let arrived: (() => void) | null = null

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
    const v = h('video', { class: `clip-player${save().settings.mirrorClips && !m.added ? ' is-mirrored' : ''}`, controls: true, playsinline: true, autoplay: true, src: url })
    viewer.replaceChildren(v, button(C.close, () => viewer.replaceChildren()))
  }

  const tell = (...what: (Node | string)[]) => {
    added.hidden = false
    added.replaceChildren(...what.map((w) => (typeof w === 'string' ? h('p', null, w) : w)))
  }
  const partName = (part: string) => (part === 'run' ? C.whole : (save().sections.find((s) => s.id === part)?.name ?? C.whole))
  /** One video at a time: while one is listened to, the next can't be picked. */
  const busy = (on: boolean) => {
    adding = on
    pick.classList.toggle('is-busy', on)
    pick.querySelector('input')!.disabled = on
  }
  const report = (owner: string, said: () => (Node | string)[]) => {
    news = { owner, said }
  }

  /** What she picked is kept even when she leaves this page meanwhile, as long as it is still her and her song. */
  async function add(f: File): Promise<void> {
    const owner = me().id
    const song = save().songId
    const key = turnOf()
    const same = () => turnOf() === key
    unasked.delete(key)
    busy(true)
    tell(C.listening)
    try {
      const length = await videoLength(f)
      if (length == null) return report(owner, () => [C.notVideo])
      const heard = save().track.mediaId && same() ? await hear(f) : null
      const line = heard && same() ? await onTrack(save(), heard) : null
      if (same()) {
        const part = line && partOf(save(), line, length || heard!.print.length)
        if (part) return await keep({ file: f, owner, song, line }, part, true)
        if (!sectionsInOrder().length) return await keep({ file: f, owner, song, line }, 'run', false)
      }
      unasked.set(key, { file: f, owner, song, heard, line: same() ? line : null })
    } catch (err) {
      console.warn('[solostudio] video not kept', err)
      report(owner, () => [C.cantKeep])
    } finally {
      busy(false)
      arrived?.()
    }
  }

  function ask(w: Waiting): void {
    tell(C.which, h('div', { class: 'row' }, ...sectionsInOrder().map((s) => button(s.name, () => void keepAs(w, s.id))), button(C.whole, () => void keepAs(w, 'run'))))
  }

  /** She said which part it is: with that known, the app may hear its place after all. */
  async function keepAs(w: Waiting, part: string): Promise<void> {
    unasked.delete(turnOf())
    busy(true)
    tell(C.listening)
    const span = knownSpan(save(), part)
    const line = w.line ?? (w.heard && span ? await onTrack(save(), w.heard, span).catch(() => null) : null)
    await keep({ ...w, line }, part, false)
    busy(false)
    arrived?.()
  }

  async function keep(v: Pick<Waiting, 'file' | 'owner' | 'song' | 'line'>, part: string, heardIt: boolean): Promise<void> {
    const name = partName(part)
    try {
      const kept = await keepClip(v.file, part, { added: true, owner: v.owner, song: v.song, ...(v.line ? { lined: v.line } : {}) })
      report(v.owner, () => [
        fill(heardIt ? C.heard : C.kept, { part: name }),
        ...(kept.deleted ? [h('p', { class: 'notice' }, part === 'run' ? KID_COPY.record.deletedRun : fill(KID_COPY.record.deletedOne, { section: name }))] : []),
        h('div', { class: 'row' }, button(C.together, () => go(`/compare/${kept.id}`), { variant: 'primary', class: 'btn--big' })),
      ])
    } catch (err) {
      console.warn('[solostudio] video not kept', err)
      report(v.owner, () => [C.cantKeep])
    }
  }

  const draw = async () => {
    const db = await media()
    const [clips, takes] = [clipsOf(await db.list('clip'), me().id), clipsOf(await db.list('take'), me().id)]
    if (gone) return
    if (!clips.length && !takes.length) return list.replaceChildren(h('p', { class: 'note' }, C.none))
    // Something to compare: a dance that is a file on the iPad, or two videos of one part (version 1.15).
    const here = clips.filter(inThisSong)
    if (here.length && (demoChoices(save()).some((r) => r.kind === 'local' && r.synced) || new Set(here.map((c) => c.group)).size < here.length)) getReady()
    // A part of another song says which: two songs may both have a Verse 1.
    const songs = songList(save()).map((o) => o.id)
    const names = new Map<string, string>([...save().songs.flatMap((o) => o.sections.map((s) => [`section:${s.id}`, `${songTitle(o.name, songs.indexOf(o.id) + 1)}: ${s.name}`] as const)), ...save().sections.map((s) => [`section:${s.id}`, s.name] as const)])
    // A whole song she sang (1.20) is under that song, not with the run-throughs on camera.
    const wholeOf = (t: MediaMeta) => (t.group === 'run' ? `song:${t.song ?? ''}` : t.group)
    for (const o of save().songs) names.set(`song:${o.id}`, `${songTitle(o.name, songs.indexOf(o.id) + 1)}: ${C.wholeSong}`)
    names.set(`song:${save().songId}`, C.wholeSong)
    const last = (g: string) => (g === 'run' ? 2 : g.startsWith('song:') ? 1 : 0)
    const groups = [...new Set([...clips.map((c) => c.group), ...takes.map(wholeOf)])].sort((a, b) => last(a) - last(b))
    list.replaceChildren(
      ...groups.map((g) =>
        h(
          'section',
          { class: 'clip-group card' },
          h('h2', null, g === 'run' ? C.runs : (names.get(g) ?? (g.startsWith('song:') ? C.wholeSong : C.partGone))),
          ...clips
            .filter((c) => c.group === g)
            .reverse()
            .map((c) =>
              h(
                'div',
                { class: 'clip-row' },
                h('p', { class: 'clip-row__when' }, whenOf(c)),
                button(C.watch, () => void watch(c)),
                inThisSong(c) ? button(C.together, () => go(`/compare/${c.id}`)) : null,
                confirmButton(C.delete, C.deleteSure, async () => {
                  await (await media()).delete(c.id)
                  viewer.replaceChildren()
                  await draw()
                }),
              ),
            ),
          // Version 1.16: her singing, under the same part.
          ...takes
            .filter((t) => wholeOf(t) === g)
            .reverse()
            .map((t) =>
              h(
                'div',
                { class: 'clip-row', 'data-kind': 'take' },
                h('p', { class: 'clip-row__when' }, whenOf(t)),
                button(KID_COPY.sing.hearBack, () => go(`/sing/back/${t.id}`)),
                confirmButton(C.delete, C.deleteSure, async () => {
                  await db.delete(t.id)
                  await draw()
                }),
              ),
            ),
        ),
      ),
    )
  }
  const here = () => {
    busy(adding)
    if (adding) return tell(C.listening)
    // Whatever it said before may have been about someone else's video.
    added.replaceChildren()
    added.hidden = true
    const w = unasked.get(turnOf())
    if (news?.owner === me().id) {
      tell(...news.said())
      news = null
    } else if (w) ask(w)
    void draw()
  }
  arrived = here
  here()
  if (adding) void draw()
  return () => {
    if (arrived === here) arrived = null
    gone = true
    revokeLater(url)
  }
}
