/**
 * The body tracker's files (version 1.15): fetched once and kept; and the tracker as it is built in can't
 * send anything to anyone.
 */
import { readFileSync } from 'node:fs'
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import { bodyFiles as get, fetchAhead, onIpad } from '../../src/media/body-files'
import { BODY_DB, PREFIX } from '../../src/storage/keys'
import { bodyFiles as built, silenced } from '../../vite-body-tracker'

const FILES = { model: { file: 'body/pose-1.task', size: 3 }, wasm: { file: 'body/vision-1.wasm', size: 5 } }
function site(files = FILES) {
  const asked: string[] = []
  return {
    asked,
    load: async (file: string) => {
      asked.push(file)
      const f = Object.values(files).find((f) => f.file === file)
      if (!f) throw new Error('404')
      return new Uint8Array(f.size).fill(7).buffer
    },
  }
}

describe('the body tracker’s files', () => {
  it('are fetched the first time only, and never twice at once', async () => {
    const factory = new IDBFactory()
    const s = site()
    const [a, b] = await Promise.all([get({ files: FILES, factory, load: s.load }), get({ files: FILES, factory, load: s.load })])
    expect(a.model.byteLength).toBe(3)
    expect(a.wasm.size).toBe(5)
    expect(a.wasm.type).toBe('application/wasm')
    expect(b).toBe(a)
    expect(s.asked).toEqual(['body/pose-1.task', 'body/vision-1.wasm'])
    const gone = site()
    const again = await get({ files: FILES, factory, load: async () => Promise.reject(new Error('offline')) })
    expect(new Uint8Array(again.model)).toEqual(new Uint8Array([7, 7, 7]))
    expect(gone.asked).toEqual([])
    expect(BODY_DB.startsWith(PREFIX)).toBe(true)
  })

  it('half a file isn’t kept, and what did arrive isn’t fetched again', async () => {
    const factory = new IDBFactory()
    await expect(get({ files: FILES, factory, load: async (f) => new Uint8Array(f.includes('pose') ? 3 : 2).buffer })).rejects.toThrow('2 bytes, not 5')
    const s = site()
    await get({ files: FILES, factory, load: s.load })
    expect(s.asked).toEqual(['body/vision-1.wasm'])
  })

  it('a new tracker is fetched, and the old one makes room', async () => {
    const factory = new IDBFactory()
    await get({ files: FILES, factory, load: site().load })
    const next = { ...FILES, model: { file: 'body/pose-2.task', size: 4 } }
    const s = site(next)
    expect((await get({ files: next, factory, load: s.load })).model.byteLength).toBe(4)
    expect(s.asked).toEqual(['body/pose-2.task'])
    const back = site()
    await get({ files: FILES, factory, load: back.load })
    expect(back.asked, 'the first one was thrown away').toEqual(['body/pose-1.task'])
  })

  it('with no room for them on the iPad they aren’t fetched ahead again and again', async () => {
    const factory = new IDBFactory()
    const s = site()
    const { put } = IDBObjectStore.prototype
    IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError') }
    try {
      await fetchAhead({ files: FILES, factory, load: s.load })
      expect(s.asked).toHaveLength(2)
      await fetchAhead({ files: FILES, factory, load: s.load })
      expect(s.asked, 'not a second time').toHaveLength(2)
    } finally {
      IDBObjectStore.prototype.put = put
    }
    // She needs them, and by now there is room.
    await get({ files: FILES, factory, load: s.load })
    expect(await onIpad({ files: FILES, factory })).toBe(true)
  })

  it('with nowhere to keep them they still work, this time', async () => {
    const full = { open: () => { throw new Error('no storage') } } as unknown as IDBFactory
    const s = site()
    expect((await get({ files: FILES, factory: full, load: s.load })).model.byteLength).toBe(3)
  })
})

describe('the body tracker as it is built in', () => {
  const code = readFileSync(new URL('../../node_modules/@mediapipe/tasks-vision/vision_bundle.mjs', import.meta.url), 'utf8')

  it('has no address left in it, and never starts reporting', () => {
    expect(code, 'as it comes, it reports to its maker').toContain('odml.pa.googleapis.com')
    const out = silenced(code)
    expect(out.match(/https?:\/\/[^"'`\s]+/g)).toBeNull()
    expect(out).not.toContain('setInterval(()=>{this.flush()}')
    expect(() => new Function(out.replace(/export\s*\{[^}]*\};?/g, '').replace(/import\.meta/g, '({})').replace(/\/\/# sourceMappingURL.*/, '')), 'still code').not.toThrow()
  })

  it('stops the build when the tracker isn’t the one this was written for', () => {
    expect(() => silenced(code.replace('https://odml.pa.googleapis.com/v1/log', 'https://elsewhere.example/log'))).toThrow(/isn't the one/)
    expect(() => silenced(silenced(code))).toThrow(/isn't the one/)
  })

  it('knows its two files by name and size', () => {
    const f = built()
    expect(f.model).toEqual({ file: 'body/pose-59929e1d1ee9.task', size: 5777746 })
    expect(f.wasm).toEqual({ file: 'body/vision-9551169cf8ba.wasm', size: 13793942 })
  })
})
