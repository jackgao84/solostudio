/**
 * Around the moments to watch again (version 1.15): which of her own videos goes beside which, that what
 * was found stays with her video, and that no line about it says how well she did or what was different.
 */
import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import { kidStrings } from '../../src/content'
import { nearest } from '../../src/model/clips'
import type { KeptMoments } from '../../src/model/moments'
import { MediaDb } from '../../src/storage/media'

describe('another video of her own to watch beside this one', () => {
  const [a, b, c] = [1, 2, 3].map((createdAt) => ({ id: `clip-${createdAt}`, createdAt }))
  it('is the newest one before it, so she sees what is new', () => {
    expect(nearest([a, b], c)).toBe(b)
    expect(nearest([c, a], b)).toBe(a)
  })
  it('is the newest there is when this one is the oldest, and none when there is no other', () => {
    expect(nearest([b, c], a)).toBe(c)
    expect(nearest([], a)).toBeNull()
  })
})

describe('what was found', () => {
  const found: KeptMoments = { when: 5, shift: -10.5, rate: 1, from: 10.5, to: 22.5, turned: false, why: 'found', list: [{ part: 'arms', from: 16, to: 17.2 }] }
  const blob = new Blob([new Uint8Array([1])], { type: 'video/mp4' })
  const clip = { id: 'c', kind: 'clip' as const, name: 'run', type: blob.type, size: 1, createdAt: 1, group: 'run', blob }

  it('stays with her video, beside what it was found next to, and a video from before has none', async () => {
    const db = await MediaDb.open({ factory: new IDBFactory() })
    await db.put(clip)
    expect((await db.meta('c'))!.moments).toBeUndefined()
    expect(await db.note('c', { moments: { demo: found } })).toBe(true)
    expect((await db.meta('c'))!.moments).toEqual({ demo: found })
    const whole = (await db.get('c'))!
    await db.put({ ...whole, id: 'copy' })
    expect((await db.meta('copy'))!.moments).toEqual({ demo: found })
    db.close()
  })
})

describe('the lines about it', () => {
  const lines = kidStrings().filter((s) => s.where.startsWith('kid.moments.'))
  it('are there, and say nothing about how well, how much or what was different', () => {
    expect(lines.length).toBeGreaterThanOrEqual(7)
    const never = /%|\d|\b(better|worse|early|earlier|late|later|behind|ahead|higher|lower|changed?|missed|mistakes?|should|same|almost|wrong|right|different(ly)?|difference|match(es|ed)?|score|good|great)\b/i
    expect(lines.filter((s) => never.test(s.text)).map((s) => `${s.where}: ${s.text}`)).toEqual([])
  })
})
