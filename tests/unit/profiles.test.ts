/**
 * Profiles (version 1.6): "Who's practising?" and a save for each child.
 *  - the save already on the iPad becomes the first child's, unchanged, and a copy of it is kept
 *    under its own key first (once, never overwritten);
 *  - each other child has a save of their own, under solostudio:profile:<id>:…;
 *  - every key stays under the solostudio: prefix;
 *  - removing a child deletes nothing; the first child and whoever is practising can't be removed;
 *  - clips belong to the child who filmed them (older clips to the first child).
 */
import { describe, expect, it } from 'vitest'
import { clipsOf } from '../../src/model/clips'
import { FIRST_PROFILE, KEYS, PREFIX, saveKeysFor } from '../../src/storage/keys'
import { MAX_PROFILES, addProfile, clipOwner, editProfile, ensureProfiles, freeColour, needsPicker, nextProfileId, normalizeIndex, readIndex, removeProfile, setCurrent, starterSave } from '../../src/storage/profiles'
import { CURRENT_SCHEMA_VERSION, defaultSave } from '../../src/storage/schema'
import { MemoryStorage, Store, loadSave } from '../../src/storage/store'
import { v6Save } from '../fixtures/v6-save'

const NOW = new Date('2031-03-03T09:00:00.000Z')

function iPadOn15(): { storage: MemoryStorage; raw: string } {
  const storage = new MemoryStorage()
  const doc = { ...v6Save(), profile: { name: 'Performer', songName: 'Song A' }, stage: { name: 'Practice Palace', theme: 'ocean', stick: 'cyan' } }
  const raw = JSON.stringify(doc)
  storage.setItem(KEYS.save, raw)
  storage.setItem(KEYS.backup, raw)
  return { storage, raw }
}

describe('the first time version 1.6 opens', () => {
  it('keeps a copy of the save first, leaves the save where it was and makes it the first child’s', () => {
    const { storage, raw } = iPadOn15()
    const r = ensureProfiles(storage, NOW)
    expect(r.kind).toBe('created')
    expect(r.error).toBeNull()
    expect(storage.getItem(KEYS.beforeProfiles)).toBe(raw)
    expect(storage.getItem(KEYS.save)).toBe(raw)
    expect(r.index.profiles).toEqual([{ id: FIRST_PROFILE, name: 'Performer', colour: 'cyan', createdAt: NOW.toISOString() }])
    expect(r.index.current).toBe(FIRST_PROFILE)
    expect(needsPicker(r.index)).toBe(false)
    expect(readIndex(storage)).toEqual(r.index)
  })

  it('loses nothing: the first child’s save loads with everything that was in it', () => {
    const { storage } = iPadOn15()
    const before = v6Save()
    ensureProfiles(storage, NOW)
    const { data, info } = loadSave(storage, saveKeysFor(FIRST_PROFILE))
    expect(info).toEqual({ kind: 'migrated', from: 6 })
    expect(data.schemaVersion).toBe(CURRENT_SCHEMA_VERSION)
    for (const key of ['sections', 'progress', 'parts', 'guide', 'refs', 'track', 'tempo', 'show', 'plan', 'days', 'practisedDays', 'lessons', 'celebrated'] as const) {
      expect(JSON.parse(JSON.stringify(data[key])), key).toEqual(before[key])
    }
    expect(data.profile).toEqual({ name: 'Performer', songName: 'Song A' })
    expect(data.routine).toBe('rapDance')
    expect(data.songs).toEqual([])
  })

  it('never overwrites the copy, and opening again changes nothing', () => {
    const { storage, raw } = iPadOn15()
    ensureProfiles(storage, NOW)
    storage.setItem(KEYS.save, JSON.stringify({ ...JSON.parse(raw), profile: { name: 'Changed', songName: '' } }))
    const again = ensureProfiles(storage, new Date('2031-04-01T00:00:00.000Z'))
    expect(again.kind).toBe('loaded')
    expect(storage.getItem(KEYS.beforeProfiles)).toBe(raw)
    expect(again.index.profiles[0].createdAt).toBe(NOW.toISOString())
  })

  it('uses the backup copy when the save itself is gone', () => {
    const storage = new MemoryStorage()
    const raw = JSON.stringify(v6Save())
    storage.setItem(KEYS.backup, raw)
    ensureProfiles(storage, NOW)
    expect(storage.getItem(KEYS.beforeProfiles)).toBe(raw)
  })

  it('on a new iPad: one child, no copy to keep', () => {
    const storage = new MemoryStorage()
    const r = ensureProfiles(storage, NOW)
    expect(r.index.profiles).toHaveLength(1)
    expect(r.index.profiles[0].name).toBe('')
    expect(storage.getItem(KEYS.beforeProfiles)).toBeNull()
  })

  it('a full iPad: the list is made again next time and the save is untouched', () => {
    const { storage, raw } = iPadOn15()
    const full = new (class extends MemoryStorage {
      override setItem(key: string, value: string): void {
        if (key === KEYS.profiles || key === KEYS.beforeProfiles) throw new Error('QuotaExceededError')
        super.setItem(key, value)
      }
    })()
    for (const k of storage.keys()) full.setItem(k, storage.getItem(k)!)
    const r = ensureProfiles(full, NOW)
    expect(r.error).toMatch(/Quota/)
    expect(full.getItem(KEYS.save)).toBe(raw)
    expect(readIndex(full)).toBeNull()
  })
})

describe('each child’s save', () => {
  it('the first child keeps the keys the app always used; the others have their own', () => {
    expect(saveKeysFor(FIRST_PROFILE)).toEqual({ save: KEYS.save, backup: KEYS.backup })
    expect(saveKeysFor('p2')).toEqual({ save: 'solostudio:profile:p2:save', backup: 'solostudio:profile:p2:backup' })
  })

  it('adding a child makes a fresh save with their name, colour and routine, and leaves the first child’s alone', () => {
    const { storage, raw } = iPadOn15()
    const { index } = ensureProfiles(storage, NOW)
    const added = addProfile(storage, index, '  Second   child ', 'lime', 'dance', NOW)!
    expect(added.profile).toEqual({ id: 'p2', name: 'Second child', colour: 'lime', createdAt: NOW.toISOString() })
    expect(readIndex(storage)!.profiles.map((p) => p.id)).toEqual(['p1', 'p2'])
    expect(needsPicker(added.index)).toBe(true)
    const second = loadSave(storage, saveKeysFor('p2')).data
    expect(second.profile.name).toBe('Second child')
    expect(second.stage.stick).toBe('lime')
    expect(second.routine).toBe('dance')
    expect(second.sections).toEqual([])
    expect(second.refs).toEqual([])
    expect(second.track.mediaId).toBeNull()
    expect(storage.getItem(KEYS.save)).toBe(raw)
  })

  it('keeps every key under the solostudio: prefix', () => {
    const { storage } = iPadOn15()
    let { index } = ensureProfiles(storage, NOW)
    index = addProfile(storage, index, 'B', 'lime', 'rapDance', NOW)!.index
    index = addProfile(storage, index, 'C', 'gold', 'dance', NOW)!.index
    const store = new Store(storage, 0, saveKeysFor('p3'))
    store.update((d) => (d.profile.songName = 'x'))
    store.flush()
    expect(storage.keys().length).toBeGreaterThan(4)
    for (const k of storage.keys()) expect(k.startsWith(PREFIX), k).toBe(true)
  })

  it('two children’s stores never write into each other’s save', () => {
    const { storage, raw } = iPadOn15()
    const { index } = ensureProfiles(storage, NOW)
    addProfile(storage, index, 'B', 'lime', 'rapDance', NOW)
    const b = new Store(storage, 0, saveKeysFor('p2'))
    b.update((d) => (d.profile.songName = 'Their song'))
    b.flush()
    expect(storage.getItem(KEYS.save)).toBe(raw)
    expect(loadSave(storage, saveKeysFor('p2')).data.profile.songName).toBe('Their song')
    expect(loadSave(storage, saveKeysFor('p1')).data.profile.songName).toBe('Song A')
  })

  it('stops at the most tiles that still stay big', () => {
    const storage = new MemoryStorage()
    let { index } = ensureProfiles(storage, NOW)
    for (let i = 1; i < MAX_PROFILES; i++) index = addProfile(storage, index, `C${i}`, freeColour(index), 'rapDance', NOW)!.index
    expect(index.profiles).toHaveLength(MAX_PROFILES)
    expect(addProfile(storage, index, 'One more', 'pink', 'rapDance', NOW)).toBeNull()
  })

  it('a starter save is a version-1.6 save', () => {
    const d = starterSave('Name', 'gold', 'dance', NOW)
    expect(d.schemaVersion).toBe(CURRENT_SCHEMA_VERSION)
    expect(d.routine).toBe('dance')
  })
})

describe('changing and removing children', () => {
  it('renames and recolours a child', () => {
    const storage = new MemoryStorage()
    let { index } = ensureProfiles(storage, NOW)
    index = editProfile(storage, index, 'p1', { name: 'New name', colour: 'gold' })
    expect(readIndex(storage)!.profiles[0]).toMatchObject({ name: 'New name', colour: 'gold' })
  })

  it('never removes the first child or whoever is practising, and deletes no save', () => {
    const storage = new MemoryStorage()
    let { index } = ensureProfiles(storage, NOW)
    index = addProfile(storage, index, 'B', 'lime', 'rapDance', NOW)!.index
    index = addProfile(storage, index, 'C', 'gold', 'rapDance', NOW)!.index
    index = setCurrent(storage, index, 'p3')
    expect(removeProfile(storage, index, 'p1')).toBe(index)
    expect(removeProfile(storage, index, 'p3')).toBe(index)
    const saved = storage.getItem(saveKeysFor('p2').save)
    index = removeProfile(storage, index, 'p2')
    expect(index.profiles.map((p) => p.id)).toEqual(['p1', 'p3'])
    expect(storage.getItem(saveKeysFor('p2').save)).toBe(saved)
  })

  it('a child added later under a used id keeps the old save as their backup', () => {
    const storage = new MemoryStorage()
    let { index } = ensureProfiles(storage, NOW)
    index = addProfile(storage, index, 'B', 'lime', 'rapDance', NOW)!.index
    index = addProfile(storage, index, 'C', 'gold', 'rapDance', NOW)!.index
    const old = storage.getItem(saveKeysFor('p3').save)
    index = removeProfile(storage, index, 'p3')
    expect(nextProfileId(index)).toBe('p3')
    addProfile(storage, index, 'D', 'pink', 'rapDance', NOW)
    expect(storage.getItem(saveKeysFor('p3').backup)).toBe(old)
  })

  it('reads a damaged list safely', () => {
    expect(normalizeIndex(null)).toBeNull()
    expect(normalizeIndex({ profiles: [] })).toBeNull()
    expect(normalizeIndex({ profiles: [{ id: 'p1', name: 'A', colour: 'nope' }, { id: 'p1' }, { id: 'bad' }], current: 'p9' })).toEqual({
      version: 1,
      profiles: [{ id: 'p1', name: 'A', colour: 'pink', createdAt: new Date(0).toISOString() }],
      current: 'p1',
    })
  })
})

describe('clips belong to the child who filmed them', () => {
  it('older clips (no owner) are the first child’s', () => {
    const clips = [{ id: 'a' }, { id: 'b', owner: 'p2' }, { id: 'c', owner: 'p1' }]
    expect(clipOwner(undefined)).toBe('p1')
    expect(clipsOf(clips, 'p1').map((c) => c.id)).toEqual(['a', 'c'])
    expect(clipsOf(clips, 'p2').map((c) => c.id)).toEqual(['b'])
  })
})

describe('the save a new iPad starts with', () => {
  it('is rap and dance, on its first song', () => {
    const d = defaultSave(NOW)
    expect(d.routine).toBe('rapDance')
    expect(d.songId).toBe('song-1')
    expect(d.songs).toEqual([])
  })
})
