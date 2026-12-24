/**
 * The page may die while the body tracker works (version 1.15): counted across visits, on stand-in storage,
 * where `visit` is one opening of the page and a visit that doesn't end is a page that died.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { watchGuard } from '../../src/media/watch-guard'

describe('an iPad that closes the page while the tracker works', () => {
  let kept: Map<string, string>
  const storage = () => ({ getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) })
  const open = (version = '1.15.0') => watchGuard(version, storage)
  beforeEach(() => void (kept = new Map()))

  const diesWatching = () => open().page().busy(true)
  /** The tracker starts and is ready, and nothing is played. */
  const onlyStarts = () => {
    const p = open().page()
    p.busy(true)
    p.busy(false)
  }
  const watchesWell = () => {
    const p = open().page()
    p.busy(true)
    p.fine()
  }

  it('is left alone after the second time in a row, also when the tracker only started in between', () => {
    diesWatching()
    expect(open().gaveUp()).toBe(false)
    onlyStarts()
    expect(open().gaveUp()).toBe(false)
    diesWatching()
    expect(open().gaveUp()).toBe(true)
  })

  it('starts counting again once it has watched along and all was well', () => {
    diesWatching()
    watchesWell()
    diesWatching()
    expect(open().gaveUp()).toBe(false)
    watchesWell()
    expect(kept.size).toBe(0)
  })

  it('counts one page once, however often it starts and stops', () => {
    const p = open().page()
    for (let i = 0; i < 5; i++) {
      p.busy(true)
      p.busy(true)
      p.busy(false)
      p.busy(false)
    }
    expect(kept.size).toBe(0)
    p.busy(true)
    expect(open().gaveUp()).toBe(false)
  })

  it('a new version tries again, and storage that is full stops nothing', () => {
    diesWatching()
    diesWatching()
    expect(open().gaveUp()).toBe(true)
    expect(open('1.16.0').gaveUp()).toBe(false)
    const full = watchGuard('1.15.0', () => ({ ...storage(), setItem: () => { throw new Error('full') } }))
    expect(() => full.page().busy(true)).not.toThrow()
  })
})
