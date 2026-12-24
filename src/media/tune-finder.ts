/**
 * The page's side of finding the tunes of her song (version 1.16): it opens the files, one at a time, and hands
 * them to a worker (tune-worker.ts), which is ended as soon as it has answered or the grown-up has left.
 */
import { decode } from '../audio/narration'
import { audioContext } from '../audio/sfx'
import type { Found } from '../model/take-away'
import type { LineSpan } from '../model/tune'
import type { FromFinder, ToFinder } from './tune-worker'

export type { Found } from '../model/take-away'

/** With no news from the worker for this long, there won't be any. */
const QUIET_MS = 120_000
/** Opening the files is about this much of the wait. */
const OPENING = 0.2

/**
 * The tune of each line, from the voice on its own or from a full song beside the karaoke of the same recording.
 * Give it every line of the song: where one ends is where the next begins. `done` never rejects; `stop` ends it at
 * any time, and `done` is then 'failed'.
 */
export function findTunes(
  input: { voice: Blob } | { mix: Blob; music: Blob; offset: number },
  lines: readonly LineSpan[],
  onProgress: (share: number) => void,
): { done: Promise<Found>; stop: () => void } {
  let stop = (): void => undefined
  const done = new Promise<Found>((resolve) => {
    const worker = new Worker(new URL('./tune-worker.ts', import.meta.url), { type: 'module' })
    let late = 0
    let over = false
    const end = (found: Found) => {
      over = true
      window.clearTimeout(late)
      worker.terminate()
      resolve(found)
    }
    const fail = (why: unknown) => {
      if (over) return
      console.warn('[solostudio] the tunes were not found', why)
      end({ kind: 'failed' })
    }
    const wait = () => {
      window.clearTimeout(late)
      late = window.setTimeout(() => fail('no answer'), QUIET_MS)
    }
    stop = () => end({ kind: 'failed' })
    worker.onerror = (e) => {
      e.preventDefault()
      fail(e.message)
    }
    worker.onmessage = ({ data }: MessageEvent<FromFinder>) => {
      if (over) return
      if ('found' in data) return end(data.found)
      wait()
      onProgress(OPENING + (1 - OPENING) * data.share)
    }
    const send = (m: ToFinder, give: Transferable[] = []) => over || worker.postMessage(m, give)

    /** Opens a file and hands over a copy of each side, so that only one whole file is ever open. */
    const open = async (file: Blob, of: 'voice' | 'music') => {
      const c = audioContext()
      if (!c) throw new Error('no Web Audio')
      const sound = await decode(c, await file.arrayBuffer())
      for (let i = 0; i < Math.min(2, sound.numberOfChannels); i++) {
        const side = sound.getChannelData(i).slice()
        send({ of, rate: sound.sampleRate, side }, [side.buffer])
      }
    }
    const start = async () => {
      if ('voice' in input) await open(input.voice, 'voice')
      else {
        await open(input.mix, 'voice')
        if (over) return
        onProgress(OPENING / 2)
        await open(input.music, 'music')
      }
      if (over) return
      onProgress(OPENING)
      send({ lines, offset: 'voice' in input ? null : input.offset })
      wait()
    }
    start().catch(fail)
  })
  return { done, stop: () => stop() }
}
