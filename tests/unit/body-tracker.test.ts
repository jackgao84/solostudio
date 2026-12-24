/**
 * The page's side of the body tracker (version 1.15), with stand-ins for its files and its worker: two pages
 * may wait for the same files, one she has left never starts, and nothing is left running.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const files = vi.hoisted(() => ({ arrive: () => undefined as void, both: null as Promise<{ model: ArrayBuffer; wasm: Blob }> | null }))
vi.mock('../../src/media/body-files', () => ({ bodyFiles: () => files.both }))
const { openTracker } = await import('../../src/media/body-tracker')

let workers: FakeWorker[] = []
let answer: 'ready' | 'failed' = 'ready'
class FakeWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null
  onerror: ((e: unknown) => void) | null = null
  running = true
  got = 0
  constructor() {
    workers.push(this)
  }
  postMessage(m: { start?: { model: ArrayBuffer } }, transfer: Transferable[] = []): void {
    // What a real one does: a buffer given away is gone, and can't be given twice.
    const copy = structuredClone(m, { transfer })
    this.got = copy.start?.model.byteLength ?? 0
    setTimeout(() => this.running && this.onmessage?.({ data: answer === 'ready' ? { ready: true } : { failed: 'no' } }), 5)
  }
  terminate(): void {
    this.running = false
  }
}

describe('starting the tracker', () => {
  beforeEach(() => {
    workers = []
    answer = 'ready'
    files.both = new Promise((resolve) => (files.arrive = () => resolve({ model: new Uint8Array(8).buffer, wasm: new Blob() })))
    vi.stubGlobal('Worker', FakeWorker)
    vi.stubGlobal('window', globalThis)
    vi.stubGlobal('document', { createElement: () => ({}) })
  })
  afterEach(() => void vi.unstubAllGlobals())

  it('two pages that wait for the same files each get a tracker', async () => {
    const both = [1, 2].map(() => openTracker(new AbortController().signal, () => undefined))
    files.arrive()
    const [a, b] = await Promise.all(both)
    expect(workers.map((w) => w.got)).toEqual([8, 8])
    a.close()
    b.close()
    expect(workers.some((w) => w.running)).toBe(false)
  })

  it('a page she left while its files were on their way never starts one', async () => {
    const left = new AbortController()
    const starting = vi.fn()
    const t = openTracker(left.signal, starting)
    left.abort()
    files.arrive()
    await expect(t).rejects.toThrow()
    expect(workers).toEqual([])
    expect(starting).not.toHaveBeenCalled()
  })

  it('left while it starts, or not able to run: nothing goes on running', async () => {
    const left = new AbortController()
    files.arrive()
    const t = openTracker(left.signal, () => void setTimeout(() => left.abort(), 1))
    await expect(t).rejects.toThrow('closed')
    answer = 'failed'
    await expect(openTracker(new AbortController().signal, () => undefined)).rejects.toThrow('no')
    expect(workers).toHaveLength(2)
    expect(workers.some((w) => w.running)).toBe(false)
  })
})
