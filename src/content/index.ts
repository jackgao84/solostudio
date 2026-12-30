/**
 * All kid-facing text, gathered for REVIEW.md and the copy checks: KID_COPY, phases and blocks,
 * ladders and rungs, routines, reflection choices, the sources' names and the lessons.
 */
import { BLOCK_COPY, DANCE_PHASE_ABOUT, DRILL_COPY, PHASE_COPY } from './blocks'
import { KID_COPY } from './kid'
import { LADDER_COPY, RAP_GUIDE_STEP_COPY, RAP_VIDEO_STEP_COPY, STEP_COPY } from './ladders'
import { SECTION_LESSON_COPY } from './learn'
import { LESSONS } from './lessons'
import { MOVES, MOVE_GROUPS } from './moves'
import { WENT_WELL, WORK_ON } from './reflect'
import { ROUTINES } from './routines'

export interface KidString {
  /** REVIEW.md group id. */
  group: string
  /** Sub-heading within the group ('' for none). */
  sub: string
  /** Where it lives, e.g. "kid.today.countdown". Unique. */
  where: string
  text: string
}

export const KID_GROUPS: readonly { id: string; title: string; about: string }[] = [
  { id: 'who', title: 'Who’s practising?', about: 'Version 1.6: with two or more children on the iPad, the app opens here. A big tile for each child, with the name and colour a grown-up typed on the iPad, and a Switch button on Today.' },
  { id: 'songs', title: 'My songs', about: 'Version 1.6: each child’s song library. They pick the song they are working on; each song keeps its own track, lines, videos, lessons and parts. Version 1.17: their songs are the first thing on home, with the parts of the one they are on.' },
  { id: 'welcome', title: 'Welcome and the grown-ups’ button', about: 'The first screen on a new iPad (the practice room needs no setup), and the press-and-hold button.' },
  { id: 'nav', title: 'Buttons that appear everywhere', about: 'The buttons for getting around, and the "new version" button on Today.' },
  { id: 'today', title: 'Today', about: 'Her day: the countdown, the phase, the blocks, moving blocks, checks that are due.' },
  { id: 'home', title: 'Home: today’s lessons and her lesson path', about: 'The top of the home page (her songs and their parts, then Start, the D-day while a show is coming, today’s lessons), then the next few lessons on her path; the whole path opens with a tap.' },
  { id: 'learn', title: 'A section lesson', about: 'One of her sections on one ladder: its intro, its video, its steps, and what it says when setup hasn’t covered something yet.' },
  { id: 'plan', title: 'Phases and blocks', about: 'The names of the plan’s phases and the day’s blocks.' },
  { id: 'block', title: 'Inside a block', about: 'The screen for one block: the gentle timer and what to practise.' },
  { id: 'routines', title: 'Warm-up, water and cool-down', about: 'The steps shown in those blocks.' },
  { id: 'ladders', title: 'The three ladders', about: 'Each ladder and each rung, with the one-line how-to shown on the practice screen.' },
  { id: 'practice', title: 'Practising', about: 'The practice screen: buttons, notes, speeds and what she sees when a video won’t play.' },
  { id: 'drills', title: 'Start anywhere and jump back in', about: 'The two drills from the together phase on: a random part with a count-in, and keeping going when the music drops out or skips.' },
  { id: 'stage', title: 'Her stage', about: 'Naming her stage and choosing its colours and her light stick’s colour.' },
  { id: 'listen', title: 'The listening run', about: 'On light days: her track with no words on screen while she imagines performing it, eyes closed.' },
  { id: 'session', title: 'The guided session', about: 'Start today’s practice: the buttons she taps between reps.' },
  { id: 'sing', title: 'Singing', about: 'Copy the tune and Learn the tune (1.16): soft tones, then her turn, and always one line of words after it. At most two places are pointed out, with the way the tune goes (higher or lower) and never how well she did. When the app isn’t sure, it says one of the lines that claim nothing. Then Sing and record (1.20): one page and one red button. She stops when she likes, hears herself, and saves it if she wants to. The same words are on the practice steps, where her voice is recorded by itself. {section} is a section’s name; {mic} is what the iPad calls the microphone.' },
  { id: 'sounds', title: 'Sounds', about: 'Her volume and mute for the spoken cues and the sound effects.' },
  { id: 'tour', title: 'The first-run tour', about: 'Five short slides, about 30 seconds, offered on Today the first time.' },
  { id: 'cues', title: 'Spoken cues', about: 'What the coach says out loud (recorded; a custom section name is said in the iPad’s own voice). Only between reps, never over a video or her track.' },
  { id: 'sections', title: 'Her sections', about: 'The list of sections and each section’s page.' },
  { id: 'quiz', title: 'Quick tests', about: 'Missing words and counts from memory.' },
  { id: 'showtime', title: 'Showtime', about: 'The whole track from the top, with no stopping.' },
  { id: 'reflect', title: 'Looking back', about: 'After Showtime, a clip or performing for family: one thing that went well, one to work on.' },
  { id: 'record', title: 'Recording', about: 'The camera, recording beside the reference, and the note when an older clip is deleted.' },
  { id: 'clips', title: 'Her clips', about: 'The list of clips kept on the iPad, and adding a video from Photos. {part} is a section’s name, or the whole routine.' },
  { id: 'inTime', title: 'Watch in time', about: 'Version 1.14: her video beside the demo at the same moment of the song, and matching the two by one move when the app can’t tell.' },
  { id: 'moments', title: 'Moments to watch again', about: 'Version 1.15: when her video and the dance have played side by side, up to three buttons for moments worth watching again. One tap plays that moment slowly in both. A button names what to watch, never what is different or how well she did; when the app isn’t sure of anything, there is nothing here at all. The second title is for her video beside another one of her own, which the last button offers when the dance is only on YouTube.' },
  { id: 'voice', title: 'The singer’s voice', about: 'Version 1.4: wherever her track plays, the singer’s voice from the guide file a grown-up loaded, at Off, Light or Full. {singer} is the name a grown-up types on the iPad. With no guide file, one line for a grown-up instead.' },
  { id: 'narrator', title: 'The coach’s voice', about: 'The buttons for the coach reading a lesson aloud.' },
  { id: 'video', title: 'Her own loop', about: 'Looping any bit of a video or her track herself: tap Loop start and Loop end while it plays, then nudge either end.' },
  { id: 'room', title: 'The practice room', about: 'Practice that needs no setup: any video or her track, her own loop with the count-in, and her parts (saved loops she names, ticks at 50, 75 and 100% speed, renames or deletes).' },
  { id: 'showDay', title: 'Show day', about: 'Version 1.5: on the show date, home is this calm page instead of the plan. Five steps in order: the warm-up, one marking run with her track, the walk-on and bow with no music, the breathing circle, and “I’m excited”. A grown-up can open it early to try it.' },
  { id: 'afterShow', title: 'After the show', about: 'Version 1.5: from the day after the show date, home celebrates what she did to get there (days practised, parts learned, stage lights; only counts above zero, never a score), asks once for one thing that went well and one to work on, and a grown-up can press and hold to set the next show.' },
  { id: 'lessons', title: 'Lessons', about: 'The eight skill lessons, in full, each read aloud by the coach word for word, with its “try it” and the line that puts her teachers first.' },
  { id: 'moves', title: 'Moves', about: 'Version 1.9: sixteen skills for any song, in four groups. Each has a few short steps beside a video, something to try, and the line that puts her teachers first (not repeated here). She ticks the ones she has done.' },
]

const human = (key: string) => key.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase())

export function kidStrings(): KidString[] {
  const out: KidString[] = []
  for (const [group, entries] of Object.entries(KID_COPY)) {
    for (const [key, text] of Object.entries(entries as Record<string, string>)) out.push({ group, sub: '', where: `kid.${group}.${key}`, text })
  }
  for (const [phase, c] of Object.entries(PHASE_COPY)) {
    out.push({ group: 'plan', sub: 'Phases', where: `phase.${phase}.name`, text: c.name })
    out.push({ group: 'plan', sub: 'Phases', where: `phase.${phase}.about`, text: c.about })
  }
  // Version 1.6: a dance routine's own phase lines (where they differ).
  for (const [phase, about] of Object.entries(DANCE_PHASE_ABOUT)) {
    if (about !== PHASE_COPY[phase as keyof typeof PHASE_COPY].about) out.push({ group: 'plan', sub: 'Phases, dance routine', where: `phase.${phase}.danceAbout`, text: about })
  }
  for (const [type, c] of Object.entries(BLOCK_COPY)) {
    out.push({ group: 'plan', sub: 'Blocks', where: `block.${type}.title`, text: c.title })
    out.push({ group: 'plan', sub: 'Blocks', where: `block.${type}.how`, text: c.how })
  }
  for (const [drill, c] of Object.entries(DRILL_COPY)) {
    out.push({ group: 'plan', sub: 'Drills', where: `drill.${drill}.title`, text: c.title })
    out.push({ group: 'plan', sub: 'Drills', where: `drill.${drill}.how`, text: c.how })
  }
  for (const [id, r] of Object.entries(ROUTINES)) {
    out.push({ group: 'routines', sub: r.title, where: `routine.${id}.title`, text: r.title })
    r.steps.forEach((s, i) => out.push({ group: 'routines', sub: r.title, where: `routine.${id}.${i + 1}`, text: s }))
  }
  for (const [ladder, c] of Object.entries(LADDER_COPY)) {
    out.push({ group: 'ladders', sub: c.name, where: `ladder.${ladder}.name`, text: c.name })
    out.push({ group: 'ladders', sub: c.name, where: `ladder.${ladder}.about`, text: c.about })
    for (const [id, s] of Object.entries(STEP_COPY).filter(([id]) => id.startsWith(`${ladder}-`))) {
      out.push({ group: 'ladders', sub: c.name, where: `step.${id}.name`, text: s.name })
      out.push({ group: 'ladders', sub: c.name, where: `step.${id}.how`, text: s.how })
    }
  }
  for (const [source, s] of Object.entries(RAP_VIDEO_STEP_COPY)) {
    out.push({ group: 'ladders', sub: 'Rap with the karaoke videos (no guide file)', where: `rapVideo.${source}.name`, text: s.name })
    out.push({ group: 'ladders', sub: 'Rap with the karaoke videos (no guide file)', where: `rapVideo.${source}.how`, text: s.how })
  }
  for (const [id, s] of Object.entries(RAP_GUIDE_STEP_COPY)) {
    out.push({ group: 'ladders', sub: 'Rap with the guide file', where: `rapGuide.${id}.name`, text: s.name })
    out.push({ group: 'ladders', sub: 'Rap with the guide file', where: `rapGuide.${id}.how`, text: s.how })
  }
  for (const [ladder, c] of Object.entries(SECTION_LESSON_COPY)) {
    c.intro.forEach((t, i) => out.push({ group: 'learn', sub: `${human(ladder)} lessons`, where: `learn.${ladder}.${i + 1}`, text: t }))
  }
  WENT_WELL.forEach((t, i) => out.push({ group: 'reflect', sub: 'One thing that went well', where: `reflect.wentWell.${i + 1}`, text: t }))
  WORK_ON.forEach((t, i) => out.push({ group: 'reflect', sub: 'One thing to work on next', where: `reflect.workOn.${i + 1}`, text: t }))
  for (const l of LESSONS) {
    out.push({ group: 'lessons', sub: l.title, where: `lesson.${l.id}.title`, text: l.title })
    l.paragraphs.forEach((p, i) => out.push({ group: 'lessons', sub: l.title, where: `lesson.${l.id}.${i + 1}`, text: p }))
    out.push({ group: 'lessons', sub: l.title, where: `lesson.${l.id}.tryIt`, text: l.tryIt })
    out.push({ group: 'lessons', sub: l.title, where: `lesson.${l.id}.teachersFirst`, text: l.teachersFirst })
  }
  for (const g of MOVE_GROUPS) {
    out.push({ group: 'moves', sub: g.title, where: `moveGroup.${g.id}.title`, text: g.title })
    out.push({ group: 'moves', sub: g.title, where: `moveGroup.${g.id}.about`, text: g.about })
    for (const m of MOVES.filter((x) => x.group === g.id)) {
      out.push({ group: 'moves', sub: m.title, where: `move.${m.id}.title`, text: m.title })
      out.push({ group: 'moves', sub: m.title, where: `move.${m.id}.what`, text: m.what })
      m.steps.forEach((t, i) => out.push({ group: 'moves', sub: m.title, where: `move.${m.id}.${i + 1}`, text: t }))
      out.push({ group: 'moves', sub: m.title, where: `move.${m.id}.tryIt`, text: m.tryIt })
    }
  }
  // Keep each group together, in KID_GROUPS order.
  const order = new Map(KID_GROUPS.map((g, i) => [g.id, i]))
  return out
    .map((s, i) => ({ s, i }))
    .sort((a, b) => (order.get(a.s.group) ?? 99) - (order.get(b.s.group) ?? 99) || a.i - b.i)
    .map((x) => x.s)
}

export { human }
