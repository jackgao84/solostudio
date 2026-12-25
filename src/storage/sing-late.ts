/** How late the sound comes back on this iPad when she sings (version 1.16; see KEYS.singLate). Null until known. */
import { KEYS } from './keys'

/** Past this it isn't lateness, it is something gone wrong (seconds). */
const MOST = 0.6

export function readSingLate(): number | null {
  try {
    const v = Number.parseFloat(localStorage.getItem(KEYS.singLate) ?? '')
    return v >= 0 && v <= MOST ? v : null
  } catch {
    return null
  }
}

export function writeSingLate(seconds: number): void {
  try {
    localStorage.setItem(KEYS.singLate, String(Math.round(Math.min(MOST, Math.max(0, seconds)) * 1000) / 1000))
  } catch {
    // Storage full or blocked: it is found again next time.
  }
}
