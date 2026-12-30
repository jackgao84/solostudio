/**
 * The save document: everything the app keeps except media (her track, local videos and clips live
 * in IndexedDB, see media.ts). One JSON document under KEYS.save, versioned.
 *
 * Nothing here grades her: there are no scores, points, streaks or percentages. A step is either
 * ticked ("I did it") or not yet.
 */
import { DEFAULT_REFS } from '../content/references'

/**
 * 1: version 1.0. 2: version 1.1 (stage, sounds, Showtime routine, notes, practice log, tour, celebrations).
 * 3: version 1.2 (narration, her lessons, the setup wizard). 4: version 1.3 (her own parts).
 * 5: version 1.4 (the two karaoke videos, and the guide: the singer's voice in time with her track).
 * 6: version 1.5 (practice days kept after the practice log lets them go, and her notes after a show).
 * 7: version 1.6 (a song library, and a routine type for each child; each child's save is one of these).
 */
export const CURRENT_SCHEMA_VERSION = 7

export type Lang = 'en' | 'ko'

/** One rap line, typed on the iPad by a grown-up. Korean lines are written in English letters by sound. */
export interface Line {
  id: string
  lyric: string
  lang: Lang
  /** Optional meaning line (for Korean lines). */
  meaning: string
  /** Word indices after which she breathes (a breath mark sits in the gap after word i). */
  breaths: number[]
  /** When the line starts on her track, in seconds (from tap-along); null until timed. */
  time: number | null
  /** Its tune, once a grown-up has heard it and kept it (version 1.16). A rapped line has none. */
  tune?: LineTune
}

/** One note of a tune (version 1.16): seconds from the line's start, seconds long, and the note as a whole MIDI semitone. */
export type TuneNote = [start: number, length: number, semitone: number]
/** Found in the voice on its own, by taking her track out of the full song, sung in by a grown-up, or tapped on the keys. */
export const TUNE_BY = ['voice', 'taken', 'sung', 'keys'] as const
export type TuneBy = (typeof TUNE_BY)[number]

/** A line's tune (version 1.16). Its notes count from `at`, not from the line's time, so tapping the line again never moves them. */
export interface LineTune {
  by: TuneBy
  notes: TuneNote[]
  /** Where the line started on the music when it was kept; null when it had no time. */
  at: number | null
  /** Which music that was (see tuneMusic in src/model/tunes-kept.ts). */
  on: string
  /** The line's words then, so that other words put there later are noticed. */
  words?: string
}

/** Start and end of a section on one source, in that source's seconds. */
export interface Marks {
  start: number | null
  end: number | null
}

export interface Section {
  id: string
  name: string
  lines: Line[]
  /** Where the section is on her track. */
  track: Marks
  /** Where the section is on each reference, by reference id. */
  refs: Record<string, Marks>
  createdAt: string
  /** Its lines' times are only a first guess, spread evenly (true), or were tapped along or came with the words (false). An older save doesn't say (version 1.16). */
  guessed?: boolean
}

/**
 * 'voiceGuide' and 'karaoke' (version 1.4): the singer's voice turned down low, and no voice at all.
 * 'added' (1.4): any YouTube video a grown-up added under a name they chose. 'local': a video from the iPad.
 */
export type RefRole = 'listen' | 'original' | 'performance' | 'mirrored' | 'tutorialFull' | 'tutorialParts' | 'slow' | 'voiceGuide' | 'karaoke' | 'added' | 'local'
export const REF_ROLES: readonly RefRole[] = ['listen', 'original', 'performance', 'mirrored', 'tutorialFull', 'tutorialParts', 'slow', 'voiceGuide', 'karaoke', 'added', 'local']
/** A video's name (what the practice room calls it) is kept this short. */
export const VIDEO_NAME_MAX = 40

export interface Reference {
  id: string
  role: RefRole
  /** The grown-up's name for it. */
  label: string
  kind: 'youtube' | 'local'
  /** YouTube video id (kind youtube). */
  youtubeId: string
  /** IndexedDB media id (kind local). */
  mediaId: string | null
  fileName: string
  /** Plays in time with the music, so lyrics and counts can follow it through the section marks. */
  synced: boolean
  /** A YouTube video that is already mirrored (never flipped by the app). */
  alreadyMirrored: boolean
  /** A local video shown mirrored. */
  mirror: boolean
  /** Where it is in the song, once the app has heard it or it has been matched by hand (version 1.14). */
  lined?: SongLine
  /** Its length, and the section marks the app made on it from that place: those follow the sections' times (version 1.14). */
  heard?: { length: number; made: Record<string, Marks> }
}

/** Where a video is in the song (version 1.14): the song's time at the video's own time 0, and its speed. */
export interface SongLine {
  at: number
  speed: number
  /** The app started the music itself, heard it, was shown it by taps, or read it off the section marks. */
  by: 'start' | 'sound' | 'hand' | 'marks'
  /** What `at` is measured on: her track's file, or the video standing in for it. */
  track: string
}

export interface Track {
  /** Her track (music with the vocals removed) in IndexedDB; null until a grown-up loads it. */
  mediaId: string | null
  fileName: string
  duration: number | null
  /** Any YouTube video standing in until her track is loaded. */
  standInYoutubeId: string
  /** The stand-in is this song's own karaoke video, chosen as her music: no file is needed (version 1.11). */
  playAlong?: true
}

export interface Tempo {
  /** Beats per minute of her track at 100%. */
  bpm: number | null
  /** Track time of a "1" (a downbeat), in seconds. */
  offset: number | null
}

export type LadderId = 'rap' | 'dance' | 'together'

/** Spaced review of a finished ladder: back after 1, 3 and 7 days. */
export interface ReviewState {
  /** Index into REVIEW_GAPS of the gap that set `due`. */
  step: number
  /** YYYY-MM-DD. */
  due: string
  shaky: boolean
}

export interface LadderProgress {
  /** Step ids she has ticked with "I did it". */
  done: string[]
  /** How far the words have faded on the fade-out step (0 = all showing). */
  fade: number
  finishedAt: string | null
  review: ReviewState | null
}

export interface SectionProgress {
  rap: LadderProgress
  dance: LadderProgress
  together: LadderProgress
  /** She marked this section shaky: it comes back sooner. */
  shaky: boolean
  /** When a shaky section comes back (YYYY-MM-DD), or null. */
  shakyDue: string | null
}

export interface Show {
  name: string
  /** YYYY-MM-DD. */
  date: string
}

export interface PlanSettings {
  /** First day of the plan (YYYY-MM-DD): set up, or reset for a new show. */
  startDate: string
  holidayStart: string | null
  holidayEnd: string | null
  schoolMinutes: number
  holidayMinutes: number
  /** 0 = Sunday … 6 = Saturday. */
  lightWeekday: number
}

/** Her changes to one day: the order she chose and the blocks she finished. */
export interface DayState {
  order: string[]
  done: string[]
}

export interface Reflection {
  id: string
  /** ISO time. */
  at: string
  /** 'show' (version 1.5): after a show, the day after or later. */
  kind: 'showtime' | 'clip' | 'family' | 'show'
  /** 'run' for the whole track, else a section id; for 'show', the show's date. */
  target: string
  wentWell: string
  workOn: string
}

export interface Settings {
  faceLabUrl: string
  upAnywayUrl: string
  /** Lyrics on the Showtime screen. */
  showtimeLyrics: boolean
  /** Speed for free practice on her track, 0.5–1. */
  trackSpeed: number
  /** Show recorded clips mirrored, like the camera preview. */
  mirrorClips: boolean
  /** False when a grown-up has turned off recording her voice while she practises (version 1.20); on in every other save. */
  practiceVoice?: boolean
}

/** Her stage: its name, its colour theme and the colour of her light stick. */
export const STAGE_THEMES = ['neon', 'sunset', 'ocean', 'mint'] as const
export type StageTheme = (typeof STAGE_THEMES)[number]
export const STICK_COLOURS = ['pink', 'violet', 'cyan', 'lime', 'gold'] as const
export type StickColour = (typeof STICK_COLOURS)[number]
export const STAGE_NAME_MAX = 40

export interface StageSettings {
  name: string
  theme: StageTheme
  stick: StickColour
}

/** Spoken cues and sound effects each have their own volume (0–1) and mute. */
export interface SoundSettings {
  voiceOn: boolean
  voiceVolume: number
  effectsOn: boolean
  effectsVolume: number
  /** A gentle crowd and applause in Showtime (always the same, whatever happens). */
  audience: boolean
}

/** The Showtime routine: breaths backstage, and seconds to walk from the iPad to her spot. */
export interface ShowtimeSettings {
  breaths: number
  walkOnSeconds: number
}

export interface NoteForHer {
  text: string
  /** ISO time it was written. */
  at: string
  /** She tapped it: it no longer shows on Today. */
  seen: boolean
}

export interface Notes {
  /** A teacher's note for each section (by section id), typed by a grown-up. */
  teacher: Record<string, string>
  /** A short note from a grown-up, shown on Today until she taps it. */
  forHer: NoteForHer | null
}

/** What she did on one day, for the grown-ups' week. */
export interface DayActivity {
  /** Seconds spent practising (a practice screen open while she was active). */
  seconds: number
  /** Ladder steps she ticked. */
  ticks: { section: string; step: string }[]
  /** Sections she marked shaky. */
  shaky: string[]
}

/** The coach's voice reading lessons and intros aloud (a grown-up can turn it off). */
export interface NarrationSettings {
  on: boolean
}

/**
 * The skill lessons on her lesson path (version 1.2). Their words live in src/content/lessons.ts; the
 * ids are listed here so the save can keep only real ones.
 */
export const SKILL_LESSON_IDS = ['counting', 'learning-a-dance', 'voice-warm-up', 'rap-basics', 'breathing', 'marking', 'expressions', 'performing'] as const
export type SkillLessonId = (typeof SKILL_LESSON_IDS)[number]

/** A YouTube video and where in it to start, in seconds. */
export interface LessonVideo {
  youtubeId: string
  start: number
}

export interface LessonState {
  /** Skill lessons she has finished. */
  done: SkillLessonId[]
  /** A grown-up's own video for a skill lesson, by lesson id (else the default). */
  videos: Partial<Record<SkillLessonId, LessonVideo>>
  /**
   * Her moves (version 1.9): not there until she ticks one or a grown-up swaps a video, so a save
   * from before Moves is still a complete one and needs no new schema version.
   */
  moves?: MoveState
}

/** The moves on her Moves page, in order. Their words live in src/content/moves.ts. */
export const MOVE_IDS = ['head', 'shoulders', 'chest', 'hips', 'dime-stops', 'robot', 'ticking', 'popping', 'arm-wave', 'body-wave', 'chest-pop', 'tutting', 'bounce-and-rock', 'running-man', 'heel-toe', 'moonwalk'] as const
export type MoveId = (typeof MOVE_IDS)[number]

export interface MoveState {
  /** Moves she has ticked. */
  done: MoveId[]
  /** A grown-up's own video for a move (else the default). */
  videos: Partial<Record<MoveId, LessonVideo>>
}

/**
 * The setup wizard's steps, in order. The first three (her track, her lines, where each section
 * starts) make the app usable; the rest are optional and can be done later.
 */
export const WIZARD_STEPS = ['track', 'lines', 'starts', 'follow', 'timing', 'beat', 'dates'] as const
export type WizardStep = (typeof WIZARD_STEPS)[number]
export const REQUIRED_WIZARD_STEPS: readonly WizardStep[] = ['track', 'lines', 'starts']

export interface WizardState {
  /** The step it was paused on (null: not started, or finished). */
  at: WizardStep | null
  done: WizardStep[]
  /** The times came with the words, and haven't been lined up with this music yet (version 1.11). */
  lineUp?: true
}

/** The speeds she ticks a part at: "I did it" at 50, 75 and 100% speed. */
export const PART_SPEEDS = [0.5, 0.75, 1] as const
export type PartSpeed = (typeof PART_SPEEDS)[number]
export const PART_NAME_MAX = 40

/**
 * One of her parts (version 1.3): a loop she made in the practice room and saved under her own name.
 * Hers to rename or delete. A grown-up's setup never needs to have happened.
 */
export interface MyPart {
  id: string
  name: string
  /** What it plays on: a reference video's id, or 'track' for her track. */
  source: string
  /** The loop, in that video's (or her track's) seconds. */
  from: number
  to: number
  /** The speeds she has ticked "I did it" at. */
  done: PartSpeed[]
  createdAt: string
}

/**
 * The guide (version 1.4): a second audio file a grown-up loads from Files, kept on the iPad like her
 * track. Either a full guide mix of her cut (her music with the voice in it) or the voice on its own,
 * the same length as her track. The app works out which and a grown-up confirms it; then it keeps her
 * track and the guide side by side in one four-channel file (`mixId`), so the voice can never drift
 * from her track at any speed, and the voice control (Off, Light, Full) only turns the voice up or down.
 */
export const GUIDE_KINDS = ['mix', 'vocals'] as const
export type GuideKind = (typeof GUIDE_KINDS)[number]
export const VOICE_LEVELS = ['off', 'light', 'full'] as const
export type VoiceLevel = (typeof VOICE_LEVELS)[number]
/** Whose voice it is, as her control names it ("{singer}’s voice"); typed on the iPad, never in the app. */
export const SINGER_NAME_MAX = 30

export interface Guide {
  /** The guide file as it was loaded (IndexedDB); null until a grown-up loads one. */
  mediaId: string | null
  fileName: string
  duration: number | null
  /** What a grown-up confirmed it is; null until then (the guide isn't used before that). */
  kind: GuideKind | null
  /** What the app worked out it is. */
  guess: GuideKind | null
  /** Seconds the guide runs behind her track (a full mix lined up with her track; 0 for the voice on its own). */
  offset: number
  /** Her track and the guide in one four-channel file (IndexedDB), built once the kind is confirmed. */
  mixId: string | null
  /** Her track's media id when that file was built (a new track needs it built again). */
  forTrack: string | null
  singer: string
}

export function emptyGuide(): Guide {
  return { mediaId: null, fileName: '', duration: null, kind: null, guess: null, offset: 0, mixId: null, forTrack: null, singer: '' }
}

/**
 * What kind of solo a child is working on (version 1.6). 'rapDance': rap and dance, with the three
 * ladders (rap, dance, together). 'dance': dance only, so only the dance ladder, and no rap or voice
 * blocks in the plan.
 */
export const ROUTINE_TYPES = ['rapDance', 'dance'] as const
export type RoutineType = (typeof ROUTINE_TYPES)[number]

/**
 * One song in a child's library (version 1.6): its own track, sections (with their lines), tempo,
 * guide, videos, her progress on its sections, her parts on it and its setup. The song she is working
 * on lives in the save's own fields (track, refs, sections and so on); the others wait in `songs`
 * until she picks one, so the rest of the app only ever sees the current song.
 */
export interface Song {
  id: string
  name: string
  track: Track
  refs: Reference[]
  sections: Section[]
  tempo: Tempo
  guide: Guide
  progress: Record<string, SectionProgress>
  parts: MyPart[]
  wizard: WizardState
  /** A teacher's note for each of this song's sections. */
  teacherNotes: Record<string, string>
  createdAt: string
}

export const SONG_NAME_MAX = 40
/** The id of the song a save had before the library (version 1.6). */
export const FIRST_SONG = 'song-1'

export interface SaveData {
  schemaVersion: number
  setup: {
    complete: boolean
    /** navigator.storage.persist() has been asked for. */
    persistAsked: boolean
    persisted: boolean | null
  }
  profile: {
    name: string
    songName: string
  }
  show: Show | null
  pastShows: Show[]
  plan: PlanSettings | null
  track: Track
  refs: Reference[]
  sections: Section[]
  tempo: Tempo
  progress: Record<string, SectionProgress>
  days: Record<string, DayState>
  reflections: Reflection[]
  settings: Settings
  stage: StageSettings
  sound: SoundSettings
  showtime: ShowtimeSettings
  notes: Notes
  /** By day (YYYY-MM-DD). */
  activity: Record<string, DayActivity>
  tour: { seen: boolean }
  /** One-off celebrations that have happened. */
  celebrated: { firstShowtime: boolean }
  narration: NarrationSettings
  lessons: LessonState
  wizard: WizardState
  /** Her own parts, made in the practice room (version 1.3). */
  parts: MyPart[]
  /** The singer's voice in time with her track (version 1.4). */
  guide: Guide
  /**
   * Days she practised (YYYY-MM-DD, in order) that the practice log has let go of (version 1.5), so
   * the celebration after a show can count every day of a long run-up.
   */
  practisedDays: string[]
  /** Rap and dance, or dance only (version 1.6). */
  routine: RoutineType
  /** The song she is working on (version 1.6); its name is profile.songName. */
  songId: string
  /** Her other songs, waiting until she picks one (version 1.6). */
  songs: Song[]
}

/** The original video (a default reference) stands in for her track until it is loaded. */
export const DEFAULT_STAND_IN = 'JSFG-IE8n_c'

export const DEFAULT_FACE_LAB_URL = 'https://jackgao84.github.io/face-lab/'
export const DEFAULT_UP_ANYWAY_URL = 'https://jackgao84.github.io/upanyway/'

export const DEFAULT_SCHOOL_MINUTES = 45
export const DEFAULT_HOLIDAY_MINUTES = 120

export function emptyLadder(): LadderProgress {
  return { done: [], fade: 0, finishedAt: null, review: null }
}

export function emptyProgress(): SectionProgress {
  return { rap: emptyLadder(), dance: emptyLadder(), together: emptyLadder(), shaky: false, shakyDue: null }
}

export function defaultSettings(): Settings {
  return {
    faceLabUrl: DEFAULT_FACE_LAB_URL,
    upAnywayUrl: DEFAULT_UP_ANYWAY_URL,
    showtimeLyrics: true,
    trackSpeed: 1,
    mirrorClips: true,
  }
}

export const DEFAULT_BREATHS = 3
/** Seconds to walk from the iPad to her spot (Showtime's walk-on, and before any filming). */
export const DEFAULT_WALK_ON_SECONDS = 5

export function defaultStage(): StageSettings {
  return { name: '', theme: 'neon', stick: 'pink' }
}

export function defaultSound(): SoundSettings {
  return { voiceOn: true, voiceVolume: 1, effectsOn: true, effectsVolume: 0.6, audience: true }
}

export function defaultShowtime(): ShowtimeSettings {
  return { breaths: DEFAULT_BREATHS, walkOnSeconds: DEFAULT_WALK_ON_SECONDS }
}

export function emptyActivity(): DayActivity {
  return { seconds: 0, ticks: [], shaky: [] }
}

/** No track loaded and nothing standing in for it (a new song, version 1.6). */
export function emptyTrack(): Track {
  return { mediaId: null, fileName: '', duration: null, standInYoutubeId: '' }
}

/** A fresh save: no sections, no lines, the default reference videos. */
export function defaultSave(_now: Date = new Date()): SaveData {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    setup: { complete: false, persistAsked: false, persisted: null },
    profile: { name: '', songName: '' },
    show: null,
    pastShows: [],
    plan: null,
    // Until her track is loaded, the original video stands in (a grown-up can change or clear it).
    track: { mediaId: null, fileName: '', duration: null, standInYoutubeId: DEFAULT_STAND_IN },
    refs: DEFAULT_REFS.map((r) => ({ ...r })),
    sections: [],
    tempo: { bpm: null, offset: null },
    progress: {},
    days: {},
    reflections: [],
    settings: defaultSettings(),
    stage: defaultStage(),
    sound: defaultSound(),
    showtime: defaultShowtime(),
    notes: { teacher: {}, forHer: null },
    activity: {},
    tour: { seen: false },
    celebrated: { firstShowtime: false },
    narration: { on: true },
    lessons: { done: [], videos: {} },
    wizard: { at: null, done: [] },
    parts: [],
    guide: emptyGuide(),
    practisedDays: [],
    routine: 'rapDance',
    songId: FIRST_SONG,
    songs: [],
  }
}
