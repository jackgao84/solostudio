/**
 * Her video in time with the demo (version 1.14): the sound of a video file, finding where it is in the
 * song, and keeping two videos together. The music is made up on the spot, never a real song.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { clipFromPair, clipLine, demoChoices, demoLine, demoKey, follow, lineFromPair, pairOf, partOf, sharedPart, songAt, startLine, timeOf, trackKey, type SongLine } from '../../src/model/in-time'
import { placeBySound, soundPrint } from '../../src/model/sound-match'
import { aacSeconds, videoSound, type FileBytes } from '../../src/model/video-sound'
import { swapVideo } from '../../src/model/refs'
import { normalize as normalizeSave } from '../../src/storage/normalize'
import { defaultSave as newSave, type Reference, type SaveData } from '../../src/storage/schema'
import { MUSIC_RATE, inTheRoom, madeUpMusic, slowed } from '../fixtures/made-up-music'

const file = (name: string) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url))
const bytes = (b: Uint8Array): FileBytes & { read_: number } => {
  const f = {
    size: b.length,
    read_: 0,
    read: async (from: number, to: number) => {
      f.read_ += to - from
      return new Uint8Array(b.subarray(from, to))
    },
  }
  return f
}
const cut = (x: Float32Array, from: number, to: number) => x.slice(Math.round(from * MUSIC_RATE), Math.round(to * MUSIC_RATE))

describe('the sound of a video file', () => {
  it('comes out of an iPhone’s .mov as plain AAC, as long as the video', async () => {
    for (const [name, seconds] of [['demo.mov', 26.5], ['practice.mov', 12]] as const) {
      const s = await videoSound(bytes(file(name)))
      expect(s, name).not.toBeNull()
      expect([s!.aac[0], s!.aac[1] & 0xf6], 'the start of an AAC file').toEqual([0xff, 0xf0])
      expect(Math.abs(aacSeconds(s!.aac) - s!.lead - seconds), name).toBeLessThan(0.1)
      expect(s!.lead, 'the encoder’s run-up').toBeGreaterThan(0)
      expect(s!.lead).toBeLessThan(0.2)
    }
  })

  it('stops at the most it is asked for, reading no more than that', async () => {
    const f = bytes(file('demo.mov'))
    const s = await videoSound(f, 5)
    expect(aacSeconds(s!.aac)).toBeGreaterThan(4.9)
    expect(aacSeconds(s!.aac)).toBeLessThan(5.2)
    expect(f.read_).toBeLessThan(f.size / 2)
  })

  it('is null for anything else: a sound file, a cut-off video, an empty file', async () => {
    const mov = file('practice.mov')
    for (const b of [new Uint8Array(0), new Uint8Array(500).fill(7), mov.subarray(0, 4000), Buffer.from('RIFF....WAVEfmt ')]) expect(await videoSound(bytes(b))).toBeNull()
  })
})

describe('where a recording is in the song', () => {
  const song = madeUpMusic(100)
  const print = soundPrint(song, MUSIC_RATE)
  const place = (x: Float32Array, opts = {}) => placeBySound(print, soundPrint(x, MUSIC_RATE), opts)

  it('finds a noisy recording with a voice over it, to a twentieth of a second', () => {
    for (const [at, len] of [[12.4, 25], [47.15, 30], [2.05, 90]]) {
      const p = place(inTheRoom(cut(song, at, at + len), { noise: 0.4, voice: 1, seed: at }))
      expect(p?.sure, `at ${at}`).toBe(true)
      expect(p!.speed).toBe(1)
      expect(Math.abs(p!.at - at), `at ${at}`).toBeLessThan(0.05)
    }
  })

  it('knows when the music was slowed down for practice', () => {
    for (const speed of [0.75, 0.5]) {
      const p = place(inTheRoom(slowed(cut(song, 20.3, 38.3), speed)))
      expect(p, `${speed}`).toMatchObject({ speed, sure: true })
      expect(Math.abs(p!.at - 20.3)).toBeLessThan(0.08)
    }
  })

  it('finds one that starts before the music does', () => {
    const x = new Float32Array(25 * MUSIC_RATE)
    x.set(cut(song, 0, 16), 9 * MUSIC_RATE)
    const p = place(inTheRoom(x))
    expect(p?.sure).toBe(true)
    expect(p!.at).toBeCloseTo(-9, 1)
  })

  it('places a short one inside the section it is of', () => {
    const p = place(inTheRoom(cut(song, 62.4, 69.4)), { within: { start: 64, end: 74 } })
    expect(Math.abs(p!.at - 62.4)).toBeLessThan(0.05)
  })

  it('is never sure about another song, noise or silence', () => {
    const r = madeUpMusic(40, 99, 93)
    expect(place(inTheRoom(cut(r, 5, 35)))?.sure ?? false).toBe(false)
    expect(place(inTheRoom(new Float32Array(20 * MUSIC_RATE).fill(0.0001), { noise: 900 }))?.sure ?? false).toBe(false)
    expect(place(new Float32Array(20 * MUSIC_RATE))).toBeNull()
    expect(place(cut(song, 10, 11))).toBeNull()
  })
})

const save = (change: (d: SaveData) => void = () => undefined): SaveData => {
  const d = newSave()
  d.track.mediaId = 'track-1'
  d.sections = [
    { id: 'a', name: 'Intro', start: 0, end: 10 },
    { id: 'b', name: 'Verse', start: 10, end: 30 },
    { id: 'c', name: 'Chorus', start: 30, end: 50 },
    { id: 'd', name: 'Outro', start: 50, end: 60 },
  ].map((s) => ({ id: s.id, name: s.name, lines: [], track: { start: s.start, end: s.end }, refs: {}, createdAt: '2026-01-01' }))
  change(d)
  return d
}
const local = (id: string, more: Partial<Reference> = {}): Reference => ({ id, role: 'local', label: 'Teacher demo', kind: 'local', youtubeId: '', mediaId: `video-${id}`, fileName: 'demo.mov', synced: true, alreadyMirrored: false, mirror: false, ...more })
const line = (at: number, speed = 1): SongLine => ({ at, speed, by: 'sound', track: 'track-1' })

describe('two videos of the same song', () => {
  it('a moment in one is the same moment of the song in the other', () => {
    const demo = line(-2.5)
    for (const clip of [line(8), line(8, 0.75), line(-4, 0.5)]) {
      const p = pairOf(demo, clip)
      for (const t of [3, 12, 20.25]) expect(songAt(clip, t * p.rate + p.shift)).toBeCloseTo(songAt(demo, t), 6)
      expect(lineFromPair(p, clip, 'hand').at).toBeCloseTo(demo.at, 6)
      expect(clipFromPair(p, demo, 'hand').at).toBeCloseTo(clip.at, 6)
      expect(clipFromPair(p, demo, 'hand').speed).toBeCloseTo(clip.speed, 6)
      expect(lineFromPair(p, clip, 'hand').speed).toBeCloseTo(demo.speed, 6)
    }
    expect(timeOf(demo, 0)).toBe(2.5)
  })

  it('plays only the part both of them have', () => {
    // The demo's music starts at 2.5 seconds; hers starts 8 seconds into the song and lasts 12.
    const p = pairOf(line(-2.5), line(8))
    expect(sharedPart(p, 26.5, 12)).toEqual({ from: 10.5, to: 22.5 })
    expect(sharedPart(p, 9, 12), 'nothing in common').toBeNull()
    expect(sharedPart(p, null, 12)).toEqual({ from: 10.5, to: 22.5 })
  })

  it('knows a demo’s place from its own line, or from its section marks', () => {
    const d = save((d) => {
      d.refs.push(local('x', { lined: line(-2.5) }), local('y'), local('z'))
      d.sections[1].refs.y = { start: 14, end: 34.1 }
      d.sections[2].refs.y = { start: 34.2, end: 54 }
      d.sections[1].refs.z = { start: 20, end: 60 }
    })
    const ref = (id: string) => d.refs.find((r) => r.id === id)!
    expect(demoLine(d, ref('x'), 'b')).toMatchObject({ at: -2.5, speed: 1, by: 'sound' })
    expect(demoLine(d, ref('y'), 'b'), 'a tap a little out is still full speed').toMatchObject({ at: -4, speed: 1, by: 'marks' })
    expect(demoLine(d, ref('y'), null), 'the whole song: from the first marked section').toMatchObject({ at: -4, speed: 1 })
    expect(demoLine(d, ref('z'), 'b'), 'a video at half speed').toMatchObject({ at: 0, speed: 0.5 })
    expect(demoLine(d, ref('z'), 'c'), 'no marks there: from the section that has them').toMatchObject({ speed: 0.5 })
    expect(demoLine(d, local('q'), 'b')).toBeNull()
    // Another track: its line was measured on the old one.
    d.track.mediaId = 'track-2'
    expect(demoLine(d, ref('x'), 'b')).toBeNull()
  })

  it('knows her video’s place: measured, or where the app started the music for her', () => {
    const d = save()
    const at = (m: object, id: string) => clipLine(d, { group: id, ...m } as Parameters<typeof clipLine>[1])
    expect(at({ lined: line(9.7) }, 'section:b')).toMatchObject({ at: 9.7 })
    expect(at({}, 'section:b'), 'filmed before 1.14: two seconds before the section').toMatchObject({ at: 8, speed: 1, by: 'start' })
    expect(at({}, 'run')).toMatchObject({ at: 0 })
    expect(at({ added: true }, 'section:b'), 'a video from Photos has to be found').toBeNull()
    expect(at({ added: true, lined: { ...line(3), track: 'old' } }, 'section:b')).toBeNull()
    expect(at({}, 'section:gone')).toBeNull()
  })

  it('knows where a clip it filmed starts, from the music and the recording running together', () => {
    // The music began 0.18 seconds after the recording did; one reading in the middle is wild.
    const seen = Array.from({ length: 60 }, (_, i) => ({ clip: i / 60 + 0.1, song: i < 5 ? 8 : 8 + i / 60 + 0.1 - 0.18 + (i === 40 ? 3 : 0) }))
    expect(startLine(seen, 8, 'track-1')).toEqual({ at: 7.82, speed: 1, by: 'start', track: 'track-1' })
    expect(startLine([], 8, 'track-1').at, 'stopped at once').toBe(8)
  })

  it('offers the dances to watch with, the teacher’s own first, never the karaoke or a talking tutorial', () => {
    const yt = (id: string, role: Reference['role']) => local(id, { role, kind: 'youtube', youtubeId: 'abcdefghijk', mediaId: null })
    const d = save((d) => (d.refs = [yt('k', 'karaoke'), yt('l', 'listen'), yt('t', 'tutorialFull'), yt('m', 'mirrored'), yt('p', 'performance'), yt('s', 'slow'), local('x'), local('gone', { mediaId: null })]))
    expect(demoChoices(d).map((r) => r.id)).toEqual(['x', 'p', 'm'])
  })

  it('works out which part of the song a video is of', () => {
    const d = save()
    expect(partOf(d, line(9), 20)).toBe('b')
    expect(partOf(d, line(28), 24)).toBe('c')
    expect(partOf(d, line(9, 0.5), 40), 'at half speed').toBe('b')
    expect(partOf(d, line(-5), 70)).toBe('run')
    expect(partOf(d, line(2), 45), 'most of the routine').toBe('run')
    expect(partOf(d, line(-30), 25)).toBeNull()
    expect(partOf(save((d) => (d.sections = [])), line(0), 60)).toBe('run')
  })
})

describe('keeping her video with the demo', () => {
  const pair = { shift: -10.5, rate: 1 }
  const now = { demo: 15, moving: true, clip: 4.5, clipMoving: true, clipLength: 12, speed: 1, late: 0 }

  it('leaves it alone while they are together', () => {
    expect(follow(pair, now)).toEqual({ play: true, rate: 1, seek: null })
  })
  it('hurries or eases it back when it slips a little, and jumps when it is far off', () => {
    const behind = follow(pair, { ...now, clip: 4.3 })
    expect(behind.seek).toBeNull()
    expect(behind.rate).toBeGreaterThan(1.05)
    expect(behind.rate).toBeLessThanOrEqual(1.2)
    expect(follow(pair, { ...now, clip: 4.7 }).rate).toBeLessThan(0.95)
    expect(follow(pair, { ...now, clip: 7 }).seek).toBeCloseTo(4.5)
    expect(follow(pair, { ...now, clip: 7, late: 0.2 }).seek, 'allowing for how long a jump takes').toBeCloseTo(4.7)
  })
  it('waits with the demo: an advert, a stop, or before and after her part', () => {
    expect(follow(pair, { ...now, moving: false })).toMatchObject({ play: false, seek: null })
    expect(follow(pair, { ...now, moving: false, clip: 9 })).toMatchObject({ play: false, seek: 4.5 })
    expect(follow(pair, { ...now, demo: 6, clip: 3 })).toMatchObject({ play: false, seek: 0 })
    expect(follow(pair, { ...now, demo: 23, clip: 11.98 })).toMatchObject({ play: false, seek: null })
  })
  it('plays at the speed she picked, and at the speed she was practising at', () => {
    expect(follow(pair, { ...now, speed: 0.5 }).rate).toBe(0.5)
    expect(follow({ shift: -14, rate: 4 / 3 }, { ...now, clip: 6 }).rate).toBeCloseTo(4 / 3)
  })
})

describe('what is kept', () => {
  it('a video’s place stays in the save and its backup, and nothing is added to an older save', () => {
    const d = save((d) => d.refs.push(local('x', { lined: line(-2.5) }), local('y')))
    const back = normalizeSave(JSON.parse(JSON.stringify(d)))
    expect(back.refs.find((r) => r.id === 'x')!.lined).toEqual(line(-2.5))
    expect('lined' in back.refs.find((r) => r.id === 'y')!).toBe(false)
    expect(normalizeSave({ ...d, refs: [{ ...local('x'), lined: { at: 'soon', speed: 0 } }] }).refs[0].lined).toBeUndefined()
  })
  it('swapping a YouTube video forgets where the old one was', () => {
    const d = save((d) => (d.refs = [local('p', { kind: 'youtube', role: 'performance', mediaId: null, youtubeId: 'abcdefghijk', lined: line(1) })]))
    const before = demoKey(d.refs[0])
    swapVideo(d, 'p', 'kjihgfedcba')
    expect(d.refs[0].lined).toBeUndefined()
    expect(demoKey(d.refs[0])).not.toBe(before)
  })
  it('a place belongs to the music it was measured on', () => {
    const d = save()
    expect(trackKey(d)).toBe('track-1')
    d.track.mediaId = null
    d.track.standInYoutubeId = 'abcdefghijk'
    expect(trackKey(d)).toBe('yt:abcdefghijk')
  })
})
