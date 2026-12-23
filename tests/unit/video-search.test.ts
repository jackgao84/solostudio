/**
 * Searching for one video (version 1.11): a grown-up types what they want (a tutorial, say) and picks
 * from what YouTube finds, for a song she already has, a lesson or a move. The same key, the same
 * safe search and only videos that play inside the app, as when a new song fills in its own.
 */
import { describe, expect, it } from 'vitest'
import { LESSONS } from '../../src/content/lessons'
import { MOVES } from '../../src/content/moves'
import { DEFAULT_REFS } from '../../src/content/references'
import { FOUND, SEARCHES, lessonWords, moveWords, searchVideos, videoWords } from '../../src/model/find-videos'

const KEY = `AIza${'x'.repeat(35)}`
const item = (id: string, title = 'A title', channel = 'A channel') => ({ id: { videoId: id }, snippet: { title, channelTitle: channel } })
const answer = (status: number, body: unknown) => Promise.resolve({ ok: status === 200, status, json: () => Promise.resolve(body) })

describe('one search', () => {
  it('asks YouTube once, for safe videos that play inside the app, and offers what it finds', async () => {
    const asked: URL[] = []
    const r = await searchVideos(KEY, '  Test Song   chorus tutorial ', (u) => {
      asked.push(new URL(u))
      return answer(200, { items: [item('AAAAAAAAAAA', 'Chorus &amp; counts'), item('nope'), item('BBBBBBBBBBB')] })
    })
    expect(asked).toHaveLength(1)
    const q = asked[0].searchParams
    expect(q.get('q')).toBe('Test Song chorus tutorial')
    expect(q.get('safeSearch')).toBe('strict')
    expect(q.get('videoEmbeddable')).toBe('true')
    expect(q.get('maxResults')).toBe(String(FOUND))
    expect(r).toEqual({
      error: null,
      videos: [
        { youtubeId: 'AAAAAAAAAAA', title: 'Chorus & counts', channel: 'A channel' },
        { youtubeId: 'BBBBBBBBBBB', title: 'A title', channel: 'A channel' },
      ],
    })
  })

  it('says why when it can’t: no key, a refusal, or no internet', async () => {
    let n = 0
    const count = () => {
      n++
      return answer(200, {})
    }
    expect(await searchVideos('', 'Test Song', count)).toEqual({ videos: [], error: 'no-key' })
    expect(n).toBe(0)
    expect(await searchVideos(KEY, 'Test Song', () => answer(403, { error: { errors: [{ reason: 'quotaExceeded' }] } }))).toEqual({ videos: [], error: 'quota' })
    expect(await searchVideos(KEY, 'Test Song', () => Promise.reject(new TypeError('offline')))).toEqual({ videos: [], error: 'offline' })
  })
})

describe('the words it starts from', () => {
  it('a song’s video starts from the song and the kind of video', () => {
    for (const s of SEARCHES) expect(videoWords('Test Song', s.role)).toBe(`Test Song ${s.words}`)
    // A video under a grown-up's own name, or a song with no name yet, still starts somewhere useful.
    expect(videoWords('Test Song', 'added')).toBe('Test Song dance tutorial')
    expect(videoWords('', 'mirrored')).toBe('dance practice mirrored')
    for (const r of DEFAULT_REFS) expect(videoWords('Test Song', r.role)).toMatch(/^Test Song \S/)
  })

  it('a lesson or a move starts from its own name, as a tutorial', () => {
    for (const l of LESSONS) expect(lessonWords(l)).toMatch(/tutorial/)
    for (const m of MOVES) {
      expect(moveWords(m)).toMatch(/tutorial/)
      expect(moveWords(m).toLowerCase()).toContain(m.title.toLowerCase().replace(/^the /, ''))
    }
    // "Head" on its own would find anything at all.
    expect(moveWords(MOVES.find((m) => m.id === 'head')!)).toMatch(/isolation/)
  })
})
