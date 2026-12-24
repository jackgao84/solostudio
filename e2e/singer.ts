/**
 * Stand-ins for Sing (version 1.16). No real microphone is ever opened: a request for sound on its own is
 * answered with a made-up voice from Web Audio, which sings when a check tells it to.
 *
 *  - `sing(page, notes)`: the voice sings these notes now ([start, length, semitone]).
 *  - `mic(page)`: how often sound was asked for, with what, and how many are still open.
 * Picture-and-sound requests go to helpers' camera stand-in as before.
 */
import type { Page } from '@playwright/test'
import { test as base } from './helpers'

export type Note = [start: number, length: number, semitone: number]

const SINGER = () => {
  interface Mic {
    asked: number
    open: number
    refuse: boolean
    constraints: unknown[]
    tracks: MediaStreamTrack[]
  }
  const mic: Mic = { asked: 0, open: 0, refuse: false, constraints: [], tracks: [] }
  const w = window as unknown as { __mic: Mic; __sing: (notes: [number, number, number][]) => void }
  w.__mic = mic
  let c: AudioContext | null = null
  let out: MediaStreamAudioDestinationNode | null = null
  if (typeof MediaDevices === 'undefined') return
  const camera = MediaDevices.prototype.getUserMedia
  MediaDevices.prototype.getUserMedia = async function (this: MediaDevices, asked?: MediaStreamConstraints) {
    if (asked?.video) return camera.call(this, asked)
    mic.asked++
    mic.constraints.push(asked)
    if (mic.refuse) throw new DOMException('refused', 'NotAllowedError')
    c ??= new AudioContext()
    await c.resume()
    out = c.createMediaStreamDestination()
    // A room is never quite silent.
    const noise = c.createBufferSource()
    const b = c.createBuffer(1, c.sampleRate, c.sampleRate)
    const x = b.getChannelData(0)
    for (let i = 0; i < x.length; i++) x[i] = (Math.random() - 0.5) * 0.0006
    noise.buffer = b
    noise.loop = true
    noise.connect(out)
    noise.start()
    const track = out.stream.getAudioTracks()[0]
    mic.open++
    mic.tracks.push(track)
    const stop = track.stop.bind(track)
    let on = true
    track.stop = () => {
      if (on) mic.open--
      on = false
      stop()
    }
    track.getSettings = () => ({ echoCancellation: false })
    return out.stream
  }
  /** A voice: a buzz through two resonances, with a soft start and end to each note. */
  w.__sing = (notes) => {
    if (!c || !out) return
    const t0 = c.currentTime + 0.05
    for (const [start, long, semitone] of notes) {
      const hz = 440 * 2 ** ((semitone - 69) / 12)
      const o = c.createOscillator()
      o.type = 'sawtooth'
      o.frequency.value = hz
      const g = c.createGain()
      g.gain.setValueAtTime(0, t0 + start)
      g.gain.linearRampToValueAtTime(0.25, t0 + start + 0.04)
      g.gain.setValueAtTime(0.25, t0 + start + long - 0.06)
      g.gain.linearRampToValueAtTime(0, t0 + start + long - 0.01)
      for (const [f, q] of [[700, 4], [1500, 6]]) {
        const r = c.createBiquadFilter()
        r.type = 'bandpass'
        r.frequency.value = f
        r.Q.value = q
        o.connect(r).connect(g)
      }
      g.connect(out)
      o.start(t0 + start)
      o.stop(t0 + start + long)
    }
  }
}

export const test = base.extend({
  context: async ({ context }, use) => {
    await context.addInitScript(SINGER)
    await use(context)
  },
})
export { expect } from './helpers'

export const sing = (page: Page, notes: readonly Note[]): Promise<void> => page.evaluate((n) => (window as unknown as { __sing: (x: unknown) => void }).__sing(n), notes)

export const mic = (page: Page): Promise<{ asked: number; open: number; constraints: unknown[] }> =>
  page.evaluate(() => {
    const { asked, open, constraints } = (window as unknown as { __mic: { asked: number; open: number; constraints: unknown[] } }).__mic
    return { asked, open, constraints }
  })

/** What the microphone answers from now on. */
export const refuseMic = (page: Page, refuse: boolean): Promise<void> =>
  page.evaluate((r) => void ((window as unknown as { __mic: { refuse: boolean } }).__mic.refuse = r), refuse)

/** The iPad takes the microphone away (a call, Siri). */
export const loseMic = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const m = (window as unknown as { __mic: { tracks: MediaStreamTrack[] } }).__mic
    m.tracks[m.tracks.length - 1].dispatchEvent(new Event('ended'))
  })
