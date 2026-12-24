/**
 * Plays sound that is already decoded (version 1.16): the part of her track while she records, and her own
 * singing afterwards. It runs on the same clock as the microphone, and another version of the same sound can
 * take over in the middle without a gap (Studio sound, on and off).
 */
import { hush } from '../audio/voice'
import { audioContext } from '../audio/sfx'
import { soundPlaying } from './now-playing'

export interface SoundPlayer {
  length: number
  /** Start (or go on) now, or at this time on the audio clock. Gives the time its first sample sounds. */
  play(when?: number): number
  pause(): void
  seek(seconds: number): void
  at(): number
  playing(): boolean
  /** Go on with another version of the same sound, at the same place. */
  swap(channels: readonly Float32Array[]): void
  destroy(): void
}

/** Long enough to hide the join, short enough not to be heard as a fade. */
const JOIN = 0.03

function buffer(c: AudioContext, channels: readonly Float32Array[], rate: number): AudioBuffer {
  const b = c.createBuffer(channels.length, Math.max(1, channels[0].length), rate)
  channels.forEach((x, i) => b.getChannelData(i).set(x))
  return b
}

export function soundPlayer(channels: readonly Float32Array[], rate: number, onEnd: () => void, volume = 1): SoundPlayer | null {
  const c = audioContext()
  if (!c || !channels.length) return null
  let sound = buffer(c, channels, rate)
  const key = {}
  let node: { source: AudioBufferSourceNode; gain: GainNode } | null = null
  /** The audio clock's time of the sound's own 0, while playing. */
  let zero = 0
  let place = 0

  const stop = () => {
    if (!node) return
    const { source, gain } = node
    node = null
    source.onended = null
    gain.gain.setTargetAtTime(0, c.currentTime, JOIN / 3)
    source.stop(c.currentTime + JOIN * 2)
  }
  const start = (when: number) => {
    const source = c.createBufferSource()
    const gain = c.createGain()
    source.buffer = sound
    gain.gain.setValueAtTime(place > 0 ? 0 : volume, when)
    if (place > 0) gain.gain.linearRampToValueAtTime(volume, when + JOIN)
    source.connect(gain).connect(c.destination)
    source.start(when, place)
    zero = when - place
    node = { source, gain }
    source.onended = () => {
      if (node?.source !== source) return
      node = null
      place = 0
      soundPlaying(key, false)
      onEnd()
    }
  }
  const at = () => (node ? Math.min(sound.duration, Math.max(0, c.currentTime - zero)) : place)
  return {
    get length() {
      return sound.duration
    },
    play: (when = c.currentTime + 0.02) => {
      if (node) return zero
      hush()
      if (c.state !== 'running') void c.resume().catch(() => undefined)
      if (place >= sound.duration - 0.05) place = 0
      start(when)
      soundPlaying(key, true)
      return zero
    },
    pause: () => {
      place = at()
      stop()
      soundPlaying(key, false)
    },
    seek: (seconds) => {
      const was = !!node
      stop()
      place = Math.min(sound.duration, Math.max(0, seconds))
      if (was) start(c.currentTime + 0.02)
    },
    at,
    playing: () => !!node,
    swap: (next) => {
      const was = !!node
      const now = c.currentTime + 0.02
      if (was) {
        place = Math.min(sound.duration, Math.max(0, now - zero))
        stop()
      }
      sound = buffer(c, next, rate)
      place = Math.min(sound.duration, place)
      if (was) start(now)
    },
    destroy: () => {
      stop()
      soundPlaying(key, false)
    },
  }
}
