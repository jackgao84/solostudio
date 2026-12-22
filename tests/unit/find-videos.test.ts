/**
 * Find videos (version 1.8): one YouTube search per kind of video, with the grown-ups' own key, only
 * videos that play inside other apps, strict safe search; YouTube's refusals said plainly; the picks
 * become a song pack.
 */
import { describe, expect, it } from 'vitest'
import { errorOf, findVideos, looksLikeKey, packFromPicks, parseSearch, searchUrl, SEARCHES, SONGS_PER_DAY, unescapeTitle } from '../../src/model/find-videos'

const KEY = `AIza${'x'.repeat(35)}`
const item = (id: string, title = 'A title', channel = 'A channel') => ({ id: { kind: 'youtube#video', videoId: id }, snippet: { title, channelTitle: channel } })
const ok = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) })

describe('the search', () => {
  it('asks only for videos that can play inside the app, with strict safe search and the key', () => {
    const u = new URL(searchUrl(` ${KEY} `, 'All By Myself', 'karaoke'))
    expect(u.origin + u.pathname).toBe('https://www.googleapis.com/youtube/v3/search')
    expect(u.searchParams.get('videoEmbeddable')).toBe('true')
    expect(u.searchParams.get('type')).toBe('video')
    expect(u.searchParams.get('safeSearch')).toBe('strict')
    expect(u.searchParams.get('q')).toBe('All By Myself karaoke')
    expect(u.searchParams.get('key')).toBe(KEY)
  })

  it('knows a key when it sees one', () => {
    expect(looksLikeKey(KEY)).toBe(true)
    expect(looksLikeKey('hello')).toBe(false)
  })

  it('fits about a dozen songs into YouTube’s daily allowance', () => {
    expect(SONGS_PER_DAY).toBe(Math.floor(100 / SEARCHES.length))
    expect(SONGS_PER_DAY).toBeGreaterThanOrEqual(10)
  })
})

describe('reading answers', () => {
  it('keeps only video ids, with titles made readable', () => {
    expect(parseSearch({ items: [item('AAAAAAAAAAA', 'Rock &amp; Roll &#39;Live&#39;'), { id: { kind: 'youtube#channel', channelId: 'x' } }, item('bad')] })).toEqual([{ youtubeId: 'AAAAAAAAAAA', title: "Rock & Roll 'Live'", channel: 'A channel' }])
    expect(parseSearch(null)).toEqual([])
    expect(unescapeTitle('&quot;Hi&quot; &#x41;')).toBe('"Hi" A')
  })

  it('says why YouTube refused', () => {
    expect(errorOf(403, { error: { errors: [{ reason: 'quotaExceeded' }] } })).toBe('quota')
    expect(errorOf(400, { error: { errors: [{ reason: 'keyInvalid' }] } })).toBe('bad-key')
    expect(errorOf(403, { error: { errors: [{ reason: 'accessNotConfigured' }] } })).toBe('not-enabled')
    expect(errorOf(500, {})).toBe('other')
  })
})

describe('finding videos', () => {
  it('searches once per kind and offers what comes back', async () => {
    const asked: string[] = []
    const r = await findVideos(KEY, 'Song', (u) => {
      asked.push(new URL(u).searchParams.get('q') ?? '')
      return ok({ items: [item(`${String(asked.length).padStart(11, 'v')}`)] })
    })
    expect(r.error).toBeNull()
    expect(asked).toEqual(SEARCHES.map((s) => `Song ${s.words}`))
    expect(r.found.karaoke?.[0].youtubeId).toBe('vvvvvvvvvv8')
  })

  it('stops at a refusal, and says when the iPad is offline or there is no key', async () => {
    let n = 0
    const r = await findVideos(KEY, 'Song', () => (++n === 2 ? Promise.resolve({ ok: false, status: 403, json: () => Promise.resolve({ error: { errors: [{ reason: 'quotaExceeded' }] } }) }) : ok({ items: [] })))
    expect(r.error).toBe('quota')
    expect(n).toBe(2)
    expect((await findVideos(KEY, 'Song', () => Promise.reject(new TypeError('offline')))).error).toBe('offline')
    expect((await findVideos('', 'Song')).error).toBe('no-key')
  })

  it('puts a video already offered for an earlier kind last', async () => {
    const r = await findVideos(KEY, 'Song', () => ok({ items: [item('SAMESAMESAM'), item(`${Math.random().toString(36).slice(2, 13).padEnd(11, 'z')}`)] }))
    expect(r.found.listen?.[0].youtubeId).toBe('SAMESAMESAM')
    expect(r.found.original?.[1].youtubeId).toBe('SAMESAMESAM')
  })
})

describe('picks', () => {
  it('become a song pack with the app’s own names, leaving out the kinds set to None', () => {
    const pack = packFromPicks('Song', { karaoke: 'KKKKKKKKKKK', mirrored: 'MMMMMMMMMMM', listen: null })
    expect(pack).toEqual({
      name: 'Song',
      videos: [
        { role: 'mirrored', name: 'Mirrored follow-along', youtubeId: 'MMMMMMMMMMM' },
        { role: 'karaoke', name: 'Karaoke (no voice)', youtubeId: 'KKKKKKKKKKK' },
      ],
    })
  })
})
