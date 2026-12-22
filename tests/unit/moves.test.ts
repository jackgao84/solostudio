/**
 * Moves (version 1.9): skills that belong to no song. Isolations, robot, waves and shapes, and steps.
 *  - each move is short: what it is, a few steps, something to try, her own teachers first;
 *  - her ticks and a grown-up's video swaps are kept with her lessons, and only once there are any,
 *    so a save from before Moves loads exactly as it was;
 *  - a tick is a tick: nothing counts, ranks or grades them.
 */
import { describe, expect, it } from 'vitest'
import { kidStrings } from '../../src/content'
import { TEACHERS_FIRST } from '../../src/content/lessons'
import { MOVES, MOVE_GROUPS, moveVideo } from '../../src/content/moves'
import { isMoveDone, tickMove } from '../../src/model/moves'
import { normalize } from '../../src/storage/normalize'
import { MOVE_IDS, defaultSave } from '../../src/storage/schema'

const words = (s: string) => s.split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w))

describe('the moves', () => {
  it('cover isolations, robot, waves and steps, four of each', () => {
    expect(MOVE_GROUPS.map((g) => g.id)).toEqual(['isolations', 'robot', 'waves', 'steps'])
    for (const g of MOVE_GROUPS) expect(MOVES.filter((m) => m.group === g.id), g.id).toHaveLength(4)
    expect(MOVES.map((m) => m.id)).toEqual([...MOVE_IDS])
    expect(new Set(MOVE_IDS).size).toBe(MOVE_IDS.length)
    for (const id of ['head', 'shoulders', 'chest', 'hips', 'dime-stops', 'robot', 'arm-wave', 'body-wave'] as const) expect(MOVE_IDS).toContain(id)
  })

  it('are short: three to five steps, each a line or two', () => {
    for (const m of MOVES) {
      expect(m.steps.length, m.id).toBeGreaterThanOrEqual(3)
      expect(m.steps.length, m.id).toBeLessThanOrEqual(5)
      for (const s of [m.what, ...m.steps, m.tryIt]) expect(words(s).length, `${m.id}: ${s}`).toBeLessThanOrEqual(26)
      expect(words([m.what, ...m.steps, m.tryIt].join(' ')).length, m.id).toBeLessThanOrEqual(110)
      expect(m.tryIt, m.id).toMatch(/^Try it: /)
      expect(m.teachersFirst, m.id).toBe(TEACHERS_FIRST)
    }
  })

  it('are all in REVIEW.md’s list of what she sees', () => {
    const seen = new Set(kidStrings().map((s) => s.text))
    for (const m of MOVES) for (const t of [m.title, m.what, ...m.steps, m.tryIt]) expect(seen.has(t), t).toBe(true)
    for (const g of MOVE_GROUPS) for (const t of [g.title, g.about]) expect(seen.has(t), t).toBe(true)
  })

  it('look after her body: gentle for the neck, a safe floor for sliding, and stop if it hurts', () => {
    const text = (id: string) => MOVES.filter((m) => m.id === id).flatMap((m) => [m.what, ...m.steps, m.tryIt]).join(' ')
    expect(text('head')).toMatch(/gentl|slow/i)
    expect(text('moonwalk')).toMatch(/floor/i)
    expect(kidStrings().filter((s) => s.where.startsWith('kid.moves.')).map((s) => s.text).join(' ')).toMatch(/warm up.*hurts/is)
  })

  it('each have a video, and a grown-up’s own one is used when there is one', () => {
    for (const m of MOVES) {
      expect(m.video.youtubeId, m.id).toMatch(/^[A-Za-z0-9_-]{11}$/)
      expect(m.video.start, m.id).toBeGreaterThanOrEqual(0)
      expect(moveVideo(m.id, defaultSave())).toEqual(m.video)
    }
    const d = defaultSave()
    d.lessons.moves = { done: [], videos: { head: { youtubeId: 'AAAAAAAAAAA', start: 12 } } }
    expect(moveVideo('head', d)).toEqual({ youtubeId: 'AAAAAAAAAAA', start: 12 })
    expect(moveVideo('chest', d)).toEqual(MOVES.find((m) => m.id === 'chest')!.video)
  })
})

describe('her ticks', () => {
  it('are kept once each, and can be taken off again', () => {
    const d = defaultSave()
    expect(isMoveDone(d, 'robot')).toBe(false)
    tickMove(d, 'robot', true)
    tickMove(d, 'robot', true)
    expect(d.lessons.moves!.done).toEqual(['robot'])
    expect(isMoveDone(d, 'robot')).toBe(true)
    tickMove(d, 'robot', false)
    expect(isMoveDone(d, 'robot')).toBe(false)
  })

  it('come back after saving; anything unknown or broken is dropped', () => {
    const d = defaultSave()
    tickMove(d, 'arm-wave', true)
    d.lessons.moves!.videos.head = { youtubeId: 'AAAAAAAAAAA', start: 5 }
    expect(normalize(JSON.parse(JSON.stringify(d)))).toEqual(d)
    const raw = JSON.parse(JSON.stringify(d))
    raw.lessons.moves = { done: ['arm-wave', 'arm-wave', 'backflip', 3], videos: { head: { youtubeId: 'short', start: 1 }, backflip: { youtubeId: 'AAAAAAAAAAA', start: 1 }, hips: { youtubeId: 'BBBBBBBBBBB', start: -4 } } }
    expect(normalize(raw).lessons.moves).toEqual({ done: ['arm-wave'], videos: { hips: { youtubeId: 'BBBBBBBBBBB', start: 0 } } })
    raw.lessons.moves = 'lots'
    expect(normalize(raw).lessons).not.toHaveProperty('moves')
  })

  it('a save from before Moves loads exactly as it was, with nothing added', () => {
    const before = defaultSave()
    before.lessons.done = ['counting']
    before.lessons.videos = { marking: { youtubeId: 'CCCCCCCCCCC', start: 3 } }
    const after = normalize(JSON.parse(JSON.stringify(before)))
    expect(JSON.stringify(after)).toBe(JSON.stringify(before))
    expect(Object.keys(after.lessons)).toEqual(['done', 'videos'])
  })
})
