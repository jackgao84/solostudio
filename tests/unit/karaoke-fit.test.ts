/**
 * A karaoke video that fits (the version after 1.11): the words' times only stay right all the way
 * through on the same cut of the song, so the app reads how long each karaoke video is and picks one
 * about as long as the song. Measured on five well-known songs: the same recording is within 8 seconds,
 * the big karaoke channels add 20 to 27 seconds of title cards, and piano, live or other-language
 * versions, which don't fit whatever their length, say so in their titles.
 */
import { describe, expect, it } from 'vitest'
import { addLengths, bestKaraoke, fitOf, KARAOKE_ASKED, KARAOKE_OFFERED, parseLength, findVideos, type Candidate } from '../../src/model/find-videos'

const KEY = `AIza${'x'.repeat(35)}`
const id = (n: number) => `V${n}`.padEnd(11, 'x')
const video = (n: number, length: number | undefined, title = `Test Song (Karaoke ${n})`): Candidate => ({ youtubeId: id(n), title, channel: 'A channel', ...(length === undefined ? {} : { length }) })
const answer = (status: number, body: unknown) => Promise.resolve({ ok: status === 200, status, json: () => Promise.resolve(body) })
const first = (list: Candidate[], song: number | null, typed = 'Test Song') => bestKaraoke(list, song, typed)[0].youtubeId

describe('how long a video is', () => {
  it('reads YouTube’s way of writing it', () => {
    expect(parseLength('PT3M48S')).toBe(228)
    expect(parseLength('PT4M')).toBe(240)
    expect(parseLength('PT59S')).toBe(59)
    expect(parseLength('PT1H2M3S')).toBe(3723)
    for (const bad of ['', 'P0D', 'PT', 'three minutes', null, undefined, 5]) expect(parseLength(bad)).toBeNull()
  })

  it('asks once for all of them, and only for their lengths', async () => {
    const asked: URL[] = []
    const r = await addLengths(KEY, [video(1, undefined), video(2, undefined)], (u) => {
      asked.push(new URL(u))
      return answer(200, { items: [{ id: id(2), contentDetails: { duration: 'PT3M50S' } }, { id: id(1), contentDetails: { duration: 'PT4M10S' } }] })
    })
    expect(asked).toHaveLength(1)
    expect(asked[0].origin + asked[0].pathname).toBe('https://www.googleapis.com/youtube/v3/videos')
    expect(asked[0].searchParams.get('part')).toBe('contentDetails')
    expect(asked[0].searchParams.get('id')).toBe(`${id(1)},${id(2)}`)
    expect([...asked[0].searchParams.keys()].sort()).toEqual(['id', 'key', 'part'])
    expect(r.map((c) => c.length)).toEqual([250, 230])
  })

  it('carries on without them when YouTube won’t say', async () => {
    const list = [video(1, undefined)]
    expect(await addLengths(KEY, list, () => answer(403, {}))).toEqual(list)
    expect(await addLengths(KEY, list, () => Promise.reject(new TypeError('offline')))).toEqual(list)
    expect(await addLengths(KEY, list, () => answer(200, { items: 'no' }))).toEqual(list)
    let n = 0
    expect(await addLengths(KEY, [], () => (n++, answer(200, {})))).toEqual([])
    expect(n).toBe(0)
  })
})

describe('whether it fits the song', () => {
  it('fits when it is the same cut, with or without a karaoke channel’s title cards', () => {
    for (const len of [224, 228, 231, 236]) expect(fitOf(len, 228), `${len} s`).toBe('same')
    for (const len of [247, 250, 255]) expect(fitOf(len, 228), `${len} s`).toBe('longer')
    for (const len of [150, 215, 281, 338]) expect(fitOf(len, 228), `${len} s`).toBe('off')
  })

  it('says nothing when either length isn’t known', () => {
    expect(fitOf(undefined, 228)).toBeNull()
    expect(fitOf(228, null)).toBeNull()
  })
})

describe('which karaoke video comes first', () => {
  it('the same length first, then one with title cards, then the rest, in YouTube’s own order', () => {
    const list = [video(1, 250), video(2, 338), video(3, 231), video(4, 229)]
    expect(bestKaraoke(list, 228, 'Test Song').map((c) => c.youtubeId)).toEqual([id(3), id(4), id(1), id(2)])
  })

  it('not a piano, live, slowed or other-language version, even one of the right length', () => {
    for (const other of ['Piano Karaoke', 'Acoustic Karaoke', 'Karaoke, Live from the Hall', 'Karaoke (Slowed)', 'Karaoke in JAZZ style', 'Japanese Version (Karaoke)', 'Karaoke remix']) {
      expect(first([video(1, 228, `Test Song - ${other}`), video(2, 250)], 228), other).toBe(id(2))
    }
    // Unless that is the version asked for.
    expect(first([video(1, 228, 'Test Song acoustic karaoke'), video(2, 250)], 228, 'Test Song acoustic')).toBe(id(1))
  })

  it('one that says it is karaoke before one that doesn’t', () => {
    expect(first([video(1, 228, 'Test Song official video'), video(2, 250)], 228)).toBe(id(2))
  })

  it('keeps YouTube’s order when the lengths aren’t known, and offers only a few', () => {
    const many = Array.from({ length: KARAOKE_ASKED }, (_, i) => video(i, undefined))
    expect(bestKaraoke(many, 228, 'Test Song').map((c) => c.youtubeId)).toEqual(many.slice(0, KARAOKE_OFFERED).map((c) => c.youtubeId))
    expect(bestKaraoke(many, null, 'Test Song')).toHaveLength(KARAOKE_OFFERED)
    expect(bestKaraoke([], 228, 'Test Song')).toEqual([])
  })

  it('has enough to choose from: more are asked for in the same search', async () => {
    const max: Record<string, string | null> = {}
    await findVideos(KEY, 'Song', (u) => {
      const q = new URL(u).searchParams
      max[q.get('q')!] = q.get('maxResults')
      return answer(200, { items: [] })
    })
    expect(max['Song karaoke instrumental']).toBe(String(KARAOKE_ASKED))
    expect(max['Song lyrics']).toBe('3')
  })
})
