/**
 * Finds the tunes of her song away from the page (version 1.16), so nothing on it stands still meanwhile. See
 * model/take-away.ts and model/tune.ts. The sound comes in one side at a time and is made smaller at once, so
 * a whole song never has to be here at full size.
 */
import { slower } from '../model/dsp'
import { tunesInMix, tunesInVoice, type Found } from '../model/take-away'
import type { LineSpan } from '../model/tune'

/** Plenty for a voice (samples a second), and a third of what a file has. */
const RATE = 16_000

export type ToFinder =
  /** One side of a file: of the voice or the full song, or of her karaoke track. */
  | { of: 'voice' | 'music'; rate: number; side: Float32Array }
  /** All of it is here: find them. `offset` is null for a voice on its own. */
  | { lines: readonly LineSpan[]; offset: number | null }
export type FromFinder = { share: number } | { found: Found }

const scope = self as unknown as { postMessage(m: FromFinder): void }
const voice: Float32Array[] = []
const music: Float32Array[] = []
let rate = 0

self.onmessage = ({ data }: MessageEvent<ToFinder>) => {
  try {
    if ('side' in data) {
      const s = slower(data.rate, RATE)
      if (rate && s.rate !== rate) throw new Error('the two files came at different speeds')
      rate = s.rate
      ;(data.of === 'voice' ? voice : music).push(s.push(data.side))
      return
    }
    const share = (done: number) => scope.postMessage({ share: done })
    scope.postMessage({ found: data.offset == null ? tunesInVoice(voice, rate, data.lines, share) : tunesInMix(voice, music, rate, data.offset, data.lines, share) })
  } catch (e) {
    console.warn('[solostudio] the tunes were not found', e)
    scope.postMessage({ found: { kind: 'failed' } })
  }
}
