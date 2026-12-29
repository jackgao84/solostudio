/**
 * Tunes for singing (version 1.16): what Learn the tune plays to her and draws. The app finds them by itself when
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
import { guideReady } from '../../model/guide'
import { pitchTracker, type Heard } from '../../model/pitch'
import { onlyGuessed } from '../../model/setup'
import { Turn } from '../../model/sung'
import { lineStarts } from '../../model/sync'
import { AGREE, agreed, dropNote, fromKeys, LOW_VOICE, moveNote, ringOn, sameWords, tuneNotes, type LineSpan } from '../../model/tune'
import { answerOthers, clearTune, inHerOctave, keepTune, musicMoved, otherWords, takeMusicAsIs, tuneAt, tuned, tuneMusic } from '../../model/tunes-kept'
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
  /** Made, changed or left out here by hand: never replaced by what the app finds. */
  hand: boolean
  /** Its first note is this long before the line's start, where the notes are counted from (seconds). */
  early: number
  /** Where its line was when the app found it. */
  place: string
}
interface Work {
  /** The music it was heard with. */
  music: string
  drafts: Map<string, Draft>
  /** What it was looked for with: with another guide, or lines at other times, it is looked for again. */
  from: string
  /** What came of looking: how many of the lines have a tune, how many are rapped, or why there are none. */
  result: { lines: number; found: number; rapped: number; rough: Extract<Found, { kind: 'found' }>['rough'] } | Exclude<Found['kind'], 'found'> | null
}
/** What the app has found, or a grown-up has begun, until it is kept: by child, song, music and guide file. */
const works = new Map<string, Work>()

/** This child's work on this song with this music and guide file. What was done by hand comes along when one of the two is another file. */
function workOn(song: string, music: string, guide: string | null): Work {
  const work: Work = works.get(`${song}|${music}|${guide}`) ?? { music, drafts: new Map(), from: '', result: null }
  works.set(`${song}|${music}|${guide}`, work)
  for (const [key, other] of works) {
    if (other === work || !key.startsWith(`${song}|`)) continue
    for (const [id, x] of [...other.drafts]) {
      if (!x.hand) continue
      other.drafts.delete(id)
      // Other music may be in another key: it is to be heard again.
      if (!work.drafts.get(id)?.hand) work.drafts.set(id, { ...x, heard: x.heard && other.music === music })
    }
  }
  return work
}

const PICTURE = 'The tune as boxes, higher up for higher notes'
/** Singing a line in: longer than any line (seconds). */
const LONGEST_LINE = 10
/** The tones are heard over her music at this share of its volume. */
const MUSIC_VOLUME = 0.5

const RESULT_WORDS: Record<Exclude<Found['kind'], 'found'>, string> = {
  notSame: 'The app couldn’t match these two files, so it can’t find her tune in them. It needs the karaoke from the same release as the song.',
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
  const work = workOn(`${me().id}|${d.songId}`, tuneMusic(d), d.guide.mediaId)
  const left = new AbortController()
  let playing: { part: string | null; tones: Tones | null; music: SoundPlayer | null; frame: number; ended: () => void } | null = null
  let ears: Ears | null = null
  /** Raised by whatever ends a sound or a go at singing, so one that was still getting ready doesn't begin after it. */
  let goes = 0
  let job: { stop: () => void } | null = null
  let opened: { line: string; close: () => void; renew: () => void } | null = null
  /** The top of each part's card and what its rows say, drawn again in place. */
  const cards = new Map<string, () => void>()
  /** Her music or the guide is in the save but not on this iPad. */
  let lost = false

  const quiet = () => {
    goes++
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
      h('p', null, 'For Learn the tune in Sing: soft tones play a line, she sings it back, and the app shows where the tune goes higher or lower. A line is only used once you have heard its tune here and kept it.'),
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
        h('p', null, now.track.mediaId ? 'Her music has changed. Play a part and check the tunes still fit.' : 'Her music has changed. Hear a line and sing it with the video, to check the tunes still fit.'),
        h('div', { class: 'row' }, button('They still fit', () => {
          update((x) => takeMusicAsIs(x))
          drawNews()
        })),
      )
    if (job) said.push(h('p', { class: 'tunes-working' }, 'Finding the tunes…'))
    else if (typeof work.result === 'string') said.push(h('p', null, RESULT_WORDS[work.result]), work.result === 'failed' ? h('div', { class: 'row' }, button('Try again', () => void find())) : '')
    else if (work.result) {
      const { lines, found, rapped, rough } = work.result
      const left = rapped === 1 ? ' One line sounds rapped and is left out.' : rapped ? ` ${rapped} lines sound rapped and are left out.` : ''
      said.push(
        h(
          'p',
          null,
          found
            ? `The app found a tune for ${found} of ${lines - rapped} lines.${left} Play each part, and keep it if it sounds right. Any other line can be tapped on the keys.`
            : rapped === lines
              ? 'These lines sound rapped, so they need no tune.'
              : `The app couldn’t be sure of any line’s tune.${left} They can be tapped on the keys.`,
        ),
        rough ? h('p', null, ROUGH_WORDS[rough]) : '',
      )
    } else if (!now.track.mediaId && !now.track.standInYoutubeId) said.push(h('p', null, 'Her music isn’t in yet. Add it in Her track. Or ask someone who plays, such as her teacher, to tap the lines on the keys.'), toTrack())
    else if (!now.track.mediaId) said.push(h('p', null, 'Her music is a video, and the app can’t hear a video’s sound, so it can’t find the tunes in it. Ask someone who plays, such as her teacher, to tap the lines on the keys. Start with the chorus.'))
    else if (!now.guide.mediaId) said.push(h('p', null, 'The easy way is a file of the singer’s voice, or of the full song, added in Her track: the app then finds the tunes by itself. Or ask someone who plays, such as her teacher, to tap the lines on the keys. Start with the chorus.'), toTrack())
    else if (!guideReady(now)) said.push(h('p', null, 'The guide file isn’t ready yet. Finish it in Her track, and the app then finds the tunes by itself.'), toTrack())
    else if (lost) said.push(h('p', null, 'Her track or the guide file isn’t on this iPad any more. Load it again in Her track.'), toTrack())
    // Said as well when only some parts can be looked in: their lines would only say No tune.
    if (!job && !lost && now.track.mediaId && guideReady(now)) {
      const untimed = now.sections.filter((s) => s.lines.length && !timed(s))
      const unmarked = untimed.filter((s) => !spanOf(s.track)).map((s) => s.name)
      const late = untimed.filter((s) => spanOf(s.track)).map((s) => s.name)
      const all = !spans().length
      if (unmarked.length) said.push(h('p', null, `The app doesn’t know yet where ${unmarked.join(', ')} ${unmarked.length === 1 ? 'starts and ends' : 'start and end'}, so it can’t look there. Mark it in Sections.`))
      if (late.length) said.push(h('p', null, `${all && !unmarked.length ? 'To find the tunes by itself, the app needs to know when each line starts.' : `The app doesn’t know yet when each line starts in ${late.join(', ')}, so it can’t look there.`} Tap along once with her track, in Sections.`))
      if (untimed.length) said.push(h('div', { class: 'row' }, button('Sections', () => go('/grownups/sections'))))
    }
    news.replaceChildren(...said)
  }
  const toTrack = () => h('div', { class: 'row' }, button('Her track', () => go('/grownups/track')))

  /** Every line of it has a time that somebody tapped, or that came with the words, one after the other: an even spread, or lines moved since, would cut the tunes in the wrong places. */
  const timed = (s: Section) => !!spanOf(s.track) && s.lines.length > 0 && s.lines.every((l, i) => l.time != null && (!i || l.time > (s.lines[i - 1].time ?? Infinity))) && !onlyGuessed(s)
  /** Every such line, and where the next one starts. */
  function spans(): LineSpan[] {
    return save().sections.filter(timed).flatMap((s) => s.lines.map((l, i) => ({ id: l.id, from: l.time!, to: s.lines[i + 1]?.time ?? spanOf(s.track)!.end })))
  }
  /** The other parts that have their place: the first note of one, sung a little early, is not the line's before it. None that starts in the middle of a line. */
  function edges(lines: readonly LineSpan[]): LineSpan[] {
    return save().sections.flatMap((s): LineSpan[] => {
      const span = spanOf(s.track)
      return span && !timed(s) && !lines.some((l) => l.from < span.start && l.to > span.start + 0.5) ? [{ id: `edge ${s.id}`, from: span.start, to: span.end, edge: true }] : []
    })
  }
  const placeOf = (l: LineSpan) => `${l.from} ${l.to}`
  const lookedWith = () => JSON.stringify([save().guide.kind, save().guide.offset, save().guide.forTrack, spans(), edges(spans())])
  const kept = (id: string) => save().sections.some((s) => s.lines.some((l) => l.id === id && l.tune))
  const canFind = () => guideReady(save()) && spans().length > 0

  /** What was found with another guide, or for lines at other times, no longer holds. What somebody did by hand does. */
  function forgetOld(): void {
    if (work.from === lookedWith()) return
    const now = new Map(spans().map((l) => [l.id, placeOf(l)]))
    for (const [id, x] of [...work.drafts]) if (!x.hand && !(x.heard && x.place === now.get(id))) work.drafts.delete(id)
    work.result = null
  }

  async function find(): Promise<void> {
    const { track, guide } = save()
    const db = await media()
    const [music, file] = [await db.get(track.mediaId!), await db.get(guide.mediaId!)]
    if (left.signal.aborted) return
    if (!file || !music) {
      lost = true
      return drawNews()
    }
    const lines = spans()
    work.from = lookedWith()
    work.result = null
    keepAwake(true)
    const running = findTunes(guide.kind === 'mix' ? { mix: file.blob, music: music.blob, offset: guide.offset } : { voice: file.blob }, [...lines, ...edges(lines)], (share) => {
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
      const all = Object.values(found.lines)
      work.result = { lines: all.length, found: all.filter((l) => l.sung && l.notes.length).length, rapped: all.filter((l) => !l.sung).length, rough: found.rough }
      for (const l of lines) {
        const { notes, sung, unsure, early = 0 } = found.lines[l.id]
        // Never over something a grown-up has begun meanwhile, or has kept.
        if (notes.length && !work.drafts.has(l.id) && !kept(l.id)) work.drafts.set(l.id, { notes, by: guide.kind === 'mix' ? 'taken' : 'voice', out: !sung, rapped: !sung, unsure, heard: false, hand: false, early, place: placeOf(l) })
      }
    }
    drawNews()
    // In place: a grown-up may be in the middle of a line.
    for (const draw of cards.values()) draw()
    opened?.renew()
  }

  function drawList(): void {
    opened?.close()
    cards.clear()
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
      const draftsNow = () => s.lines.flatMap((l) => (work.drafts.get(l.id)?.out === false ? [{ id: l.id, ...work.drafts.get(l.id)! }] : []))
      const drafts = draftsNow()
      const good = drafts.filter(ready)
      const unplayed = drafts.some((x) => !x.heard && !x.unsure.length)
      const mine = playing?.part === id
      const play = button(mine ? 'Stop' : 'Play this part', () => (playing?.part === id ? quiet() : void playPart(section(), card, play, draw)), { variant: unplayed ? 'primary' : undefined, disabled: !s.lines.some((l) => notesOf(l)) })
      top.replaceChildren(
        h('h2', null, s.name),
        h('p', { class: 'note' }, `${tuned(s).length} of ${s.lines.length} lines kept`),
        unplayed ? h('p', { class: 'note' }, 'Play it to the end, then you can keep it.') : '',
        drafts.some((x) => x.unsure.length) ? h('p', { class: 'note' }, 'Tap a line with a note to check, listen, and keep it there.') : '',
        h(
          'div',
          { class: 'row' },
          play,
          good.length
            ? button(good.length < s.lines.length ? `Keep ${good.length === 1 ? 'the line' : `these ${good.length} lines`}` : 'Keep this part', () => {
                // A line may have been changed since this was drawn, and has to be heard again.
                const now = draftsNow().filter(ready)
                if (now.length) keep(id, now)
                else draw()
              }, { variant: 'primary' })
            : null,
        ),
      )
      for (const l of s.lines) rows.querySelector(`[data-line="${l.id}"] .tune-line__state`)!.textContent = stateOf(l)
    }
    rows.replaceChildren(...section().lines.map((l) => lineRow(l, draw)))
    card.replaceChildren(top, said, rows)
    cards.set(id, draw)
    draw()
    return card
  }

  const tellPart = (section: string, words: string) => {
    const at = list.querySelector(`[data-section="${section}"] > .note[role="status"]`)
    if (at) at.textContent = words
  }

  /** Keep these lines, and say on their card where else the same words got the same tune, and where they did not. */
  function keep(section: string, lines: readonly { id: string; by: TuneBy; notes: TuneNote[]; early: number }[]): void {
    quiet()
    const had = new Set([...work.drafts.keys()].filter(kept))
    const also = new Set<string>()
    const here = () => save().sections.find((s) => s.id === section)?.lines ?? []
    // The same words in this part may be sung to another tune: a line that has its own here, kept or on the way, never
    // gets its neighbour's. Nor does one, in any part, that somebody has made by hand or left out.
    const own = new Set([...lines.map((t) => t.id), ...here().map((l) => l.id).filter((id) => work.drafts.has(id) || kept(id)), ...[...work.drafts].filter(([, x]) => x.hand).map(([id]) => id)])
    update((x) => {
      for (const t of lines) for (const name of keepTune(x, t.id, t.by, t.notes, t.early, new Set([...own, ...answerOthers(x, t.id, own)]))) also.add(name)
    })
    for (const t of lines) work.drafts.delete(t.id)
    // The same words elsewhere have their tune now: what was found for them there is no longer wanted.
    for (const id of [...work.drafts.keys()]) if (kept(id) && !had.has(id)) work.drafts.delete(id)
    drawList()
    const now = here()
    const mine = now.filter((l) => lines.some((t) => t.id === l.id))
    const differs = now.some((l) => l.tune && !mine.includes(l) && mine.some((m) => sameWords(m.lyric, l.lyric) && JSON.stringify(m.tune?.notes) !== JSON.stringify(l.tune!.notes)))
    tellPart(section, `Kept.${also.size ? ` Also kept for the same words in ${[...also].join(', ')}.` : ''}${differs ? ' Another line here has the same words and keeps the tune it had.' : ''}`)
  }

  function stateOf(l: Line): string {
    const draft = work.drafts.get(l.id)
    if (draft?.out) return draft.rapped ? 'Sounds rapped: left out' : 'Left out'
    if (draft?.unsure.length) return draft.unsure.length === 1 ? 'Found, with a note to check' : `Found, with ${draft.unsure.length} notes to check`
    if (draft?.hand) return 'Changed, not kept yet'
    if (draft) return draft.heard ? 'Found and heard' : 'Found'
    return !l.tune ? 'No tune' : otherWords(l) ? 'Kept for other words: check it' : 'Kept'
  }

  function lineRow(l: Line, redraw: () => void): HTMLElement {
    const place = h('div', { class: 'tune-edit', hidden: true })
    const open = button([h('span', { class: 'tune-line__words' }, l.lyric), h('span', { class: 'note tune-line__state' })], () => {
      const mine = opened?.line === l.id
      quiet()
      opened?.close()
      if (mine) return
      const { close, renew } = editor(l.id, place)
      open.setAttribute('aria-expanded', 'true')
      place.hidden = false
      opened = {
        line: l.id,
        renew,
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
  function editor(lineId: string, place: HTMLElement): { close: () => void; renew: () => void } {
    const line = () => save().sections.flatMap((s) => s.lines).find((l) => l.id === lineId)!
    const part = () => save().sections.find((s) => s.lines.some((l) => l.id === lineId))!.id
    let notes: TuneNote[] = []
    let by: TuneBy = 'keys'
    let unsure: number[] = []
    let early = 0
    let at = -1
    const load = () => {
      const was = work.drafts.get(lineId)
      const l = line()
      notes = [...(was?.notes ?? l.tune?.notes ?? [])]
      by = was?.by ?? l.tune?.by ?? 'keys'
      unsure = was?.unsure ?? []
      // A kept tune stays where it was heard.
      early = was?.early ?? (l.tune && l.time != null ? l.time - tuneAt(save(), l)! : 0)
      // Opened on the first note in doubt: that is what it was opened for.
      at = notes.length ? (unsure[0] ?? 0) : -1
    }
    load()
    let low = 60
    /** What was tapped on the keys, until Done takes it. */
    let tapped: (() => TuneNote[]) | null = null
    /** Sing it is asking or listening, and the page says so. */
    let singing = false
    /** The keys that are down now. */
    const held = new Map<number, { off: () => void; down: number }>()
    const letGo = () => {
      for (const k of held.values()) k.off()
      held.clear()
    }
    const view = new TuneView(PICTURE, (i) => {
      at = i
      draw()
    })
    const said = h('p', { class: 'note', role: 'status' })
    const picked = h('p', { class: 'note' })
    const row = h('div', { class: 'row' })
    const fix = h('div', { class: 'row' })
    const keys = h('div', { class: 'stack' })
    const first = h('p', { class: 'note' })
    const last = h('div', { class: 'row' })
    place.replaceChildren(view.el, row, picked, fix, keys, said, first, last)

    const put = (x: Partial<Draft>) => work.drafts.set(lineId, { notes, by, out: false, rapped: work.drafts.get(lineId)?.rapped ?? false, unsure, heard: false, hand: true, early, place: '', ...x })
    /** `doubt`: the notes still in doubt. A note put right by hand no longer is, and a line sung or tapped in has none. */
    const change = (next: TuneNote[], doubt: number[] = [], heard = false) => {
      // What is still sounding is the tune as it was: hearing that to the end is not hearing this.
      if (playing) quiet()
      notes = next
      unsure = doubt
      at = Math.min(at, notes.length - 1)
      put({ heard })
      draw()
    }
    const draw = () => {
      view.show(notes, at, unsure)
      const some = notes.length > 0
      const hear = button('Hear it', () => {
        if (singing) said.textContent = ''
        singing = false
        quiet()
        soundIsFor('playback')
        const tones = playTones(inHerOctave(notes), () => {
          const draft = work.drafts.get(lineId)
          if (draft) draft.heard = true
          quiet()
          draw()
        })
        if (!tones) return
        const follow = () => {
          view.playhead(tones.at())
          if (playing) playing.frame = requestAnimationFrame(follow)
        }
        playing = { part: null, tones, music: null, frame: requestAnimationFrame(follow), ended: () => view.playhead(null) }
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
      // Nobody has heard it as it is now.
      const unheard = some && work.drafts.get(lineId)?.heard === false
      first.textContent = unheard ? 'Hear it to the end, then you can keep it.' : ''
      last.replaceChildren(
        button('Keep it', () => {
          keep(part(), [{ id: lineId, by, notes, early }])
        }, { variant: 'primary', disabled: !some || unheard }),
        line().tune
          ? confirmButton('Take the tune away', 'Yes, take it away', () => {
              const at = part()
              let also: string[] = []
              update((x) => {
                also = clearTune(x, lineId)
              })
              work.drafts.delete(lineId)
              drawList()
              tellPart(at, also.length ? `Taken away. Also taken away for the same words in ${also.join(', ')}.` : 'Taken away.')
              // What the app finds for it is offered again.
              if (job || !canFind()) return
              work.result = null
              void find()
            })
          : some
            ? button('Leave this line out', () => {
                put({ out: true, rapped: false })
                opened?.close()
              }, { variant: 'quiet' })
            : '',
      )
    }

    /** The keys: what is tapped, from the first key down to Done, is the line. */
    function tapIt(): void {
      quiet()
      letGo()
      singing = false
      said.textContent = 'Tap the line, in time, and hold each key as long as the note lasts. Then tap Done.'
      soundIsFor('playback')
      const taps: { down: number; up: number; semitone: number }[] = []
      tapped = () => {
        allUp()
        return ringOn(fromKeys(taps, { seconds: null, withMusic: false }))
      }
      const now = () => performance.now() / 1000
      const up = (semitone: number) => {
        const k = held.get(semitone)
        if (!k) return
        held.delete(semitone)
        k.off()
        taps.push({ down: k.down, up: now(), semitone })
        view.show(fromKeys(taps, { seconds: null, withMusic: false }))
      }
      /** A key that goes from the page never comes up by itself. */
      const allUp = () => [...held.keys()].forEach(up)
      const show = () => {
        allUp()
        keys.replaceChildren(
          pianoKeys(low, (semitone) => held.set(semitone, { off: holdTone(semitone), down: now() }), up),
          h(
            'div',
            { class: 'row' },
            button('Lower keys', () => ((low = Math.max(36, low - 12)), show()), { variant: 'quiet' }),
            button('Higher keys', () => ((low = Math.min(72, low + 12)), show()), { variant: 'quiet' }),
            button('Start this line again', () => (letGo(), (taps.length = 0), view.show([])), { variant: 'quiet' }),
            button('Done', () => {
              const next = tapped?.() ?? []
              keys.replaceChildren()
              said.textContent = ''
              tapped = null
              if (!next.length) {
                // The app may have found it meanwhile.
                load()
                return draw()
              }
              by = 'keys'
              at = 0
              early = 0
              // Every note was heard as it was tapped.
              change(next, [], true)
            }, { variant: 'primary' }),
          ),
        )
      }
      show()
    }

    /** Sung twice: a note counts only when both goes say it, and the line only when most of it does. */
    async function singIt(): Promise<void> {
      quiet()
      const go = goes
      letGo()
      tapped = null
      singing = true
      keys.replaceChildren()
      said.textContent = 'The iPad will ask to use the microphone.'
      let mine: Ears
      try {
        mine = await openEars(left.signal, () => {
          ears = null
          singing = false
          said.textContent = 'The microphone stopped. Try again.'
        })
      } catch {
        if (go !== goes || left.signal.aborted) return
        singing = false
        said.textContent = 'The microphone didn’t start. Check that this app may use it in the iPad’s Settings.'
        return
      }
      // Tapped twice, or the line was closed meanwhile.
      if (go !== goes) return mine.close()
      ears = mine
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
      if (!a.length) {
        quiet()
        singing = false
        said.textContent = 'The iPad didn’t hear a tune that time. Try again, a little closer.'
        return
      }
      const b = tuneNotes(await once('Thank you. Now the same once more.'), 0.01)
      if (ears !== mine) return
      quiet()
      singing = false
      const both = agreed(a, b)
      if (!both.notes.length || both.share < AGREE) {
        said.textContent = 'The two goes weren’t alike enough to be sure of the tune. Try again, or use the keys.'
        return
      }
      const gone = a.length - both.notes.length
      said.textContent = `Hear it, and put right any note that is off.${gone > 0 ? ` ${gone === 1 ? 'One note is' : `${gone} notes are`} left out, because the two goes differed there.` : ''}`
      by = 'sung'
      at = 0
      early = 0
      const zero = both.notes[0][0]
      change(both.notes.map(([start, long, semitone]) => [start - zero, long, semitone]))
    }

    draw()
    return {
      close: () => {
        const more = tapped?.() ?? []
        letGo()
        view.destroy()
        // Closed before Done: what was tapped is there, to be heard. Never in place of a tune that was there already.
        if (!more.length || notes.length || work.drafts.has(lineId)) return
        notes = more
        by = 'keys'
        early = 0
        put({})
      },
      // The app has finished looking: what it found for this line shows, unless something was begun here.
      renew: () => {
        if (notes.length || keys.childElementCount || ears) return
        load()
        draw()
      },
    }
  }

  /** The tones over her music (or on their own), each line lighting up as it comes. */
  async function playPart(s: Section, card: HTMLElement, play: HTMLButtonElement, redraw: () => void): Promise<void> {
    opened?.close()
    quiet()
    const go = goes
    const starts = startsOf(s)
    const span = spanOf(s.track)
    const mediaId = save().track.mediaId
    const { from, to } = span ? playRange(span) : { from: 0, to: 0 }
    play.disabled = true
    const music = mediaId && starts && span ? await partMusic(mediaId, from, to) : null
    play.disabled = false
    if (left.signal.aborted || go !== goes || !card.isConnected) return
    soundIsFor('playback')
    // With no music, one line after another with a breath between.
    let then = 0
    const placed = s.lines.flatMap((l, i) => {
      const notes = notesOf(l)
      if (!notes) return []
      const draft = work.drafts.get(l.id)
      const at = music ? Math.max(0, (draft ? starts![i] - draft.early : (tuneAt(save(), l) ?? starts![i])) - from) : then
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
      part: s.id,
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
    // And one that says Stop.
    redraw()
  }

  forgetOld()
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
