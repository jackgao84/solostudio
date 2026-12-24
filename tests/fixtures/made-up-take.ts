/**
 * Made-up recordings for the studio checks (version 1.16): a made-up child sings a made-up tune in a made-up
 * room while a made-up track plays, through headphones or through the iPad's own speaker. Each part of the sound
 * is kept by itself too, so a check can say what is hers, what is the room and what is the music.
 */
import { convolve, gainOf, rms } from '../../src/model/dsp'
import { KIDS, SR, backing, mixed, perform, rng, roomIR, roomNoise, scaled, speak, speaker, tune, voice, type SungNote } from './made-up-singer'

export interface Scene {
  /** Which of the four voices, and which made-up song. */
  kid?: number
  seed?: number
  /** How long the part is (seconds), and how long she waits before she starts. */
  seconds?: number
  waits?: number
  /** The music's first sample is sent to the speaker here in the take, and everything is this late in it (seconds). */
  musicAt?: number
  delay?: number
  /** The music in the microphone, in dB against her voice; null with headphones. */
  leak?: number | null
  /** The room by itself (about 0.0005 quiet, 0.0016 ordinary, 0.006 noisy). */
  noise?: number
  /** Notes in these seconds of the part are this much softer (dB). */
  soft?: { from: number; to: number; db: number }
  /** What she does: sings, raps without a stop, or nothing. */
  does?: 'sings' | 'raps' | 'nothing'
  /** She moves about: what the room does to the music keeps changing. */
  moves?: boolean
  /** Her voice in the microphone, in dB against the usual. */
  level?: number
}

const at = (x: Float32Array, seconds: number, n: number) => {
  const out = new Float32Array(n)
  const s = Math.round(seconds * SR)
  out.set(x.subarray(0, Math.max(0, n - s)), s)
  return out
}

export function madeUpTake(o: Scene = {}) {
  const { kid = 0, seed = 1, seconds = 16, waits = 1.6, musicAt = 2.4, delay = 0.09, leak = null, noise = 0.0016, does = 'sings', level = 0 } = o
  const r = rng(seed)
  const bpm = 104
  const root = r.pick([57, 59, 60, 62])
  const quiet = (n: SungNote) => (o.soft && n.t >= o.soft.from && n.t < o.soft.to ? { ...n, level: n.level + o.soft.db } : n)
  const notes: SungNote[] =
    does === 'nothing' ? [] : (does === 'raps' ? speak(r, { from: waits, to: seconds, rate: 5, pauseEvery: 1e9 }) : perform(tune(r, { bars: Math.ceil((seconds * bpm) / 240), bpm, root, start: waits }), KIDS[kid], r)).filter((n) => n.t + n.dur < seconds).map(quiet)
  const sung = voice(notes, KIDS[kid], rng(seed + 1), seconds)
  const n = Math.round((musicAt + seconds + 1.5) * SR)

  // Her track, wide: two bands of players, one more to each side.
  const [a, b] = [backing(seconds, rng(seed + 2), { bpm, root, start: 0.05 }), backing(seconds, rng(seed + 3), { bpm, root, start: 0.05 })]
  const music = [mixed(scaled(a, 0.6), scaled(b, 0.25)), mixed(scaled(a, 0.25), scaled(b, 0.6))]

  const loud = does === 'nothing' ? 0.05 : rms(sung.pcm.filter((_, i) => sung.f0[Math.floor(i / 48)] > 0))
  const hers = at(scaled(convolve(sung.pcm, roomIR(rng(seed + 4), { tail: 0.25 })), (gainOf(level) * 0.05) / loud), musicAt + delay, n)
  const room = roomNoise(n, rng(seed + 5), noise)
  let its: Float32Array = new Float32Array(n)
  if (leak !== null) {
    const out = speaker(mixed(scaled(music[0], 0.5), scaled(music[1], 0.5)), { drive: 0.8 })
    const rooms = (o.moves ? [6, 7, 8] : [6]).map((s) => convolve(out, roomIR(rng(seed + s), {})))
    const heard = rooms[0].map((_, i) => {
      const p = i / SR / 1.5
      const q = Math.floor(p)
      return rooms[q % rooms.length][i] * (1 - (p - q)) + rooms[(q + 1) % rooms.length][i] * (p - q)
    })
    its = at(scaled(heard, (gainOf(leak) * 0.05) / rms(heard)), musicAt + delay, n)
  }
  return {
    take: mixed(hers, room, its),
    hers,
    room,
    its,
    rate: SR,
    music,
    musicAt,
    delay,
    notes,
    /** Her true pitch every millisecond of the part; 0 where she has no voice. */
    f0: sung.f0,
    quiet: [0.1, musicAt - 0.1] as [number, number],
    lead: [musicAt + delay, musicAt + waits - 0.1] as [number, number],
  }
}
