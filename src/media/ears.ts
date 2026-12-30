/**
 * The microphone for singing (version 1.16): the one place that asks for sound on its own. What it hears goes
 * to the page and nowhere else.
 *
 * The iPad's voice processing is asked for off: it is made for phone calls, and cuts holes in singing.
 * It is opened once for a visit, before anything sounds, and always let go: when she leaves, when the page is
 * hidden, and when the iPad takes it away (a call, Siri, another app).
 */
import { audioContext } from '../audio/sfx'
import tapUrl from './tap.worklet.ts?worker&url'
import type { Block } from './tap.worklet'

export interface Ears {
  /** Samples a second. */
  rate: number
  /** The voice processing is on all the same. */
  processed: boolean
  /** What the iPad calls the microphone it gave; '' when it doesn't say. */
  name: string
  /** Everything heard from now on goes to `f` (one at a time; null stops), with the audio clock's time of its first sample. */
  to(f: ((samples: Float32Array, at: number) => void) | null): void
  close(): void
}

/** Sound that doesn't start within this long isn't going to (ms). */
const START_MS = 6000
/** Nothing at all from the microphone for two looks this far apart: the iPad has taken it away (ms). */
const LOOK_MS = 1000

type Session = 'auto' | 'playback' | 'play-and-record'
/**
 * Tell iPadOS what the sound is for (16.4 on), so tones and playback are heard at full strength, even with the iPad
 * on silent. Whoever says so sets it back to 'auto' when they leave: 'playback' would keep the camera's sound off.
 */
export function soundIsFor(type: Session): void {
  const s = (navigator as Navigator & { audioSession?: { type: string } }).audioSession
  try {
    if (s) s.type = type
  } catch {
    /* an older iPad: it decides by itself */
  }
}

/** Somebody said no, rather than something going wrong. */
export const saidNo = (err: unknown): boolean => err instanceof DOMException && err.name === 'NotAllowedError'

let loaded: Promise<void> | null = null
function loadTap(c: AudioContext): Promise<void> {
  loaded ??= c.audioWorklet.addModule(tapUrl).catch((err: unknown) => {
    loaded = null
    throw err
  })
  return loaded
}

/**
 * Ask for the microphone and wait until it can really be heard. Call it inside a tap. Rejects when it is
 * refused, can't be had, or `signal` ends it first. `lost` is called once if it is taken away later.
 */
export async function openEars(signal: AbortSignal, lost: () => void): Promise<Ears> {
  const c = audioContext()
  if (!c?.audioWorklet) throw new Error('no way to listen on this iPad')
  // Inside the tap, before anything is waited for.
  void c.resume().catch(() => undefined)
  soundIsFor('play-and-record')
  let stream: MediaStream | null = null
  let undo = (): void => undefined
  let closed = false
  const close = () => {
    if (closed) return
    closed = true
    undo()
    for (const t of stream?.getTracks() ?? []) t.stop()
    soundIsFor('auto')
  }
  try {
    const asked = navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, channelCount: 1 } })
    // She left while the iPad was still asking: the answer comes later, and is let go at once.
    void asked.then((s) => closed && s.getTracks().forEach((t) => t.stop())).catch(() => undefined)
    signal.addEventListener('abort', close, { once: true })
    stream = await asked
    signal.throwIfAborted()
    const track = stream.getAudioTracks()[0]
    if (!track) throw new Error('no sound in what was given')
    // While a call or Siri has the iPad's sound, it may not start at all.
    await Promise.race([loadTap(c).then(() => c.resume()), new Promise<never>((_, no) => window.setTimeout(() => no(new Error('the sound did not start')), START_MS))])
    signal.throwIfAborted()

    const source = c.createMediaStreamSource(stream)
    const tap = new AudioWorkletNode(c, 'tap', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' })
    // Safari only runs what leads to the speaker; this leads there in silence.
    const silent = c.createGain()
    silent.gain.value = 0
    source.connect(tap).connect(silent).connect(c.destination)

    let give: ((samples: Float32Array, at: number) => void) | null = null
    let blocks = 0
    let first: (() => void) | null = null
    tap.port.onmessage = ({ data }: MessageEvent<Block>) => {
      if (closed) return
      blocks++
      first?.()
      give?.(data.samples, data.frame / c.sampleRate)
    }

    /** Not open yet: whoever asked is told by the answer itself. */
    let refuse: ((why: Error) => void) | null = null
    const gone = () => {
      if (closed) return
      close()
      if (refuse) refuse(new Error('the microphone was taken away'))
      else lost()
    }
    const hidden = () => document.hidden && gone()
    let seen = -1
    let still = 0
    const watch = window.setInterval(() => {
      still = blocks && blocks === seen ? still + 1 : 0
      seen = blocks
      if (still >= 2) gone()
    }, LOOK_MS)
    let muted = 0
    const mute = () => (muted = window.setTimeout(() => track.muted && gone(), LOOK_MS))
    track.addEventListener('ended', gone)
    track.addEventListener('mute', mute)
    // Given to us silenced already.
    if (track.muted) mute()
    document.addEventListener('visibilitychange', hidden)
    undo = () => {
      window.clearInterval(watch)
      window.clearTimeout(muted)
      track.removeEventListener('ended', gone)
      track.removeEventListener('mute', mute)
      document.removeEventListener('visibilitychange', hidden)
      signal.removeEventListener('abort', close)
      give = null
      tap.port.postMessage('stop')
      source.disconnect()
      tap.disconnect()
      silent.disconnect()
    }
    await new Promise<void>((resolve, reject) => {
      const late = window.setTimeout(() => refuse?.(new Error('the microphone gave no sound')), START_MS)
      const answered = () => {
        window.clearTimeout(late)
        first = refuse = null
      }
      refuse = (why) => {
        answered()
        reject(why)
      }
      signal.addEventListener('abort', () => refuse?.(new Error('closed')), { once: true })
      first = () => {
        answered()
        resolve()
      }
    })
    return { rate: c.sampleRate, processed: track.getSettings?.().echoCancellation !== false, name: track.label ?? '', to: (f) => (give = f), close }
  } catch (err) {
    close()
    throw err
  }
}
