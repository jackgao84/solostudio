/** A few piano keys to tap a tune on (version 1.16, the grown-ups' page). Several can be down at once. */
import { h } from './dom'

const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
export const noteName = (semitone: number): string => `${NAMES[((semitone % 12) + 12) % 12]}${Math.floor(semitone / 12) - 1}`
const isBlack = (semitone: number): boolean => NAMES[((semitone % 12) + 12) % 12].length > 1

/** The white keys shown at once: wide enough for a finger on an upright iPad. */
export const WHITE_KEYS = 10

/** `low` is the first white key. */
export function pianoKeys(low: number, onDown: (semitone: number) => void, onUp: (semitone: number) => void): HTMLElement {
  const el = h('div', { class: 'keys' })
  let white = 0
  for (let s = low; white < WHITE_KEYS || isBlack(s); s++) {
    if (white >= WHITE_KEYS) break
    const black = isBlack(s)
    const key = h('button', { type: 'button', class: `key${black ? ' key--black' : ''}`, 'aria-label': noteName(s), 'data-note': s })
    key.style.setProperty('--at', String(white))
    if (!black) {
      white++
      key.append(h('span', { 'aria-hidden': 'true' }, noteName(s)))
    }
    let down = false
    key.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      if (down) return
      down = true
      key.classList.add('is-down')
      onDown(s)
    })
    const up = () => {
      if (!down) return
      down = false
      key.classList.remove('is-down')
      onUp(s)
    }
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) key.addEventListener(ev, up)
    key.addEventListener('contextmenu', (e) => e.preventDefault())
    el.append(key)
  }
  el.style.setProperty('--keys', String(WHITE_KEYS))
  return el
}
