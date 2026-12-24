/**
 * Her video in time with the demo (version 1.14): the sound of a video file, finding where it is in the
 * song, and keeping two videos together. The music is made up on the spot, never a real song.
 */
import { readFileSync } from 'node:fs'
import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import { fillMarks, forgetPlace } from '../../src/model/demo-marks'
import { clipFromPair, clipLine, demoChoices, demoLine, demoKey, firstDemo, follow, knownSpan, lineFromPair, outOfDate, pairOf, partOf, sharedPart, songAt, songClock, timeOf, trackKey, type SongLine } from '../../src/model/in-time'
import { placeBySound, soundPrint } from '../../src/model/sound-match'
import { aacSeconds, videoSound, type FileBytes } from '../../src/model/video-sound'
import { swapVideo } from '../../src/model/refs'
import { normalize as normalizeSave } from '../../src/storage/normalize'
import { MediaDb } from '../../src/storage/media'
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

  it('with no edit list the run-up is the usual one, as Safari takes it (her track as an .m4a has none)', async () => {
    const b = Buffer.from(file('practice.mov'))
    for (let i = b.indexOf('edts'); i > 0; i = b.indexOf('edts')) b.write('free', i, 'latin1')
    const s = await videoSound(bytes(b))
    expect(s!.rate).toBe(22050)
    expect(s!.lead).toBeCloseTo(2112 / 22050, 5)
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

  it('finds one that is mostly talk before the music, or runs on long after it', () => {
    for (const [before, from, to] of [[35.5, 0, 21.5], [20, 40, 55]]) {
      const x = new Float32Array((before + to - from) * MUSIC_RATE)
      x.set(cut(song, from, to), Math.round(before * MUSIC_RATE))
      const p = place(inTheRoom(x, { noise: 0.4, voice: 1 }))
      expect(p?.sure, `${before} s before`).toBe(true)
      expect(Math.abs(p!.at - (from - before))).toBeLessThan(0.1)
    }
    const end = new Float32Array(50 * MUSIC_RATE)
    end.set(cut(song, 82, 100), 0)
    expect(place(inTheRoom(end))).toMatchObject({ sure: true, at: expect.closeTo(82, 0) })
  })

  it('is never sure about less than ten seconds of music, unless it knows the section', () => {
    for (const at of [3.2, 21.7, 48.1, 90.5]) {
      const x = cut(song, at, at + 6)
      expect(place(inTheRoom(x))?.sure ?? false).toBe(false)
      expect(place(inTheRoom(slowed(x, 0.5)))?.sure ?? false, 'twelve seconds long, but six of music').toBe(false)
    }
    expect(place(inTheRoom(cut(song, 48.1, 54.1)), { within: { start: 46, end: 58 } })?.at).toBeCloseTo(48.1, 1)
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
    expect(demoLine(d, { ...ref('y'), synced: false }, 'b'), 'a tutorial stops to talk, so it is never in time').toBeNull()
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
    const c = songClock(8)
    for (let i = 0; i < 60; i++) c.tick(i < 5 ? 8 : 8 + i / 60 + 0.1 - 0.18 + (i === 40 ? 3 : 0), i / 60 + 0.1)
    expect(c.line('track-1')).toEqual({ at: 7.82, speed: 1, by: 'start', track: 'track-1' })
    expect(songClock(8).line('track-1').at, 'stopped at once').toBe(8)
  })
  it('knows it too when a stand-in video loads for ten seconds first, and tells its time in steps', () => {
    const c = songClock(8)
    for (let i = 0; i < 1200; i++) {
      const clip = i / 60
      const song = clip < 10 ? 8 : 8 + Math.floor((clip - 10) * 4) / 4
      c.tick(song, clip)
    }
    expect(c.line('yt:abcdefghijk').at).toBeCloseTo(-2, 1)
  })

  it('offers the dances to watch with, the teacher’s own first, never the karaoke or a talking tutorial', () => {
    const yt = (id: string, role: Reference['role']) => local(id, { role, kind: 'youtube', youtubeId: 'abcdefghijk', mediaId: null })
    const d = save((d) => (d.refs = [yt('k', 'karaoke'), yt('l', 'listen'), yt('t', 'tutorialFull'), yt('m', 'mirrored'), yt('p', 'performance'), yt('s', 'slow'), local('x'), local('gone', { mediaId: null })]))
    expect(demoChoices(d).map((r) => r.id)).toEqual(['x', 'p', 'm'])
  })

  it('starts with the teacher’s demo, unless another is known to have more of her part in it', () => {
    const [a, b] = [local('a', { heard: { length: 20, made: {} } }), local('b', { heard: { length: 30, made: {} } })]
    const tube = local('t', { role: 'performance', kind: 'youtube', youtubeId: 'abcdefghijk', mediaId: null })
    const first = (demos: Reference[], pairs: Record<string, { shift: number; rate: number }>) => firstDemo(demos, (r) => pairs[r.id] ?? null, 12)?.id
    // Nothing known yet: the teacher's own, which can be listened to.
    expect(first([a, tube], {})).toBe('a')
    expect(first([a, tube], { t: { shift: 0, rate: 1 } })).toBe('a')
    // One short demo for each part: a has none of hers, b all of it.
    expect(first([a, b], { a: { shift: -40, rate: 1 }, b: { shift: -5, rate: 1 } })).toBe('b')
    // Only the last seconds of it are in a.
    expect(first([a, b], { a: { shift: -18, rate: 1 }, b: { shift: -5, rate: 1 } })).toBe('b')
    expect(first([a, tube], { a: { shift: -40, rate: 1 }, t: { shift: -60, rate: 1 } })).toBe('t')
    // As good as each other: the teacher's.
    expect(first([a, tube], { a: { shift: -8, rate: 1 }, t: { shift: -60, rate: 1 } })).toBe('a')
    // None has any of it: still the teacher's, and the screen says so.
    expect(first([a, b], { a: { shift: -40, rate: 1 }, b: { shift: -50, rate: 1 } })).toBe('a')
    expect(first([], {})).toBeUndefined()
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
    expect(partOf(save((d) => d.sections.forEach((s) => (s.track = { start: null, end: null }))), line(0), 10), 'no section has its times yet: she is asked').toBeNull()
  })
})

describe('what is only true for another recording, or another song', () => {
  it('while the words wait to be lined up with her track, their times don’t say which part a video is', () => {
    const waiting = save((d) => (d.wizard.lineUp = true))
    expect(partOf(waiting, line(9), 20)).toBeNull()
    expect(knownSpan(waiting, 'b')).toBeNull()
    expect(knownSpan(save(), 'b')).toMatchObject({ start: 10 })
    expect(knownSpan(save(), 'run')).toBeNull()
  })

  it('a demo heard on an earlier track is out of date; one a grown-up marked is not', () => {
    const now = trackKey(save())
    const d = save()
    expect(outOfDate(d, local('h', { lined: { ...line(3), track: now }, heard: { length: 30, made: {} } }))).toBe(false)
    expect(outOfDate(d, local('h', { lined: { ...line(3), track: 'track-old' }, heard: { length: 30, made: {} } }))).toBe(true)
    expect(outOfDate(d, local('h'))).toBe(false)
  })

  it('a clip keeps which song it is of', async () => {
    const db = await MediaDb.open({ factory: new IDBFactory() })
    const blob = new Blob([new Uint8Array([1])], { type: 'video/mp4' })
    await db.put({ id: 'c', kind: 'clip', name: 'run', type: blob.type, size: 1, createdAt: 1, group: 'run', song: 'song-2', blob })
    expect((await db.meta('c'))!.song).toBe('song-2')
    expect((await db.list('clip'))[0].song).toBe('song-2')
    db.close()
  })
})

describe('a demo’s speed, from taps on it', () => {
  const marked = (marks: Record<string, [number, number]>) => {
    const d = save((d) => {
      d.refs.push(local('y'))
      for (const [id, [start, end]] of Object.entries(marks)) d.sections.find((s) => s.id === id)!.refs.y = { start, end }
    })
    return (section: string | null) => demoLine(d, d.refs.find((r) => r.id === 'y')!, section)
  }
  it('a last section that runs on to the end of the video doesn’t make it a slow one', () => {
    expect(marked({ d: [54, 76] })('d')).toMatchObject({ at: -4, speed: 1 })
    expect(marked({ a: [4, 14], b: [14, 34], c: [34, 54], d: [54, 76] })('d')).toMatchObject({ at: -4, speed: 1 })
  })
  it('taps a little out don’t either; a video that really is slower is', () => {
    expect(marked({ a: [3.87, 14.14], b: [14.14, 34] })(null)).toMatchObject({ speed: 1 })
    expect(marked({ a: [2, 15.4], b: [15.4, 42] })('b')).toMatchObject({ speed: 0.75 })
    expect(marked({ a: [2, 14.5], b: [14.5, 39.5], c: [39.5, 64.5], d: [64.5, 77] })('b')!.speed).toBeCloseTo(0.8, 2)
  })
})

describe('the marks the app makes on a demo it has heard', () => {
  const heard = (change: (d: SaveData) => void = () => undefined) =>
    save((d) => {
      d.refs.push(local('x', { lined: line(-2.5), heard: { length: 64, made: {} } }))
      change(d)
    })
  const marks = (d: SaveData) => d.sections.map((s) => s.refs.x ?? null)

  it('go on every section, and move when her sections’ times do', () => {
    const d = heard()
    expect(fillMarks(d)).toBe(4)
    expect(marks(d)).toEqual([{ start: 2.5, end: 12.5 }, { start: 12.5, end: 32.5 }, { start: 32.5, end: 52.5 }, { start: 52.5, end: 62.5 }])
    d.sections[1].track = { start: 11, end: 30 }
    fillMarks(d)
    expect(marks(d)[1]).toEqual({ start: 13.5, end: 32.5 })
    const before = JSON.stringify(d)
    fillMarks(d)
    expect(JSON.stringify(d), 'nothing to do changes nothing').toBe(before)
  })
  it('wait until the sections fit her track, and come by themselves once they do', () => {
    const d = heard((d) => (d.wizard.lineUp = true))
    expect(fillMarks(d)).toBe(0)
    expect(marks(d)).toEqual([null, null, null, null])
    delete d.wizard.lineUp
    expect(fillMarks(d)).toBe(4)
    const untimed = heard((d) => d.sections.forEach((s) => (s.track = { start: null, end: null })))
    expect(fillMarks(untimed)).toBe(0)
    untimed.sections[2].track = { start: 30, end: 50 }
    expect(fillMarks(untimed)).toBe(1)
    expect(marks(untimed)[2]).toEqual({ start: 32.5, end: 52.5 })
  })
  it('never touch a grown-up’s marks; once a grown-up marks that video it is theirs, and what they tapped counts', () => {
    const d = heard((d) => (d.sections[0].refs.x = { start: 3, end: 12 }))
    fillMarks(d)
    expect(marks(d)[0]).toEqual({ start: 3, end: 12 })
    d.sections[1].refs.x = { start: 13.1, end: 33.1 }
    forgetPlace(d, 'x')
    d.sections[2].track = { start: 31, end: 50 }
    fillMarks(d)
    expect(marks(d)[2], 'left where it was').toEqual({ start: 32.5, end: 52.5 })
    expect(demoLine(d, d.refs.find((r) => r.id === 'x')!, 'b')).toMatchObject({ by: 'marks', at: expect.closeTo(-3.1, 5) })
  })
  it('stay as they are when her track is another one', () => {
    const d = heard()
    fillMarks(d)
    d.track.mediaId = 'track-2'
    d.sections[1].track = { start: 14, end: 34 }
    expect(fillMarks(d)).toBe(0)
    expect(marks(d)[1]).toEqual({ start: 12.5, end: 32.5 })
  })
  it('are kept in the save, and a video without them has nothing added', () => {
    const d = heard()
    fillMarks(d)
    const back = normalizeSave(JSON.parse(JSON.stringify(d)))
    expect(back.refs.find((r) => r.id === 'x')).toEqual(d.refs.find((r) => r.id === 'x'))
    expect('heard' in normalizeSave({ ...d, refs: [local('y')] }).refs[0]).toBe(false)
  })
})

describe('keeping her video with the demo', () => {
  const pair = { shift: -10.5, rate: 1 }
  const now = { demo: 15, moving: true, clip: 4.5, clipMoving: true, clipLength: 12, speed: 1, late: 0 }

  it('leaves it alone while they are together', () => {
    expect(follow(pair, now)).toEqual({ play: true, rate: 1, seek: null })
  })
  it('jumps when it is far off; a small slip is judged over a moment first (see pair-player)', () => {
    expect(follow(pair, { ...now, clip: 4.3 })).toEqual({ play: true, rate: 1, seek: null })
    expect(follow(pair, { ...now, clip: 7 }).seek).toBeCloseTo(4.5)
    expect(follow(pair, { ...now, clip: 7, late: 0.2 }).seek, 'allowing for how long a jump takes').toBeCloseTo(4.7)
  })
  it('waits with the demo: an advert, a stop, or before and after her part', () => {
    expect(follow(pair, { ...now, moving: false })).toMatchObject({ play: false, seek: null })
    expect(follow(pair, { ...now, moving: false, clip: 9 })).toMatchObject({ play: false, seek: 4.5 })
    expect(follow(pair, { ...now, demo: 6, clip: 3 })).toMatchObject({ play: false, seek: 0 })
    expect(follow(pair, { ...now, demo: 23, clip: 11.98 })).toMatchObject({ play: false, seek: null })
  })
  it('never jumps past the end of her clip, and never plays it again from there', () => {
    expect(follow(pair, { ...now, demo: 22.2, clip: 11, late: 0.4 })).toMatchObject({ play: true, seek: null })
    expect(follow(pair, { ...now, demo: 22.2, clip: 12 })).toMatchObject({ play: false, seek: null })
    expect(follow(pair, { ...now, demo: 15, clip: 12 }), 'her loop went back').toMatchObject({ play: true, seek: 4.5 })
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
