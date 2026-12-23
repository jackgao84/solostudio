/**
 * Hearing where a video is in her song (version 1.14). The sound is taken out of the file on the iPad,
 * compared there and forgotten; nothing leaves the iPad.
 */
import { decode } from '../audio/narration'
import { audioContext } from '../audio/sfx'
import { save, update } from '../app/ctx'
import { trackKey, type Pair, type SongLine } from '../model/in-time'
import { needsLineUp } from '../model/setup'
import { mono } from '../model/guide'
import { placeBySound, soundPrint, type SoundPrint } from '../model/sound-match'
import { spanOf } from '../model/timing'
import { aacSeconds, bytesOf, videoSound } from '../model/video-sound'
import { media } from '../storage/media'
import type { Reference, SaveData } from '../storage/schema'

/** The first eight minutes are plenty to find the place. */
const MAX_S = 480
/** A file this can't take apart (a clip filmed in the app) is decoded whole, if it is no bigger than this. */
const MAX_WHOLE = 90 * 1024 * 1024
/** A decoder that already dropped the encoder's run-up drops no more than this many samples (three packets). */
const MOST_DROPPED = 3 * 1024

export interface Heard {
  print: SoundPrint
  /** Seconds of the sound that come before the video's own time 0. */
  lead: number
}

/** Let the screen show what it is doing before the numbers start. */
const breathe = () => new Promise<void>((r) => window.setTimeout(r, 30))

/** What a video or sound file sounds like; null when it has no sound this iPad can read. */
export async function hear(blob: Blob): Promise<Heard | null> {
  const c = audioContext()
  if (!c) return null
  try {
    const sound = await videoSound(bytesOf(blob), MAX_S)
    if (!sound && blob.size > MAX_WHOLE) return null
    const buf = await decode(c, sound ? sound.aac.buffer.slice(sound.aac.byteOffset, sound.aac.byteOffset + sound.aac.byteLength) : await blob.arrayBuffer())
    let lead = 0
    if (sound) {
      const dropped = aacSeconds(sound.aac) - buf.duration
      lead = sound.lead - (dropped > 0 && dropped <= MOST_DROPPED / sound.rate ? dropped : 0)
    }
    await breathe()
    const print = soundPrint(mono(Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i))), buf.sampleRate)
    return { print, lead }
  } catch (err) {
    console.warn('[solostudio] no sound to listen to', err)
    return null
  }
}

/** Her track, heard once and kept while it is her track. */
let track: { id: string; heard: Promise<Heard | null> } | null = null

function hearTrack(id: string): Promise<Heard | null> {
  if (track?.id !== id)
    track = {
      id,
      heard: (async () => {
        const rec = await (await media()).get(id)
        return rec ? hear(rec.blob) : null
      })(),
    }
  return track.heard
}

/** Where it is on her track, when the app is sure; `within`: the section it is known to be of. */
export async function onTrack(d: SaveData, video: Heard, within: { start: number; end: number } | null = null): Promise<SongLine | null> {
  if (!d.track.mediaId) return null
  const song = await hearTrack(d.track.mediaId)
  if (!song) return null
  await breathe()
  const p = placeBySound(song.print, video.print, { within })
  if (!p?.sure) return null
  return { at: Math.round((p.at + video.lead * p.speed - song.lead) * 1000) / 1000, speed: p.speed, by: 'sound', track: trackKey(d) }
}

/** The two videos matched to each other, for a song whose music isn't a file on the iPad. */
export async function onDemo(demo: Heard, mine: Heard): Promise<Pair | null> {
  await breathe()
  const p = placeBySound(demo.print, mine.print)
  if (!p?.sure) return null
  const at = p.at + mine.lead * p.speed - demo.lead
  return { shift: -at / p.speed, rate: 1 / p.speed }
}

/** The demos her song wasn't found in since the app opened, so they aren't listened to over and over. */
const silent = new Set<string>()
const songIn = (ref: Reference) => `${ref.mediaId}|${trackKey(save())}`
export const unheard = (ref: Reference): boolean => silent.has(songIn(ref))

/**
 * Find her song in a demo on the iPad. Its place is kept, and every section without marks on it gets them
 * (see demo-marks.ts, which `update` keeps going): now, or once the sections have their times (`waits`).
 */
export async function hearDemo(d: SaveData, ref: Reference): Promise<{ line: SongLine; marked: number; waits: boolean } | null> {
  if (ref.kind !== 'local' || !ref.mediaId || !d.track.mediaId) return null
  const rec = await (await media()).get(ref.mediaId)
  const heard = rec && (await hear(rec.blob))
  const line = heard && (await onTrack(d, heard))
  if (!heard || !line) {
    silent.add(songIn(ref))
    return null
  }
  update((now) => {
    const r = now.refs.find((x) => x.id === ref.id && x.mediaId === ref.mediaId)
    if (!r || trackKey(now) !== line.track) return
    r.lined = line
    r.heard = { length: heard.print.length, made: r.heard?.made ?? {} }
  })
  const now = save()
  const marked = Object.keys(now.refs.find((r) => r.id === ref.id)?.heard?.made ?? {}).length
  return { line, marked, waits: needsLineUp(now) || (now.sections.length > 0 && !now.sections.some((s) => spanOf(s.track))) }
}
