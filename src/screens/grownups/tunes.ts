/**
 * Tunes for singing (version 1.16): what Line by line plays to her and draws. The app finds them by itself when
 * there is a guide file (the voice on its own, or a full mix beside her karaoke); otherwise a grown-up who plays
 * taps a line on the keys, or sings it twice. She never sees a tune until a grown-up has heard it and kept it.
 * All of it is optional, and each part opens in place, so nothing half done is lost.
 */
import { go, save, sectionsInOrder, update } from '../../app/ctx'
import { me } from '../../app/profiles'
import type { Screen } from '../../app/router'
import { keepAwake } from '../../app/wake'
import { audioContext } from '../../audio/sfx'
import { holdTone, playTones, type Tones } from '../../audio/tones'
import { openEars, soundIsFor, type Ears } from '../../media/ears'
import { partMusic } from '../../media/part-music'
import { soundPlayer, type SoundPlayer } from '../../media/sound-player'
import { findTunes, type Found } from '../../media/tune-finder'
import { pitchTracker, type Heard } from '../../model/pitch'
import { Turn } from '../../model/sung'
import { lineStarts } from '../../model/sync'
import { AGREE, agreed, dropNote, fromKeys, LOW_VOICE, moveNote, tuneNotes, type LineSpan } from '../../model/tune'
import { clearTune, inHerOctave, keepTune, musicMoved, takeMusicAsIs, tuned, tuneMusic } from '../../model/tunes-kept'
import { playRange, spanOf } from '../../model/timing'
import { media } from '../../storage/media'
import type { Line, Section, TuneBy, TuneNote } from '../../storage/schema'
import { button, confirmButton } from '../../ui/components'
import { h } from '../../ui/dom'
import { noteName, pianoKeys } from '../../ui/keys'
import { TuneView } from '../../ui/tune-view'
import { grownScreen } from './common'

interface Draft {
  notes: TuneNote[]
  by: TuneBy
  /** Left out: she won't get this line. Lines that sound rapped start like this. */
  out: boolean
  rapped: boolean
  /** The notes the app may have heard wrong, by number. */
  unsure: number[]
  /** A grown-up has listened to it. */
  heard: boolean
}
interface Work {
  drafts: Map<string, Draft>
  /** What came of looking: how many of the lines have a tune, or why there are none. */
  result: { lines: number; found: number; rough: Extract<Found, { kind: 'found' }>['rough'] } | Exclude<Found['kind'], 'found'> | null
}
/** What the app has found, or a grown-up has begun, until it is kept: by child, song, music and guide file. */
const works = new Map<string, Work>()

const PICTURE = 'The tune as boxes, higher up for higher notes'
/** Singing a line in: longer than any line (seconds). */
const LONGEST_LINE = 10
/** The tones are heard over her music at this share of its volume. */
const MUSIC_VOLUME = 0.5

const RESULT_WORDS: Record<Exclude<Found['kind'], 'found'>, string> = {
  notSame: 'These two files aren’t the same recording, so the app can’t find her tune in them. It needs the karaoke from the same release.',
  notVoice: 'That file has music in it. It needs the voice on its own.',
  failed: 'The tunes couldn’t be found this time. Try again, or tap the lines on the keys.',
}
const ROUGH_WORDS = {
  remover: 'Her karaoke was made by taking the voice out of the song, which leaves less to go on. One made by the song’s own makers finds more.',
  echo: 'The voice has a strong echo on it, so the app can’t be sure of its notes.',
}
/** Every line heard, and none of its notes in doubt: it can be kept with the rest of its part. */
const ready = (d: Draft) => !d.out && d.heard && !d.unsure.length

export const tunesScreen: Screen = (root) => {
  const d = save()
  const key = [me().id, d.songId, tuneMusic(d), d.guide.mediaId].join('|')
  const work: Work = works.get(key) ?? { drafts: new Map(), result: null }
  works.set(key, work)
  const left = new AbortController()
  let playing: { tones: Tones | null; music: SoundPlayer | null; frame: number; ended: () => void } | null = null
  let ears: Ears | null = null
  let job: { stop: () => void } | null = null
  let opened: { line: string; close: () => void } | null = null

  const quiet = () => {
    const was = playing
    playing = null
    was?.tones?.stop()
    was?.music?.destroy()
    if (was) cancelAnimationFrame(was.frame)
    was?.ended()
    ears?.close()
    ears = null
  }

  const news = h('div', { class: 'stack', role: 'status' })
  const list = h('div', { class: 'stack' })
  grownScreen(
    root,
    'grownups-tunes',
    'Tunes for singing',
    '/grownups',
    h(
      'section',
      { class: 'card stack' },
      h('p', null, 'For Line by line in Sing: soft tones play a line, she sings it back, and the app shows where the tune goes higher or lower. A line is only used once you have heard its tune here and kept it.'),
      h('p', { class: 'note' }, 'This page is optional. Copy the tune and Record my voice work without it.'),
      news,
    ),
    list,
    h('p', { class: 'note' }, 'When the app isn’t sure what it heard, it says so and doesn’t guess. It can still be wrong when someone else is talking or singing, or when a tune here is wrong. Her teacher’s ears come first.'),
  )

  /** The notes a line has here: what is kept, or the draft that isn't yet. */
  const notesOf = (l: Line): TuneNote[] | null => {
    const draft = work.drafts.get(l.id)
    if (draft) return draft.out ? null : draft.notes
    return l.tune?.notes ?? null
  }
  const startsOf = (s: Section) => lineStarts(s.lines.map((l) => l.time), spanOf(s.track))

  function drawNews(): void {
    const now = save()
    const said: (Node | string)[] = []
    if (musicMoved(now))
      said.push(
        h('p', null, 'Her music has changed. Play a part and check the tunes still fit.'),
        h('div', { class: 'row' }, button('They still fit', () => {
          update((x) => takeMusicAsIs(x))
          drawNews()
        })),
      )
    if (job) said.push(h('p', { class: 'tunes-working' }, 'Finding the tunes…'))
    else if (typeof work.result === 'string') said.push(h('p', null, RESULT_WORDS[work.result]), work.result === 'failed' ? h('div', { class: 'row' }, button('Try again', () => void find())) : '')
    else if (work.result) {
      const { lines, found, rough } = work.result
      said.push(
        h('p', null, found ? `The app found a tune for ${found} of ${lines} lines. Play each part, and keep it if it sounds right. Any other line can be tapped on the keys.` : 'The app couldn’t be sure of any line’s tune. They can be tapped on the keys.'),
        rough ? h('p', null, ROUGH_WORDS[rough]) : '',
      )
    }
    else if (!now.guide.mediaId)
      said.push(
        now.track.mediaId
          ? h('p', null, 'The easy way is a file of the singer’s voice, added in Her track: the app then finds the tunes by itself. Or ask someone who plays, such as her teacher, to tap the lines on the keys. Start with the chorus.')
          : h('p', null, 'Her music is a video, and the app can’t hear a video’s sound, so it can’t find the tunes in it. Ask someone who plays, such as her teacher, to tap the lines on the keys. Start with the chorus.'),
        now.track.mediaId ? h('div', { class: 'row' }, button('Her track', () => go('/grownups/track'))) : '',
      )
    else if (!canFind()) said.push(h('p', null, 'To find the tunes by itself, the app needs to know when each line starts. Time them in Sections.'), h('div', { class: 'row' }, button('Sections', () => go('/grownups/sections'))))
    news.replaceChildren(...said)
  }

  /** Every line with a time of its own, and where the next one starts. */
  function spans(): LineSpan[] {
    return save().sections.flatMap((s) => {
      const span = spanOf(s.track)
      if (!span || !s.lines.length || s.lines.some((l) => l.time == null)) return []
      return s.lines.map((l, i) => ({ id: l.id, from: l.time!, to: s.lines[i + 1]?.time ?? span.end }))
    })
  }
  const kept = (id: string) => save().sections.some((s) => s.lines.some((l) => l.id === id && l.tune))
  const canFind = () => !!save().track.mediaId && !!save().guide.mediaId && !!save().guide.kind && spans().length > 0

  async function find(): Promise<void> {
    const { track, guide } = save()
    const db = await media()
    const [music, file] = [await db.get(track.mediaId!), await db.get(guide.mediaId!)]
    if (left.signal.aborted || !file || !music) return
    work.result = null
    keepAwake(true)
    const running = findTunes(guide.kind === 'mix' ? { mix: file.blob, music: music.blob, offset: guide.offset } : { voice: file.blob }, spans(), (share) => {
      const at = news.querySelector('.tunes-working')
      if (at) at.textContent = `Finding the tunes… ${Math.round(share * 100)}%`
    })
    job = running
    drawNews()
    const found = await running.done.catch((err: unknown): Found => {
      console.warn('[solostudio] the tunes were not found', err)
      return { kind: 'failed' }
    })
    if (left.signal.aborted) return
    job = null
    keepAwake(false)
    if (found.kind !== 'found') work.result = found.kind
    else {
      const lines = Object.entries(found.lines)
      work.result = { lines: lines.length, found: lines.filter(([, l]) => l.sung && l.notes.length).length, rough: found.rough }
      for (const [id, { notes, sung, unsure }] of lines) {
        // Never over something a grown-up has begun meanwhile, or has kept.
        if (notes.length && !work.drafts.has(id) && !kept(id)) work.drafts.set(id, { notes, by: guide.kind === 'mix' ? 'taken' : 'voice', out: !sung, rapped: !sung, unsure, heard: false })
      }
    }
    drawNews()
    drawList()
  }

  function drawList(): void {
    opened?.close()
    const parts = sectionsInOrder().filter((s) => s.lines.length)
    list.replaceChildren(...(parts.length ? parts.map(partCard) : [h('p', { class: 'note' }, 'Add her lines first, in Sections.')]))
  }

  function partCard(first: Section): HTMLElement {
    const id = first.id
    const section = () => save().sections.find((s) => s.id === id) ?? first
    const card = h('section', { class: 'card stack tune-part', 'data-section': id })
    const said = h('p', { class: 'note', role: 'status' })
    const top = h('div', { class: 'stack' })
    const rows = h('div', { class: 'stack tune-lines' })
    /** The top of the card and what each row says: the rows stay where they are, one of them may be open. */
    const draw = () => {
      const s = section()
      const drafts = s.lines.flatMap((l) => (work.drafts.get(l.id)?.out === false ? [{ id: l.id, ...work.drafts.get(l.id)! }] : []))
      const good = drafts.filter(ready)
      const play = button('Play this part', () => (playing ? quiet() : void playPart(s, card, play, draw)), { variant: drafts.some((x) => !x.heard) ? 'primary' : undefined, disabled: !s.lines.some((l) => notesOf(l)) })
      top.replaceChildren(
        h('h2', null, s.name),
        h('p', { class: 'note' }, `${tuned(s).length} of ${s.lines.length} lines kept`),
        drafts.some((x) => !x.heard) ? h('p', { class: 'note' }, 'Play it to the end, then you can keep it.') : '',
        h(
          'div',
          { class: 'row' },
          play,
          good.length
            ? button(good.length < s.lines.length ? `Keep ${good.length === 1 ? 'the line' : `these ${good.length} lines`}` : 'Keep this part', () => {
                keep(id, good)
              }, { variant: 'primary' })
            : null,
        ),
      )
      for (const l of s.lines) rows.querySelector(`[data-line="${l.id}"] .tune-line__state`)!.textContent = stateOf(l)
    }
    rows.replaceChildren(...section().lines.map((l) => lineRow(l, draw)))
    card.replaceChildren(top, said, rows)
    draw()
    return card
  }

  /** Keep these lines, and say on their card where else the same words got the same tune. */
  function keep(section: string, lines: readonly { id: string; by: TuneBy; notes: TuneNote[] }[]): void {
    const had = new Set([...work.drafts.keys()].filter(kept))
    const also = new Set<string>()
    update((x) => {
      for (const t of lines) for (const name of keepTune(x, t.id, t.by, t.notes)) also.add(name)
    })
    for (const t of lines) work.drafts.delete(t.id)
    // The same words elsewhere have their tune now: what was found for them there is no longer wanted.
    for (const id of [...work.drafts.keys()]) if (kept(id) && !had.has(id)) work.drafts.delete(id)
    drawList()
    const at = list.querySelector(`[data-section="${section}"] > .note[role="status"]`)
    if (at) at.textContent = also.size ? `Kept. Also kept for the same words in ${[...also].join(', ')}.` : 'Kept.'
  }

  function stateOf(l: Line): string {
    const draft = work.drafts.get(l.id)
    if (draft?.out) return draft.rapped ? 'Sounds rapped: left out' : 'Left out'
    if (draft?.unsure.length) return draft.unsure.length === 1 ? 'Found, with a note to check' : `Found, with ${draft.unsure.length} notes to check`
    if (draft) return draft.heard ? 'Found and heard' : 'Found'
    return l.tune ? 'Kept' : 'No tune'
  }

  function lineRow(l: Line, redraw: () => void): HTMLElement {
    const place = h('div', { class: 'tune-edit', hidden: true })
    const open = button([h('span', { class: 'tune-line__words' }, l.lyric), h('span', { class: 'note tune-line__state' })], () => {
      const mine = opened?.line === l.id
      quiet()
      opened?.close()
      if (mine) return
      const close = editor(l.id, place)
      open.setAttribute('aria-expanded', 'true')
      place.hidden = false
      opened = {
        line: l.id,
        close: () => {
          opened = null
          quiet()
          close()
          place.hidden = true
          open.setAttribute('aria-expanded', 'false')
          redraw()
        },
      }
    }, { variant: 'quiet', class: 'tune-line' })
    open.setAttribute('aria-expanded', 'false')
    return h('div', { class: 'stack', 'data-line': l.id }, open, place)
  }

  /** One line, opened under its row: hear it, put a note right, tap it or sing it afresh, keep it or leave it out. */
  function editor(lineId: string, place: HTMLElement): () => void {
    const line = () => save().sections.flatMap((s) => s.lines).find((l) => l.id === lineId)!
    const was = work.drafts.get(lineId)
    let notes: TuneNote[] = [...(was?.notes ?? line().tune?.notes ?? [])]
    let by: TuneBy = was?.by ?? line().tune?.by ?? 'keys'
    let unsure = was?.unsure ?? []
    // Opened on the first note in doubt: that is what it was opened for.
    let at = notes.length ? (unsure[0] ?? 0) : -1
    let low = 60
    const view = new TuneView(PICTURE, (i) => {
      at = i
      draw()
    })
    const said = h('p', { class: 'note', role: 'status' })
    const picked = h('p', { class: 'note' })
    const row = h('div', { class: 'row' })
    const fix = h('div', { class: 'row' })
    const keys = h('div', { class: 'stack' })
    const last = h('div', { class: 'row' })
    place.replaceChildren(view.el, row, picked, fix, keys, said, last)

    /** `doubt`: the notes still in doubt. A note put right by hand no longer is, and a line sung or tapped in has none. */
    const change = (next: TuneNote[], doubt: number[] = []) => {
      notes = next
      unsure = doubt
      at = Math.min(at, notes.length - 1)
      const draft = work.drafts.get(lineId)
      work.drafts.set(lineId, { notes, by, out: false, rapped: draft?.rapped ?? false, unsure, heard: false })
      draw()
    }
    const draw = () => {
      view.show(notes, at, unsure)
      const some = notes.length > 0
      const hear = button('Hear it', () => {
        quiet()
        soundIsFor('playback')
        const tones = playTones(inHerOctave(notes), () => {
          const draft = work.drafts.get(lineId)
          if (draft) draft.heard = true
          quiet()
        })
        if (!tones) return
        const follow = () => {
          view.playhead(tones.at())
          if (playing) playing.frame = requestAnimationFrame(follow)
        }
        playing = { tones, music: null, frame: requestAnimationFrame(follow), ended: () => view.playhead(null) }
      }, { disabled: !some })
      row.replaceChildren(hear, button('Tap it on the keys', tapIt), button('Sing it', () => void singIt()))
      picked.textContent = some && at >= 0 ? `Note ${at + 1} of ${notes.length}: ${noteName(notes[at][2])}. ${unsure.includes(at) ? 'The app isn’t sure of this one: listen to it.' : 'Tap a box to pick it.'}` : some ? '' : 'No tune yet.'
      const others = unsure.filter((i) => i !== at)
      const step = (by12: number) => () => change(moveNote(notes, at, by12), others)
      fix.replaceChildren(
        button('Previous note', () => ((at = Math.max(0, at - 1)), draw()), { variant: 'quiet', disabled: !some || at <= 0 }),
        button('Next note', () => ((at = Math.min(notes.length - 1, at + 1)), draw()), { variant: 'quiet', disabled: !some || at >= notes.length - 1 }),
        button('Higher', step(1), { variant: 'quiet', disabled: !some }),
        button('Lower', step(-1), { variant: 'quiet', disabled: !some }),
        button('Remove this note', () => change(dropNote(notes, at), others.map((i) => (i > at ? i - 1 : i))), { variant: 'quiet', disabled: notes.length < 2 }),
      )
      fix.hidden = !some
      last.replaceChildren(
        button('Keep it', () => {
          keep(save().sections.find((s) => s.lines.some((l) => l.id === lineId))!.id, [{ id: lineId, by, notes }])
        }, { variant: 'primary', disabled: !some }),
        line().tune
          ? confirmButton('Take the tune away', 'Yes, take it away', () => {
              update((x) => clearTune(x, lineId))
              work.drafts.delete(lineId)
              drawList()
            })
          : some
            ? button('Leave this line out', () => {
                work.drafts.set(lineId, { notes, by, out: true, rapped: false, unsure, heard: false })
                opened?.close()
              }, { variant: 'quiet' })
            : '',
      )
    }

    /** The keys: what is tapped, from the first key down to Done, is the line. */
    function tapIt(): void {
      quiet()
      said.textContent = 'Tap the line, in time. Then tap Done.'
      soundIsFor('playback')
      const taps: { down: number; up: number; semitone: number }[] = []
      const held = new Map<number, { off: () => void; down: number }>()
      const now = () => performance.now() / 1000
      const show = () => {
        const up = (semitone: number) => {
          const k = held.get(semitone)
          if (!k) return
          held.delete(semitone)
          k.off()
          taps.push({ down: k.down, up: now(), semitone })
          view.show(fromKeys(taps, { seconds: null, withMusic: false }))
        }
        keys.replaceChildren(
          pianoKeys(low, (semitone) => held.set(semitone, { off: holdTone(semitone), down: now() }), up),
          h(
            'div',
            { class: 'row' },
            button('Lower keys', () => ((low = Math.max(36, low - 12)), show()), { variant: 'quiet' }),
            button('Higher keys', () => ((low = Math.min(72, low + 12)), show()), { variant: 'quiet' }),
            button('Start this line again', () => ((taps.length = 0), view.show([])), { variant: 'quiet' }),
            button('Done', () => {
              keys.replaceChildren()
              said.textContent = ''
              const next = fromKeys(taps, { seconds: null, withMusic: false })
              if (!next.length) return draw()
              by = 'keys'
              at = 0
              change(next)
            }, { variant: 'primary' }),
          ),
        )
      }
      show()
    }

    /** Sung twice: a note counts only when both goes say it, and the line only when most of it does. */
    async function singIt(): Promise<void> {
      quiet()
      keys.replaceChildren()
      said.textContent = 'The iPad will ask to use the microphone.'
      try {
        ears = await openEars(left.signal, () => {
          ears = null
          said.textContent = 'The microphone stopped. Try again.'
        })
      } catch {
        if (!left.signal.aborted) said.textContent = 'The microphone didn’t start. Check that this app may use it in the iPad’s Settings.'
        return
      }
      const mine = ears
      const once = (words: string): Promise<readonly Heard[]> => {
        said.textContent = words
        const turn = new Turn(LONGEST_LINE)
        const tracker = pitchTracker(mine.rate, LOW_VOICE)
        return new Promise((resolve) =>
          mine.to((samples) => {
            for (const x of tracker.push(samples))
              if (turn.push(x) === 'done') {
                mine.to(null)
                return resolve(turn.heard)
              }
          }),
        )
      }
      const a = tuneNotes(await once('Sing the line now, on “la” or with the words.'), 0.01)
      const b = tuneNotes(await once('Thank you. Now the same once more.'), 0.01)
      if (ears !== mine) return
      quiet()
      const both = agreed(a, b)
      if (!both.notes.length || both.share < AGREE) {
        said.textContent = 'The two goes weren’t alike enough to be sure of the tune. Try again, or use the keys.'
        return
      }
      said.textContent = 'Hear it, and put right any note that is off.'
      by = 'sung'
      at = 0
      const zero = both.notes[0][0]
      change(both.notes.map(([start, long, semitone]) => [start - zero, long, semitone]))
    }

    draw()
    return () => view.destroy()
  }

  /** The tones over her music (or on their own), each line lighting up as it comes. */
  async function playPart(s: Section, card: HTMLElement, play: HTMLButtonElement, redraw: () => void): Promise<void> {
    opened?.close()
    quiet()
    const starts = startsOf(s)
    const span = spanOf(s.track)
    const mediaId = save().track.mediaId
    const { from, to } = span ? playRange(span) : { from: 0, to: 0 }
    play.disabled = true
    const music = mediaId && starts && span ? await partMusic(mediaId, from, to) : null
    play.disabled = false
    if (left.signal.aborted || !card.isConnected) return
    soundIsFor('playback')
    // With no music, one line after another with a breath between.
    let then = 0
    const placed = s.lines.flatMap((l, i) => {
      const notes = notesOf(l)
      if (!notes) return []
      const at = music ? (l.tune?.at ?? starts![i]) - from : then
      const long = Math.max(...notes.map(([start, x]) => start + x))
      then = at + long + 0.6
      return [{ id: l.id, at, end: at + long, notes }]
    })
    const all = inHerOctave(placed.flatMap((p) => p.notes.map(([start, long, semitone]): TuneNote => [p.at + start, long, semitone])))
    const c = audioContext()
    if (!all.length || !c) return
    /** The lines played to their end: only those have been heard, however soon it is stopped. */
    const heard = new Set<string>()
    const over = () => {
      for (const p of placed) heard.add(p.id)
      quiet()
    }
    const sound = music && soundPlayer(music.channels, music.rate, over, MUSIC_VOLUME)
    const zero = sound?.play(c.currentTime + 0.15)
    const tones = playTones(all, () => !sound && over(), zero)
    play.textContent = 'Stop'
    const light = (t: number | null) => {
      for (const p of placed) {
        card.querySelector(`[data-line="${p.id}"]`)?.classList.toggle('is-now', t != null && t >= p.at && t < p.end)
        if (t != null && t >= p.end) heard.add(p.id)
      }
    }
    const follow = () => {
      light(tones?.at() ?? null)
      if (playing) playing.frame = requestAnimationFrame(follow)
    }
    playing = {
      tones,
      music: sound,
      frame: requestAnimationFrame(follow),
      ended: () => {
        light(null)
        for (const id of heard) {
          const draft = work.drafts.get(id)
          if (draft) draft.heard = true
        }
        // A new Play button too, saying Play again.
        redraw()
      },
    }
  }

  drawList()
  drawNews()
  // Nothing to press: with a guide file the app starts by itself, for lines that have nothing yet.
  if (canFind() && !work.result && spans().some((s) => !work.drafts.has(s.id) && !kept(s.id))) void find()
  return () => {
    left.abort()
    job?.stop()
    keepAwake(false)
    opened?.close()
    quiet()
    soundIsFor('auto')
  }
}
