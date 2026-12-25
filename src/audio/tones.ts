/**
 * The soft tones she copies (version 1.16): a line's tune, played on the audio clock so the boxes on the page
 * can follow it. They have their own way out: they are the exercise, so they sound even with her effects off.
 */
import { soundPlaying } from '../media/now-playing'
import { audioContext, noteSound } from './sfx'
import { hush } from './voice'
import type { TuneNote } from '../storage/schema'
import { hzOf } from '../model/dsp'

export interface Tones {
  /** Where the tune is now, in its own seconds (below 0 just before it starts). */
  at(): number
  /** Seconds from its first note to the end of its last. */
  length: number
  stop(): void
}

const VOLUME = 0.32
const OVER_MUSIC = 0.5
/** A breath before the first tone, so it is never cut off by the sound waking up. */
const LEAD = 0.12
const RISE = 0.025
const FALL = 0.07

/** One note of the tune's own sound: a triangle with a little of the octave above, soft but clear on an iPad's small speakers. */
function voices(c: AudioContext, semitone: number, to: AudioNode): OscillatorNode[] {
  return ([['triangle', 1, 1], ['sine', 2, 0.25]] as const).map(([type, times, loud]) => {
    const o = c.createOscillator()
    const g = c.createGain()
    o.type = type
    o.frequency.value = hzOf(semitone) * times
    g.gain.value = loud
    o.connect(g).connect(to)
    return o
  })
}

/** A key held down (the grown-ups' page); the result lets it go. */
export function holdTone(semitone: number): () => void {
  const c = audioContext()
  if (!c) return () => undefined
  if (c.state !== 'running') void c.resume().catch(() => undefined)
  const shape = c.createGain()
  shape.gain.setValueAtTime(0, c.currentTime)
  shape.gain.linearRampToValueAtTime(VOLUME, c.currentTime + RISE)
  shape.connect(c.destination)
  const on = voices(c, semitone, shape)
  for (const o of on) o.start()
  return () => {
    shape.gain.setTargetAtTime(0, c.currentTime, FALL / 3)
    for (const o of on) o.stop(c.currentTime + FALL * 3)
  }
}

/**
 * Play a tune. `done` is called when it has finished by itself. With `zero`, its 0 is at that time on the audio
 * clock (so it sits on her music), and it is louder, to be heard over it.
 */
export function playTones(notes: readonly TuneNote[], done: () => void, zero?: number): Tones | null {
  const c = audioContext()
  if (!c || !notes.length) return null
  hush()
  if (c.state !== 'running') void c.resume().catch(() => undefined)
  const out = c.createGain()
  out.gain.value = zero == null ? VOLUME : OVER_MUSIC
  out.connect(c.destination)
  const t0 = zero ?? c.currentTime + LEAD
  const length = Math.max(...notes.map(([start, long]) => start + long))
  const playing: OscillatorNode[] = []
  for (const [start, long, semitone] of notes) {
    const on = Math.max(t0 + start, c.currentTime)
    const off = t0 + start + long
    const shape = c.createGain()
    shape.gain.setValueAtTime(0, on)
    shape.gain.linearRampToValueAtTime(1, on + RISE)
    shape.gain.setValueAtTime(1, Math.max(on + RISE, off - FALL))
    shape.gain.linearRampToValueAtTime(0, Math.max(on + RISE, off - FALL) + FALL)
    shape.connect(out)
    for (const o of voices(c, semitone, shape)) {
      o.start(on)
      o.stop(off + FALL)
      playing.push(o)
    }
  }
  noteSound('tune', VOLUME)
  const key = {}
  soundPlaying(key, true)
  let over = false
  const end = () => {
    if (over) return false
    over = true
    window.clearInterval(look)
    soundPlaying(key, false)
    window.setTimeout(() => out.disconnect(), 200)
    return true
  }
  // Asked of the audio clock, not the page's: a sleepy context would otherwise "finish" in silence.
  const look = window.setInterval(() => {
    if (c.currentTime >= t0 + length && end()) done()
  }, 30)
  return {
    at: () => c.currentTime - t0,
    length,
    stop: () => {
      if (!end()) return
      out.gain.setTargetAtTime(0, c.currentTime, 0.015)
      for (const o of playing) o.stop(c.currentTime + 0.1)
    },
  }
}
