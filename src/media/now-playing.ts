/**
 * Is anything playing? Spoken cues are only ever said between reps, never over her track or a video,
 * so the voice asks here first. Her track and local videos are media elements on the page; YouTube
 * players are kept in a list while they exist (their state isn't visible from the page).
 */
import { busy, type Player } from './player'

const youTube = new Set<Player>()

/** Keep a YouTube player in the list until it is destroyed. */
export function trackYouTube(p: Player): Player {
  youTube.add(p)
  const destroy = p.destroy
  p.destroy = () => {
    youTube.delete(p)
    destroy()
  }
  return p
}

const starting = new Set<() => void>()

/** Call `f` whenever a YouTube video is started; the result stops that. */
export function onVideoStart(f: () => void): () => void {
  starting.add(f)
  return () => void starting.delete(f)
}

/**
 * A YouTube video is being started (version 1.10). While YouTube shows an advert first, its player says
 * nothing is playing, so whoever must be quiet for a video is told now instead of asking later.
 */
export function videoStarting(): void {
  for (const f of [...starting]) f()
}

const sounds = new Set<object>()

/** Something made in Web Audio that the voice must not talk over: the tones she copies, or her own singing (version 1.16). */
export function soundPlaying(key: object, on: boolean): void {
  if (on) sounds.add(key)
  else sounds.delete(key)
}

/** Her track, a video or a YouTube player is playing, an ad on it included (the camera preview doesn't count). */
export function mediaPlaying(): boolean {
  if (sounds.size) return true
  if (typeof document === 'undefined') return false
  for (const el of Array.from(document.querySelectorAll<HTMLMediaElement>('audio, video'))) {
    if (el.classList.contains('camera-preview')) continue
    if (!el.paused && !el.ended) return true
  }
  for (const p of youTube) if (busy(p)) return true
  return false
}
