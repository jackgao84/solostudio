/**
 * Which microphone the iPad has given us, by its name (version 1.20). Bluetooth headphones record like a phone call, so
 * she is told the iPad's own sounds better. Anything else is only called what it calls itself: nothing is guessed.
 */
export type MicKind = 'own' | 'bluetooth' | 'other'

const BLUETOOTH = /air ?pods|beats\b|\bbuds|bluetooth|\bbt\b|hands-?free/i
const OWN = /\b(ipad|iphone|ipod|macbook|imac|built-?in|(front|back|bottom) micro)/i

export function micKind(name: string): MicKind {
  if (BLUETOOTH.test(name)) return 'bluetooth'
  return OWN.test(name) ? 'own' : 'other'
}
