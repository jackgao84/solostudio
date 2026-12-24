/**
 * The page's side of hearing her singing back (version 1.16): a worker for each go, ended as soon as it has
 * answered or she has left, so the room it needs is given back at once.
 */
import type { BackIn, BackOut } from '../model/studio'
import type { FromStudio } from './studio-worker'

/** A few seconds on an old iPad; much longer, and it isn't going to answer. */
const LONGEST_MS = 120_000

/** Mix a recording. `stop` ends it at any time, and `done` then rejects; what was given is never changed. */
export function hearBackSoon(x: BackIn): { done: Promise<BackOut>; stop: () => void } {
  // Her part may be a small piece of a whole song in memory: only the piece is copied, and the copies are handed over.
  const take = x.take.slice()
  const music = x.music && x.music.map((c) => c.slice())
  let stop = (): void => undefined
  const done = new Promise<BackOut>((resolve, reject) => {
    const worker = new Worker(new URL('./studio-worker.ts', import.meta.url), { type: 'module' })
    const late = setTimeout(() => end(new Error('mixing took too long')), LONGEST_MS)
    const end = (why: Error) => {
      clearTimeout(late)
      worker.terminate()
      reject(why)
    }
    stop = () => end(new Error('closed'))
    worker.onerror = (e) => {
      e.preventDefault()
      end(new Error(e.message || 'the mixing did not load'))
    }
    worker.onmessage = ({ data }: MessageEvent<FromStudio>) => {
      if ('failed' in data) return end(new Error(data.failed))
      resolve(data.out)
      end(new Error('closed'))
    }
    worker.postMessage({ ...x, take, music } satisfies BackIn, [take.buffer, ...(music ?? []).map((c) => c.buffer)])
  })
  // Stopping isn't a mistake: a page that has left needn't listen.
  done.catch(() => undefined)
  return { done, stop: () => stop() }
}
