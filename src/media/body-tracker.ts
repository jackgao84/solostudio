/**
 * The page's side of the body tracker (version 1.15): it starts the sealed worker (body-worker.ts), hands
 * it its files, and shows it one picture at a time. Only points on a body come back.
 */
import type { Points } from '../model/moments'
import { bodyFiles } from './body-files'
import type { FromTracker, ToTracker } from './body-worker'

export interface Seen {
  at: Points | null
  again: Points | null
}
export interface BodyTracker {
  /** Look at what a video shows now, both ways round. Null when it can't be drawn; rejects once the tracker is gone. */
  look(v: HTMLVideoElement): Promise<Seen | null>
  close(): void
}

/** The longest side of the picture it gets: more makes it slower and no better. */
const LONGEST = 640
/** Starting takes a second or two on an old iPad; much longer, and it isn't going to. */
const START_MS = 30_000

let can: boolean | null = null
/** Whether this iPad can run it at all: before iPadOS 17 there is no WebGL away from the page, which the tracker asks for. */
export function canTrack(): boolean {
  try {
    can ??= typeof Worker === 'function' && typeof WebAssembly === 'object' && 'requestVideoFrameCallback' in HTMLVideoElement.prototype && !!new OffscreenCanvas(1, 1).getContext('webgl2')
  } catch {
    can = false
  }
  return can
}

/**
 * `starting` is called once its files are here and the heavy part begins. The signal ends it at any time: a
 * page she has left never starts it.
 */
export async function openTracker(signal: AbortSignal, starting: () => void): Promise<BodyTracker> {
  const { model, wasm } = await bodyFiles()
  signal.throwIfAborted()
  starting()
  const worker = new Worker(new URL('./body-worker.ts', import.meta.url), { type: 'module' })
  const waiting = new Map<number, { resolve(s: Seen): void; reject(e: Error): void }>()
  let id = 0
  let gone: Error | null = null
  let started: { resolve(): void; reject(e: Error): void } | null = null
  const end = (why: Error) => {
    if (gone) return
    gone = why
    worker.terminate()
    started?.reject(why)
    for (const w of waiting.values()) w.reject(why)
    waiting.clear()
  }
  signal.addEventListener('abort', () => end(new Error('closed')), { once: true })
  worker.onerror = (e) => {
    e.preventDefault()
    end(new Error(e.message || 'the body tracker did not load'))
  }
  worker.onmessage = ({ data }: MessageEvent<FromTracker>) => {
    if ('failed' in data) return end(new Error(data.failed))
    if ('ready' in data) return started?.resolve()
    waiting.get(data.id)?.resolve({ at: data.at, again: data.again })
    waiting.delete(data.id)
  }
  const late = window.setTimeout(() => end(new Error('the body tracker did not start')), START_MS)
  try {
    await new Promise<void>((resolve, reject) => {
      started = { resolve, reject }
      // A copy each: another page may be waiting for the same file.
      worker.postMessage({ start: { model, wasm } } satisfies ToTracker)
    })
  } catch (err) {
    end(err instanceof Error ? err : new Error(String(err)))
    throw err
  } finally {
    window.clearTimeout(late)
    started = null
  }

  const [plain, turned] = [document.createElement('canvas'), document.createElement('canvas')]
  return {
    look: async (v) => {
      if (gone) throw gone
      const most = Math.max(v.videoWidth, v.videoHeight)
      if (!most) return null
      const k = Math.min(1, LONGEST / most)
      const [w, h] = [Math.round(v.videoWidth * k), Math.round(v.videoHeight * k)]
      const [a, b] = [plain.getContext('2d'), turned.getContext('2d')]
      if (!a || !b) return null
      if (plain.width !== w || plain.height !== h) {
        plain.width = turned.width = w
        plain.height = turned.height = h
      }
      a.drawImage(v, 0, 0, w, h)
      b.setTransform(-1, 0, 0, 1, w, 0)
      b.drawImage(plain, 0, 0)
      const [look, again] = await Promise.all([createImageBitmap(plain), createImageBitmap(turned)])
      if (gone) throw gone
      const my = ++id
      return new Promise<Seen>((resolve, reject) => {
        waiting.set(my, { resolve, reject })
        worker.postMessage({ look, again, id: my } satisfies ToTracker, [look, again])
      })
    },
    close: () => end(new Error('closed')),
  }
}
