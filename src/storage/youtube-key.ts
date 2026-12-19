/**
 * The grown-ups' YouTube key for Find videos (version 1.8): on this iPad only, shared by every child,
 * and never part of a save or a backup.
 */
import { cleanKey } from '../model/find-videos'
import { KEYS } from './keys'

export function readYouTubeKey(): string {
  try {
    return localStorage.getItem(KEYS.youtubeKey) ?? ''
  } catch {
    return ''
  }
}

export function writeYouTubeKey(key: string): void {
  try {
    const k = cleanKey(key)
    if (k) localStorage.setItem(KEYS.youtubeKey, k)
    else localStorage.removeItem(KEYS.youtubeKey)
  } catch {
    // Storage full or blocked: the key just isn't kept.
  }
}
