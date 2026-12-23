/**
 * Setup as a wizard (version 1.2), about 10 minutes, that can be paused (just leave) and picked up
 * where it was. The app is usable once the first three steps are done: her track, her lines (all in
 * one box) and where each section starts (one play of her track, a tap as each section starts). The
 * rest are optional and can be done later: the mirrored follow-along tapped the same way, line
 * timing (spread evenly as a first guess; tap-along to refine), the beat (worked out from her track
 * and checked against a click: no tapping by hand), and the dates, minutes and her walk-on time.
 * The detailed screens in the grown-ups' area stay for changes later.
 *
 * Version 1.9: one step on screen at a time, each leading to the next: her track, her lines, where
 * each section starts, then the show date. The follow-along, line timing and the beat can wait; they
 * are under "All the steps", which shows every step at once as before. Once a show has been, the date
 * step sets the next one, so her new plan starts from today.
 *
 * Version 1.11: the first three can fill in by themselves. The song's karaoke video can be her music, a
 * button finds her words with their times, and one tap as the first words start lines them all up.
 */
import { go, save, sectionsInOrder, today, update } from '../../app/ctx'
import type { Screen } from '../../app/router'
import { click } from '../../audio/sfx'
import { STANDARD_SECTIONS } from '../../content/narration'
import { detectFromBlob } from '../../media/beat-run'
import type { Player } from '../../media/player'
import { probeDuration, trackPlayer, unloadTrack } from '../../media/track'
import { doubleTempo, halfTempo, nudgeOffset } from '../../model/beat'
import { isDayKey } from '../../model/dates'
import { applySongText, clickTimes, firstLine, fitLines, hasMusic, karaokeOf, lineUp, musicChanged, needsLineUp, parseSongText, setupUsable, songText, stepsDone, useKaraoke } from '../../model/setup'
import { formatTime, spanOf, tapToMediaTime } from '../../model/timing'
import { media, newMediaId } from '../../storage/media'
import { showAhead } from '../../model/song-setup'
import { DEFAULT_HOLIDAY_MINUTES, DEFAULT_SCHOOL_MINUTES, REQUIRED_WIZARD_STEPS, WIZARD_STEPS, type SaveData, type WizardStep } from '../../storage/schema'
import { store } from '../../storage/store'
import { button, filePick } from '../../ui/components'
import { h } from '../../ui/dom'
import { referencePlayer, youTubeIn } from '../../ui/video'
import { field, grownScreen, quietDone, savedNote } from './common'
import { newShowForm } from './new-show'
import { askPersistenceOnce } from './plan'
import { setupDots } from './project'
import { playWhenReady, tapper } from './tapper'
import { wordsFinder } from './found-words'

const STEPS: Record<WizardStep, { title: string; about: string }> = {
  track: { title: 'Her track', about: 'The music with the vocals removed: the song’s karaoke video, or a file on this iPad. About a minute.' },
  lines: { title: 'Her lines', about: 'Found for you, or pasted into one box. About 3 minutes.' },
  starts: { title: 'Where each section starts', about: 'Play her track once and tap as each section starts. About 3 minutes.' },
  follow: { title: 'The mirrored follow-along', about: 'The same again on the mirrored follow-along video, so her dance steps start at each section. Optional.' },
  timing: { title: 'Line timing', about: 'Her lines are spread evenly through each section as a first guess. Tap along to make them exact. Optional.' },
  beat: { title: 'The beat', about: 'Worked out from her track. Check it against a click. Optional.' },
  dates: { title: 'Dates, minutes and her walk-on time', about: 'For a plan counted back from the show, and the countdown before filming. Optional.' },
}

/** The steps in the order they come up, one after the other; the rest are for later. */
const IN_ORDER: readonly WizardStep[] = [...REQUIRED_WIZARD_STEPS, 'dates']
const NEXT_LABEL: Record<WizardStep, string> = {
  track: 'the music',
  lines: 'her lines',
  starts: 'where each section starts',
  dates: 'the show date',
  follow: 'the follow-along',
  timing: 'line timing',
  beat: 'the beat',
}

/**
 * The steps done as things stand: the section starts only when every section is long enough to
 * practise, the date only while there is a show to come (or a grown-up saved it without one).
 */
function stepsNow(d: SaveData): WizardStep[] {
  const done = stepsDone(d)
  const dated = d.show ? showAhead(d, today()) : done.includes('dates')
  const marked = done.includes('starts') && !needsLineUp(d) && d.sections.every((s) => !!spanOf(s.track))
  return WIZARD_STEPS.filter((s) => (s === 'dates' ? dated : s === 'starts' ? marked : done.includes(s)))
}

const allSet = (d: SaveData) => IN_ORDER.every((s) => stepsNow(d).includes(s))

/** What comes after a step: the next one still to do, in order. */
function stepAfter(step: WizardStep): WizardStep | null {
  const done = stepsNow(save())
  const left = (from: readonly WizardStep[]) => from.find((s) => s !== step && !done.includes(s)) ?? null
  if (IN_ORDER.includes(step)) return left(IN_ORDER)
  return left(IN_ORDER) ?? left(WIZARD_STEPS.slice(WIZARD_STEPS.indexOf(step)))
}

const sectionChips = STANDARD_SECTIONS

export const setupWizard: Screen = (root, { query }) => {
  const asked = query.get('step') as WizardStep | null
  const firstOpen = () => WIZARD_STEPS.find((s) => !stepsNow(save()).includes(s)) ?? null
  const wanted = asked && WIZARD_STEPS.includes(asked) ? asked : null
  let open: WizardStep | null = wanted ?? (save().wizard.at && !stepsNow(save()).includes(save().wizard.at!) ? save().wizard.at : firstOpen())
  /** Every step at once: to check or change a song that is all set, or when a grown-up asks for it. */
  let every = !wanted && allSet(save())
  /** Media this screen started, stopped when it changes step or closes. */
  let cleanup: (() => void)[] = []
  const stopAll = () => {
    for (const f of cleanup.splice(0)) f()
  }

  const list = h('div', { class: 'wizard stack' })
  const dots = h('div', { class: 'setup-progress' })
  const onward = h('div', { class: 'setup-onward stack' })
  const foot = h('div', { class: 'row setup-foot' })
  const el = grownScreen(root, 'grownups-setup', save().profile.songName ? `Set up: ${save().profile.songName}` : 'Set up', '/grownups', dots, list, onward, foot)
  quietDone(el)

  function markDone(step: WizardStep, next = true): void {
    update((d) => {
      if (!d.wizard.done.includes(step)) d.wizard.done.push(step)
      if (setupUsable(d)) d.setup.complete = true
    })
    store().flush()
    if (save().setup.complete) void askPersistenceOnce()
    // With every step showing, a finished one just closes; one at a time, the next comes up.
    // A step that finishes late (her track, saving) leaves the one open now alone.
    if (next && open === step) openStep(every ? null : (stepAfter(step) ?? step))
    else draw()
  }

  function openStep(step: WizardStep | null): void {
    stopAll()
    open = step
    update((d) => (d.wizard.at = step))
    draw()
  }

  function draw(): void {
    stopAll()
    if (!open) every = true
    const done = stepsNow(save())
    list.replaceChildren(
      ...WIZARD_STEPS.map((s, i) => {
        const isOpen = s === open
        const required = REQUIRED_WIZARD_STEPS.includes(s)
        const status = done.includes(s) ? 'Done' : required ? 'Needed' : 'Optional'
        const words = [every ? h('span', { class: 'wizard-step__n' }, String(i + 1)) : null, h('span', { class: 'wizard-step__title' }, STEPS[s].title), h('span', { class: 'wizard-step__status' }, status)]
        const head = every ? button(words, () => openStep(isOpen ? null : s), { class: 'wizard-step__head' }) : h('h2', { class: 'wizard-step__head' }, ...words)
        const card = h('section', { class: `wizard-step card${done.includes(s) ? ' is-done' : ''}${isOpen ? ' is-open' : ''}`, 'data-step': s, 'data-required': required ? 'true' : 'false', hidden: !every && !isOpen }, head)
        if (isOpen) card.append(h('p', { class: 'note' }, s === 'starts' && needsLineUp(save()) ? 'Marked already. One tap lines them up with the music.' : STEPS[s].about), BODIES[s]())
        return card
      }),
    )
    dots.replaceChildren(setupDots())
    const ready = allSet(save())
    const next = open && !every ? stepAfter(open) : null
    const later = !!open && !IN_ORDER.includes(open)
    onward.replaceChildren(
      ...(!every && ready && !later ? [h('div', { class: 'setup-ready saved-note', role: 'status' }, h('p', null, 'All set: she can practise this song now.'), h('p', { class: 'note' }, 'Any time later, under All the steps: her follow-along, exact line timing and the beat.'))] : []),
      ...(open && next && done.includes(open) ? [h('div', { class: 'row' }, button(`Next: ${NEXT_LABEL[next]}`, () => openStep(next), { variant: 'primary', class: 'btn--big' }))] : []),
      ...(open && next && !done.includes(open) && !REQUIRED_WIZARD_STEPS.includes(open) ? [h('div', { class: 'row' }, button(`Skip to ${NEXT_LABEL[next]}`, () => openStep(next), { variant: 'quiet' }))] : []),
    )
    foot.replaceChildren(
      button('Back to practice', () => go(save().setup.complete ? '/today' : '/welcome'), { variant: ready || every ? 'primary' : 'quiet' }),
      button(every ? 'One step at a time' : 'All the steps', () => {
        every = !every
        if (!every && !open) open = firstOpen() ?? IN_ORDER[0]
        draw()
      }, { variant: 'quiet' }),
    )
  }

  // ---- 1. Her track ---------------------------------------------------------------------------
  function trackBody(): HTMLElement {
    const t = save().track
    const status = h('div', { class: 'form-status' })
    const pick = filePick('Choose her track from Files', 'track', 'audio/*,video/*,.m4a,.mp3,.wav,.aac,.mp4', async (f) => {
      status.replaceChildren(h('p', { class: 'note' }, 'Loading…'))
      try {
        const db = await media()
        const id = newMediaId('track')
        await db.put({ id, kind: 'track', name: f.name, type: f.type || 'audio/mp4', size: f.size, createdAt: Date.now(), group: '', blob: f })
        const duration = await probeDuration(f)
        const old = save().track.mediaId
        update((d) => {
          // The karaoke video was her music: the words were lined up with that, not with this file (1.11).
          if (d.track.playAlong) musicChanged(d)
          delete d.track.playAlong
          d.track.mediaId = id
          d.track.fileName = f.name
          d.track.duration = duration
        })
        unloadTrack()
        if (old && old !== id) await db.delete(old)
        // The beat, worked out in the background: a first guess until a grown-up checks it.
        void detectFromBlob(f).then((g) => {
          if (!g) return
          update((d) => {
            if (!d.wizard.done.includes('beat')) d.tempo = { bpm: g.bpm, offset: g.offset }
          })
          if (open === 'beat') draw()
        })
        markDone('track')
      } catch (err) {
        console.warn('[solostudio] track load failed', err)
        status.replaceChildren(h('p', { class: 'import-error' }, 'That file could not be stored. Try an .m4a or .mp3 file.'))
      }
    })
    if (!hasMusic(t)) pick.classList.add('btn--primary')
    const playing = !t.mediaId && hasMusic(t)
    // The karaoke video found for the song: her music with no file to find (1.11).
    const karaoke = !hasMusic(t) && karaokeOf(save())
      ? button('Use the karaoke video', () => {
          update((d) => void useKaraoke(d))
          markDone('track')
        })
      : null
    return h(
      'div',
      { class: 'stack' },
      h('p', { class: 'track-file' }, t.mediaId ? `${t.fileName}${t.duration ? ` (${formatTime(t.duration)})` : ''}` : playing ? 'The song’s karaoke video is her music.' : 'No track loaded yet.'),
      playing || karaoke ? h('p', { class: 'note' }, 'The karaoke video needs the internet, and YouTube may show an advert first. A file works anywhere: add one any time.') : null,
      h('div', { class: 'row' }, pick, karaoke),
      status,
    )
  }

  // ---- 2. Her lines ---------------------------------------------------------------------------
  function linesBody(): HTMLElement {
    const box = h('textarea', {
      name: 'songText',
      rows: 14,
      spellcheck: 'false',
      autocapitalize: 'off',
      placeholder: ['[Verse 1]', 'Line 1 of Verse 1', 'Line 2 of Verse 1', '= Meaning of Line 2 of Verse 1', '', '[Chorus]', 'Line 1 of Chorus', 'Line 2 of Chorus'].join('\n'),
    }) as HTMLTextAreaElement
    box.value = songText(sectionsInOrder())
    const insert = (name: string) => {
      const at = box.selectionStart ?? box.value.length
      const before = box.value.slice(0, at)
      const lead = before && !before.endsWith('\n') ? '\n' : ''
      const text = `${lead}[${name}]\n`
      box.value = before + text + box.value.slice(at)
      box.focus()
      box.setSelectionRange(at + text.length, at + text.length)
    }
    const custom = h('input', { name: 'customSection', type: 'text', placeholder: 'A custom name', autocomplete: 'off' }) as HTMLInputElement
    const status = h('div', { class: 'form-status' })
    // Only for a song with no words yet: what she has done in a section is never replaced (1.11).
    const finder = save().sections.length
      ? null
      : wordsFinder({
          song: save().profile.songName,
          onFound: () => {
            if (setupUsable(save())) markDone('lines', false)
            openStep(hasMusic(save().track) ? 'starts' : 'track')
          },
        })
    return h(
      'div',
      { class: 'stack' },
      finder,
      h('p', { class: 'note' }, 'Each section’s name goes in square brackets on its own line, with its lines under it. Under any line, a line starting with = is what it means (that marks a Korean line, written the way it sounds). Tap a name to add it where the cursor is.'),
      h('div', { class: 'section-chips row' }, ...sectionChips.map((n) => button(n, () => insert(n), { variant: 'chip' })), custom, button('Add this name', () => custom.value.trim() && insert(custom.value.trim()), { variant: 'quiet' })),
      box,
      status,
      h(
        'div',
        { class: 'row' },
        button('Save her lines', () => {
          const r = parseSongText(box.value)
          if (r.problems.length) return status.replaceChildren(...r.problems.map((p) => h('p', { class: 'import-error' }, p)))
          update((d) => (d.sections = applySongText(d, r.sections, new Date())))
          const count = r.sections.reduce((a, s) => a + s.lines.length, 0)
          status.replaceChildren(savedNote(`Saved: ${r.sections.length} sections, ${count} lines.`))
          if (count) markDone('lines')
        }, { variant: 'primary' }),
      ),
    )
  }

  // ---- 3 and 4. Tapping where each section starts (her track, or the follow-along): see tapper.ts --
  function startsBody(): HTMLElement {
    const d = save()
    if (!hasMusic(d.track)) {
      const marked = d.sections.length > 0 && d.sections.every((s) => !!spanOf(s.track))
      return h('p', { class: 'note' }, marked ? 'Every section has its start. To change them, load her track on this iPad first (step 1).' : 'Load her track first (step 1).')
    }
    const sections = sectionsInOrder()
    if (!sections.length) return h('p', { class: 'note' }, 'Add her lines first (step 2).')
    const box = h('div', { class: 'player-area' })
    const player = d.track.mediaId ? trackPlayer(d.track.mediaId) : youTubeIn(box, d.track.standInYoutubeId)
    cleanup.push(() => player.destroy())
    if (needsLineUp(d)) return lineUpBody(player, box)
    const ids = sections.map((s) => s.id)
    // Two taps under a second apart leave a section too short to practise (a double tap, usually).
    const tooShort = () => sectionsInOrder().filter((x) => x.track.start != null && !spanOf(x.track)).map((x) => x.name)
    const short = tooShort()
    const taps = tapper({
      player,
      box,
      playLabel: d.track.mediaId ? 'Play her track' : 'Play the music',
      sections,
      duration: () => save().track.duration ?? player.duration(),
      marks: () => ids.map((id) => save().sections.find((s) => s.id === id)?.track ?? { start: null, end: null }),
      save: (marks) => {
        update((s) => {
          ids.forEach((id, i) => {
            const sec = s.sections.find((x) => x.id === id)
            if (!sec) return
            sec.track = marks[i]
            // Line timing: the exact times if they came with the words, else a first guess, evenly spread.
            const span = spanOf(sec.track)
            if (span) fitLines(sec.lines.map((l) => l.time), span).forEach((t, k) => (sec.lines[k].time = t))
          })
        })
        if (!marks.every((m) => m.start != null)) return
        if (tooShort().length) draw()
        else markDone('starts', false)
      },
    })
    return h('div', { class: 'stack' }, short.length ? h('p', { class: 'import-error', role: 'status' }, `${short.join(', ')}: under a second long, so it can’t be practised. Tap them again.`) : null, lined ? savedNote(lined) : null, d.track.mediaId ? null : h('p', { class: 'note' }, 'If an advert plays first, wait for the song before you tap.'), taps, firstLine(d) && save().wizard.done.includes('timing') ? h('div', { class: 'row' }, button('Line the words up again', () => {
      update(musicChanged)
      draw()
    }, { variant: 'quiet' })) : null)
  }

  /** What the last line-up did, said once above the sections. */
  let lined = ''

  /** Everything is marked already: one tap, as the first words start, moves it all to fit this music (1.11). */
  function lineUpBody(player: Player, box: HTMLElement): HTMLElement {
    const first = firstLine(save())!
    const done = (at: number | null) => {
      update((d) => {
        if (at == null) delete d.wizard.lineUp
        else lineUp(d, at, save().track.duration ?? player.duration())
      })
      const by = at == null ? 0 : Math.round((at - first.at) * 10) / 10
      lined = at == null ? 'Kept as they are. Tap Hear it on one or two to check.' : `Lined up${by ? `: every section moved ${Math.abs(by)} seconds ${by > 0 ? 'later' : 'earlier'}` : ''}. Tap Hear it on one or two to check.`
      markDone('starts', false)
      lined = ''
    }
    const play = button('Play the music', () => (player.playing() ? player.pause() : player.play()), { variant: 'primary' })
    playWhenReady(play, player)
    // Only while the song itself is playing: before that, or during a YouTube advert, a tap would move everything wrongly.
    const now = button('The words start now', () => player.playing() && done(tapToMediaTime(player.time(), player.rate())), { class: 'tap-big', variant: 'primary', disabled: true })
    const watch = window.setInterval(() => {
      const on = player.playing()
      now.disabled = !on
      play.textContent = on ? 'Pause' : 'Play the music'
    }, 100)
    cleanup.push(() => window.clearInterval(watch))
    return h(
      'div',
      { class: 'stack line-up' },
      h('p', null, 'Play the music and tap once, right when this would start:'),
      h('p', { class: 'line-up__first' }, first.text),
      h('div', { class: 'row tap-starts' }, play, now),
      save().track.mediaId ? null : h('p', { class: 'note' }, 'If an advert plays first, wait for the song.'),
      box,
      h('div', { class: 'row' }, button('Keep them as they are', () => done(null), { variant: 'quiet' })),
    )
  }

  function followBody(): HTMLElement {
    const ref = save().refs.find((r) => r.role === 'mirrored' && (r.kind === 'youtube' ? !!r.youtubeId : !!r.mediaId)) ?? save().refs.find((r) => r.kind === 'local' && r.mirror && r.mediaId)
    if (!ref) return h('p', { class: 'note' }, 'There is no mirrored follow-along video. Add one in Videos.')
    const sections = sectionsInOrder()
    if (!sections.length) return h('p', { class: 'note' }, 'Add her lines first (step 2).')
    const box = h('div', { class: 'player-area' })
    const player = referencePlayer(box, ref)
    cleanup.push(() => player.destroy())
    const ids = sections.map((s) => s.id)
    return h(
      'div',
      { class: 'stack' },
      tapper({
        player,
        box,
        playLabel: 'Play the video',
        sections,
        duration: () => player.duration(),
        marks: () => ids.map((id) => save().sections.find((s) => s.id === id)?.refs[ref.id] ?? { start: null, end: null }),
        save: (marks) => {
          update((s) => ids.forEach((id, i) => {
            const sec = s.sections.find((x) => x.id === id)
            if (sec) sec.refs[ref.id] = marks[i]
          }))
          if (marks.every((m) => m.start != null)) markDone('follow', false)
        },
      }),
      karaokeTaps(),
    )
  }

  /** The same one-pass taps on the karaoke videos (1.4, optional): their rap rungs then start at her section. */
  function karaokeTaps(): HTMLElement | null {
    const refs = save().refs.filter((r) => (r.role === 'voiceGuide' || r.role === 'karaoke') && (r.kind === 'youtube' ? !!r.youtubeId : !!r.mediaId))
    if (!refs.length) return null
    return h(
      'div',
      { class: 'stack' },
      h('p', { class: 'note' }, 'Optional: tap the same starts on the karaoke videos, so her rap steps on them start right at each section. Without it, those steps open the video in her practice room.'),
      h('div', { class: 'row' }, ...refs.map((r) => button(`Tap section starts on ${r.label}`, () => go(`/grownups/taps/${r.id}`), { variant: 'quiet' }))),
    )
  }

  // ---- 5. Line timing ----------------------------------------------------------------------------
  function timingBody(): HTMLElement {
    const sections = sectionsInOrder().filter((s) => s.lines.length)
    return h(
      'div',
      { class: 'stack' },
      h('p', null, 'For lines that light up exactly with her rap, tap along once for each section (in Sections). Until then they are spread evenly, which is fine to start with.'),
      ...sections.map((s) => h('div', { class: 'row' }, h('span', null, s.name), button('Tap along', () => go(`/grownups/section/${s.id}`), { variant: 'quiet', label: `Tap along: ${s.name}` }))),
      h('div', { class: 'row' }, button('Keep the even spread for now', () => markDone('timing'), { variant: 'primary' })),
    )
  }

  // ---- 6. The beat --------------------------------------------------------------------------------
  function beatBody(): HTMLElement {
    const d = save()
    if (!d.track.mediaId) return h('p', { class: 'note' }, hasMusic(d.track) ? 'The beat is worked out from a music file. With the karaoke video, tap it by hand in Tempo and counts.' : 'Load her track first (step 1); the beat is worked out from it.')
    const wrap = h('div', { class: 'stack' })
    let t = d.tempo.bpm && d.tempo.offset != null ? { bpm: d.tempo.bpm, offset: d.tempo.offset } : null
    const player = trackPlayer(d.track.mediaId)
    let ticker = 0
    const stopClick = () => {
      window.cancelAnimationFrame(ticker)
      player.pause()
    }
    cleanup.push(() => {
      stopClick()
      player.destroy()
    })
    const show = () => {
      if (!t) {
        wrap.replaceChildren(
          h('p', null, 'Working out the beat from her track…'),
          h('p', { class: 'note' }, 'If nothing comes up, the tempo can be tapped by hand in Tempo and counts.'),
        )
        return
      }
      const cur = t
      const playBtn = button('Play with a click', () => {
        if (player.playing()) {
          stopClick()
          playBtn.textContent = 'Play with a click'
          return
        }
        const from = Math.max(0, cur.offset - 1)
        player.seek(from)
        player.setRate(1)
        player.play()
        playBtn.textContent = 'Stop'
        let last = from
        const loop = () => {
          const now = player.time()
          if (t) for (const c of clickTimes(t, last, now)) if (c.at > last) click(c.one)
          last = now
          if (player.playing()) ticker = window.requestAnimationFrame(loop)
        }
        ticker = window.requestAnimationFrame(loop)
      }, { variant: 'primary' })
      const set = (next: { bpm: number; offset: number }) => {
        t = { bpm: Math.round(next.bpm * 10) / 10, offset: Math.max(0, Math.round(next.offset * 1000) / 1000) }
        const playing = player.playing()
        stopClick()
        show()
        if (playing) (wrap.querySelector('button.btn--primary') as HTMLButtonElement | null)?.click()
      }
      wrap.replaceChildren(
        h('p', { class: 'beat-line' }, h('span', { class: 'beat-bpm' }, String(Math.round(cur.bpm))), ' beats a minute, the first 1 at ', h('span', { class: 'beat-one' }, formatTime(cur.offset))),
        h('p', { class: 'note' }, 'Play it: the high click should land on each 1 and the low clicks on the beats in between. If it is twice as fast or slow, use Half or Double; if the 1 is off, move it.'),
        h('div', { class: 'row' }, playBtn),
        h(
          'div',
          { class: 'row' },
          button('Half', () => set(halfTempo(cur)), { variant: 'quiet' }),
          button('Double', () => set(doubleTempo(cur)), { variant: 'quiet' }),
          button('The 1 is earlier', () => set(nudgeOffset(cur, -0.05)), { variant: 'quiet' }),
          button('The 1 is later', () => set(nudgeOffset(cur, 0.05)), { variant: 'quiet' }),
        ),
        h(
          'div',
          { class: 'row' },
          button('That’s the beat', () => {
            const ok = t
            stopClick()
            if (!ok) return
            update((s) => (s.tempo = { bpm: ok.bpm, offset: ok.offset }))
            markDone('beat')
          }, { variant: 'primary' }),
        ),
      )
    }
    show()
    if (!t) {
      void (async () => {
        const rec = await (await media()).get(d.track.mediaId!)
        const g = rec ? await detectFromBlob(rec.blob) : null
        if (g) {
          t = { bpm: g.bpm, offset: g.offset }
          update((s) => (s.tempo = { bpm: g.bpm, offset: g.offset }))
          if (open === 'beat') show()
        } else wrap.replaceChildren(h('p', null, 'The beat couldn’t be worked out from this track. Tap it by hand in Tempo and counts instead.'))
      })()
    }
    return wrap
  }

  // ---- 7. Dates, minutes and her walk-on time --------------------------------------------------------
  function datesBody(): HTMLElement {
    const d = save()
    // Once a show has been, a new date is a new show: the old one is kept as past, her plan starts again today.
    if (d.show && !showAhead(d, today())) {
      return h('div', { class: 'stack' }, h('p', null, `${d.show.name} was on ${d.show.date}. Set the next show, and her plan starts again from today.`), newShowForm(() => markDone('dates', false)))
    }
    const input = (name: string, value: string, type = 'text', extra: Record<string, string | number> = {}) => h('input', { name, type, value, autocomplete: 'off', ...extra }) as HTMLInputElement
    const performerName = input('performerName', d.profile.name)
    const showName = input('showName', d.show?.name ?? '')
    const showDate = input('showDate', d.show?.date ?? '', 'date')
    const holidayStart = input('holidayStart', d.plan?.holidayStart ?? '', 'date')
    const holidayEnd = input('holidayEnd', d.plan?.holidayEnd ?? '', 'date')
    const schoolMinutes = input('schoolMinutes', String(d.plan?.schoolMinutes ?? DEFAULT_SCHOOL_MINUTES), 'number', { min: 15, max: 180, step: 5, inputmode: 'numeric' })
    const holidayMinutes = input('holidayMinutes', String(d.plan?.holidayMinutes ?? DEFAULT_HOLIDAY_MINUTES), 'number', { min: 15, max: 240, step: 5, inputmode: 'numeric' })
    const walkOn = input('walkOnSeconds', String(d.showtime.walkOnSeconds), 'number', { min: 3, max: 30, step: 1, inputmode: 'numeric' })
    const status = h('div', { class: 'form-status' })
    return h(
      'div',
      { class: 'stack' },
      h(
        'div',
        { class: 'form-grid' },
        field('Her name (shown as “Hi, …!”)', performerName),
        field('Show name', showName, 'For example: Showcase'),
        field('Show date', showDate),
        field('Holidays start', holidayStart, 'Leave empty if there are none before the show.'),
        field('Holidays end (optional)', holidayEnd),
        field('Minutes on a school day', schoolMinutes),
        field('Minutes on a holiday', holidayMinutes),
        field('Her walk-on time (seconds)', walkOn, 'From the iPad to her spot: the countdown before filming and Showtime’s walk-on.'),
      ),
      status,
      h(
        'div',
        { class: 'row' },
        button('Save dates', () => {
          const date = showDate.value
          const minutes = (el: HTMLInputElement, def: number) => Math.min(240, Math.max(15, Math.round(Number(el.value) || def)))
          const walk = Math.min(30, Math.max(3, Math.round(Number(walkOn.value) || 5)))
          update((s) => {
            s.profile.name = performerName.value.trim()
            s.showtime.walkOnSeconds = walk
            if (isDayKey(date)) {
              s.show = { name: showName.value.trim() || 'the show', date }
              s.plan = {
                startDate: s.plan?.startDate && s.plan.startDate <= today() ? s.plan.startDate : today(),
                holidayStart: isDayKey(holidayStart.value) ? holidayStart.value : null,
                holidayEnd: isDayKey(holidayEnd.value) ? holidayEnd.value : null,
                schoolMinutes: minutes(schoolMinutes, DEFAULT_SCHOOL_MINUTES),
                holidayMinutes: minutes(holidayMinutes, DEFAULT_HOLIDAY_MINUTES),
                lightWeekday: s.plan?.lightWeekday ?? 6,
              }
            }
          })
          status.replaceChildren(savedNote(isDayKey(date) ? 'Saved. Today’s plan counts back from the show.' : 'Saved. Add a show date any time for a plan counted back from it.'))
          markDone('dates', false)
        }, { variant: 'primary' }),
      ),
    )
  }

  const BODIES: Record<WizardStep, () => HTMLElement> = { track: trackBody, lines: linesBody, starts: startsBody, follow: followBody, timing: timingBody, beat: beatBody, dates: datesBody }

  // Every part of the wizard's own players goes when it closes.
  if (open) update((d) => (d.wizard.at = open))
  draw()
  return () => stopAll()
}

/** The grown-ups' home button for the wizard. */
export function setupButtonLabel(): string {
  const d = save()
  if (!stepsDone(d).length) return 'Set up (about 10 minutes)'
  return allSet(d) ? 'Set up: check or change' : 'Carry on setting up'
}
