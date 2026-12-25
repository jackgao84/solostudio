/**
 * Version 1.16: finding the tunes of her song in a file. What is promised, on made-up songs whose every note is known:
 *  - From a full song beside the karaoke of the same recording, each line's notes are the ones the singer sang, though
 *    the files start at different moments or one runs a little faster.
 *  - It knows when it can't: another recording, the part after a cut, a file with music where a voice should be, a
 *    voice with a loud echo. Then it says so, or leaves those lines empty. It never guesses.
 *  - The worker gives the page what the model finds, and an answer even when something is wrong with the files.
 *  - It says when the karaoke was made by a program that takes the voice out of a song.
 *  - On the page, only one whole file is open at a time, `done` always answers, and nothing goes on after `stop`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { rms } from '../../src/model/dsp'
import { nearlySilent, takeAway, trusted, TRUST, tunesInMix, tunesInVoice, withoutEcho, type Found } from '../../src/model/take-away'
import type { LineSpan } from '../../src/model/tune'
import type { FromFinder, ToFinder } from '../../src/media/tune-worker'
import { later, madeUpMusic, madeUpSong, RATE, voiceTakenOut, withEcho, type Song } from '../fixtures/made-up-song'

const sound = vi.hoisted(() => ({ open: 0, most: 0, decode: async (_: unknown): Promise<unknown> => null }))
vi.mock('../../src/audio/sfx', () => ({ audioContext: () => ({}) }))
vi.mock('../../src/audio/narration', () => ({ decode: (_: unknown, data: ArrayBuffer) => sound.decode(data) }))
const { findTunes } = await import('../../src/media/tune-finder')

const songs = new Map<number, Song>()
/** Making one takes longer than reading it, so each is made once. */
const song = (seed: number): Song => {
  if (!songs.has(seed)) songs.set(seed, madeUpSong(seed, { lines: 5 }))
  return songs.get(seed)!
}

/** Of the lines with a tune: how many, and what share of the boxes is over the note that was sung. */
function score(found: Found, s: Song, lines: readonly LineSpan[] = s.lines): { offered: number; right: number } {
  if (found.kind !== 'found') throw new Error(`nothing found: ${found.kind}`)
  let offered = 0
  let boxes = 0
  let good = 0
  for (const l of lines) {
    const { notes } = found.lines[l.id]
    if (notes.length) offered++
    boxes += notes.length
    notes.forEach(([start], i) => expect(start).toBeGreaterThanOrEqual(i ? notes[i - 1][0] + notes[i - 1][1] - 0.002 : 0))
    for (const [start, length, semitone] of notes) {
      const from = start + l.from
      const on = s.truth[l.id].reduce((t, [a, d, m]) => t + (m === semitone ? Math.max(0, Math.min(from + length, a + d + 0.05) - Math.max(from, a - 0.05)) : 0), 0)
      if (on >= length / 2) good++
    }
  }
  return { offered, right: boxes ? good / boxes : 1 }
}

describe('a full song and its karaoke', () => {
  it('gives each line the notes that were sung', () => {
    const shares: number[] = []
    const all = [1, 2].map((seed) => {
      const s = song(seed)
      const found = tunesInMix(s.mix, s.music, RATE, s.offset, s.lines, (share) => shares.push(share))
      expect(found).toMatchObject({ kind: 'found', rough: null })
      return score(found, s)
    })
    expect(all[0].offered + all[1].offered).toBeGreaterThanOrEqual(9) // of 10
    for (const x of all) expect(x.right).toBeGreaterThan(0.95)
    expect(Math.max(...shares)).toBeLessThanOrEqual(1)
  })

  it('works when one file runs a tenth of a percent faster, and when the start was only nearly found', () => {
    const s = song(1)
    const x = score(tunesInMix(s.parts.music.map((m) => later(m.map((v, i) => v + s.parts.voice[i]), s.offset, 1.001)), s.music, RATE, s.offset + 0.4, s.lines), s)
    expect(x.offered).toBeGreaterThanOrEqual(4) // of 5
    expect(x.right).toBeGreaterThan(0.95)
  })

  it('takes the echo off what is left, too', () => {
    const s = song(2)
    const echoed = withEcho(s.parts.voice, 0.6, 0.32)
    const mix = s.parts.music.map((m) => later(m.map((v, i) => Math.tanh((v + echoed[i]) * 1.2) / 1.2), s.offset))
    const x = score(tunesInMix(mix, s.music, RATE, s.offset, s.lines), s)
    expect(x.offered).toBeGreaterThanOrEqual(3) // of 5; one or none with the echo left on
    expect(x.right).toBeGreaterThan(0.95)
  })

  it('takes the music well down where nobody sings, though the karaoke’s bass swells as its treble fades, and one file has only one side', () => {
    const s = song(2)
    const swelling = s.music.map((m) => {
      let low = 0
      return m.map((v, i) => {
        low += 0.2 * (v - low)
        const more = 0.6 * Math.sin((2 * Math.PI * i) / RATE / 14)
        return low * (1 + more) + (v - low) * (1 - more)
      })
    })
    const one = s.mix[0].map((v, i) => (v + s.mix[1][i]) / 2)
    const t = takeAway([one], swelling, RATE, s.offset)
    expect(t.voice.length).toBe(s.music[0].length)
    // The second before the first line: only music.
    const [from, to] = [(s.lines[0].from - 1.2) * RATE, (s.lines[0].from - 0.2) * RATE].map(Math.round)
    expect(20 * Math.log10(rms(t.voice, from, to) / rms(s.music[0], from, to))).toBeLessThan(-35)
  })
})

describe('in the worker', () => {
  it('reads both files, one side at a time, and answers as the model does', async () => {
    const said: FromFinder[] = []
    const scope = { onmessage: null as ((e: { data: ToFinder }) => void) | null, postMessage: (m: FromFinder) => said.push(m) }
    vi.stubGlobal('self', scope)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    /** A new worker each time, as on the page. */
    const ask = async (...sent: ToFinder[]) => {
      vi.resetModules()
      said.length = 0
      await import('../../src/media/tune-worker')
      for (const data of sent) scope.onmessage!({ data })
      return said.at(-1)
    }
    const s = madeUpSong(4, { lines: 1 })
    const side = (of: 'voice' | 'music', x: Float32Array, rate = RATE): ToFinder => ({ of, rate, side: x })
    const both = [side('voice', s.mix[0]), side('voice', s.mix[1]), side('music', s.music[0]), side('music', s.music[1])]
    const found = tunesInMix(s.mix, s.music, RATE, s.offset, s.lines)
    expect(score(found, s).offered).toBe(1)
    expect(await ask(...both, { lines: s.lines, offset: s.offset })).toEqual({ found })
    expect(said.length).toBeGreaterThan(2)
    expect(await ask(side('voice', s.voice), { lines: s.lines, offset: null })).toEqual({ found: tunesInVoice([s.voice], RATE, s.lines) })
    // Two files that come out at different speeds, or nothing to read: an answer all the same.
    expect(await ask(both[0], side('music', s.music[0], 22050), { lines: s.lines, offset: 0 })).toEqual({ found: { kind: 'failed' } })
    expect(await ask({ lines: s.lines, offset: null })).toEqual({ found: { kind: 'failed' } })
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })
})

describe('when it can’t', () => {
  it('knows another recording of the same song', () => {
    const s = song(1)
    const other = madeUpMusic(78, s.voice.length / RATE, 55.05, 100)
    expect(tunesInMix(s.mix, other, RATE, s.offset, s.lines)).toEqual({ kind: 'notSame' })
    expect(tunesInMix(s.mix, s.music, RATE, s.offset, s.lines.map((l) => ({ ...l, edge: true })))).toEqual({ kind: 'notSame' })
  })

  it('leaves the lines after a cut empty, and keeps the ones before it', () => {
    const s = song(2)
    const at = Math.round(s.lines[3].from * RATE)
    const bar = Math.round(2.4 * RATE)
    const cut = s.music.map((m) => {
      const out = new Float32Array(m.length)
      out.set(m.subarray(0, at))
      out.set(m.subarray(at + bar), at)
      return out
    })
    const found = tunesInMix(s.mix, cut, RATE, s.offset, s.lines)
    expect(score(found, s, s.lines.slice(3)).offered).toBe(0)
    const before = score(found, s, s.lines.slice(0, 3))
    expect(before.offered).toBeGreaterThanOrEqual(2) // of 3
    expect(before.right).toBeGreaterThan(0.95)
  })

  it('trusts a line only when all of it is in step, and it gets quiet nearby', () => {
    const same = new Float32Array(40).fill(0.5)
    const left = new Float32Array(80).fill(-3)
    left.fill(-25, 34, 44)
    expect(trusted({ same, left }, 5, 9)).toBe(true)
    expect(trusted({ same, left: left.map(() => -10) }, 5, 9)).toBe(false)
    const once = same.slice()
    once[14] = 0.02
    expect(trusted({ same: once, left }, 5, 9)).toBe(false)
    expect(trusted({ same: once, left }, 9, 13)).toBe(true)
    expect(trusted({ same: same.map(() => NaN), left }, 5, 9)).toBe(false)
    // Quiet at 8.5 to 11 seconds says nothing about a line at 25.
    const [long, loud] = [new Float32Array(80).fill(0.5), new Float32Array(160).fill(-3)]
    loud.set(left)
    expect(trusted({ same: long, left: loud }, 25, 29)).toBe(false)
  })

  it('says when a program took the voice out to make the karaoke', () => {
    const s = song(1)
    expect(tunesInMix(s.mix, voiceTakenOut(s), RATE, s.offset, s.lines)).toMatchObject({ kind: 'found', rough: 'remover' })
  })

  it('survives silence and files too short to say anything', () => {
    const none = new Float32Array(RATE * 8)
    const lines = [{ id: 'Line 1 of Verse 1', from: 1, to: 4 }]
    expect(tunesInMix([none], [none], RATE, 0, lines)).toEqual({ kind: 'notSame' })
    expect(tunesInMix([none.subarray(0, 100)], [none.subarray(0, 100)], RATE, 0, lines)).toEqual({ kind: 'notSame' })
    expect(tunesInVoice([none], RATE, lines)).toMatchObject({ kind: 'found', lines: { 'Line 1 of Verse 1': { notes: [], sung: true } } })
  })
})

describe('a voice on its own', () => {
  it('gives each line the notes that were sung', () => {
    const s = song(2)
    const x = score(tunesInVoice([s.voice], RATE, s.lines), s)
    expect(x.offered).toBeGreaterThanOrEqual(4)
    expect(x.right).toBeGreaterThan(0.95)
  })

  it('is told from a song with its music by the silence in it', () => {
    for (const seed of [1, 2]) {
      const s = song(seed)
      expect(nearlySilent(s.voice, RATE)).toBeGreaterThan(TRUST.silent * 1.5)
      expect(nearlySilent(s.mix[0], RATE)).toBeLessThan(TRUST.silent / 2)
      expect(tunesInVoice(s.mix, RATE, s.lines)).toEqual({ kind: 'notVoice' })
    }
  })

  it('is read without the echo on it', () => {
    const s = song(2)
    const wet = withEcho(s.voice, 0.6, 0.32)
    const dry = withoutEcho(wet, RATE)
    expect(dry.echo).toBeCloseTo(0.6, 2)
    expect(dry.loud).toBeCloseTo(0.32, 1)
    const off = (x: Float32Array) => rms(x.map((v, i) => v - s.voice[i]))
    expect(off(dry.voice)).toBeLessThan(off(wet) * 0.85)
    const x = score(tunesInVoice([wet], RATE, s.lines), s)
    expect(x.offered).toBeGreaterThanOrEqual(3)
    expect(x.right).toBeGreaterThan(0.93)
  })

  it('is left alone when there is no echo', () => {
    const s = song(1)
    const dry = withoutEcho(s.voice, RATE)
    expect(dry.voice).toBe(s.voice)
    expect(dry.echo).toBe(0)
  })

  it('gets no tunes when the echo is too loud to take off', () => {
    const s = song(1)
    const found = tunesInVoice([withEcho(s.voice, 0.6, 0.55)], RATE, s.lines)
    expect(found).toMatchObject({ kind: 'found', rough: 'echo' })
    expect(score(found, s).offered).toBe(0)
  })
})

describe('on the page', () => {
  let workers: FakeWorker[] = []
  type Sent = { of?: string; rate?: number; side?: Float32Array; lines?: unknown; offset?: number | null }
  class FakeWorker {
    onmessage: ((e: { data: unknown }) => void) | null = null
    onerror: ((e: unknown) => void) | null = null
    running = true
    got: Sent[] = []
    constructor() {
      workers.push(this)
    }
    postMessage(m: Sent, transfer: Transferable[] = []): void {
      if (!this.running) throw new Error('sent to a worker that has ended')
      this.got.push(structuredClone(m, { transfer }))
    }
    terminate(): void {
      this.running = false
    }
  }
  const lines = [{ id: 'Line 1 of Verse 1', from: 0, to: 2 }]
  const file = (n: number) => new Blob([new Uint8Array(n)])
  /** The size of the file is how many sides it has. */
  const opened = (data: ArrayBuffer) => {
    const sides = Array.from({ length: data.byteLength }, (_, i) => new Float32Array(4).fill(i + 1))
    return { sampleRate: 48000, numberOfChannels: sides.length, getChannelData: (i: number) => sides[i] }
  }
  const soon = () => new Promise((resolve) => setTimeout(resolve, 5))
  const say = (data: unknown) => workers[0].onmessage?.({ data })

  beforeEach(() => {
    workers = []
    sound.decode = async (data) => opened(data as ArrayBuffer)
    vi.stubGlobal('Worker', FakeWorker)
    vi.stubGlobal('window', globalThis)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('hands over both files, one after the other, then asks', async () => {
    let open = 0
    sound.decode = async (data) => {
      expect(++open).toBe(1)
      await soon()
      open--
      return opened(data as ArrayBuffer)
    }
    const shares: number[] = []
    const { done } = findTunes({ mix: file(3), music: file(1), offset: 0.5 }, lines, (s) => shares.push(s))
    await soon()
    await soon()
    await soon()
    expect(workers[0].got.map((m) => m.of ?? 'ask')).toEqual(['voice', 'voice', 'music', 'ask'])
    expect(workers[0].got.slice(0, 3).map((m) => m.side![0])).toEqual([1, 2, 1])
    expect(workers[0].got[3]).toEqual({ lines, offset: 0.5 })
    say({ share: 0.5 })
    say({ share: 1 })
    expect(shares).toEqual([...shares].sort((a, b) => a - b))
    expect(shares.at(-1)).toBeCloseTo(1)
    say({ found: { kind: 'notSame' } })
    expect(await done).toEqual({ kind: 'notSame' })
    expect(workers[0].running).toBe(false)
  })

  it('asks about a voice on its own without an offset', async () => {
    const { done } = findTunes({ voice: file(1) }, lines, () => undefined)
    await soon()
    expect(workers[0].got.at(-1)).toEqual({ lines, offset: null })
    say({ found: { kind: 'notVoice' } })
    expect(await done).toEqual({ kind: 'notVoice' })
  })

  it('answers when a file can’t be opened, or the worker stops', async () => {
    sound.decode = async () => Promise.reject(new Error('not a sound'))
    expect(await findTunes({ voice: file(1) }, lines, () => undefined).done).toEqual({ kind: 'failed' })
    sound.decode = async (data) => opened(data as ArrayBuffer)
    const { done } = findTunes({ voice: file(1) }, lines, () => undefined)
    await soon()
    workers[1].onerror?.({ preventDefault: () => undefined, message: 'gone' })
    expect(await done).toEqual({ kind: 'failed' })
    expect(workers.some((w) => w.running)).toBe(false)
  })

  it('waits as long as there is news, and gives up two minutes after the last', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const { done } = findTunes({ voice: file(1) }, lines, () => undefined)
      let found: unknown = null
      void done.then((f) => (found = f))
      const turn = () => new Promise((resolve) => setImmediate(resolve))
      while (workers[0].got.length < 2) await turn()
      vi.advanceTimersByTime(100_000)
      say({ share: 0.5 })
      vi.advanceTimersByTime(100_000)
      await turn()
      expect(found).toBe(null)
      vi.advanceTimersByTime(30_000)
      await turn()
      expect(found).toEqual({ kind: 'failed' })
      expect(workers[0].running).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('stops at any time, and says nothing more', async () => {
    const shares: number[] = []
    const { done, stop } = findTunes({ mix: file(2), music: file(2), offset: 0 }, lines, (s) => shares.push(s))
    stop()
    expect(await done).toEqual({ kind: 'failed' })
    await soon()
    say({ share: 0.5 })
    expect(shares).toEqual([])
    expect(workers[0]).toMatchObject({ running: false, got: [] })
  })
})
