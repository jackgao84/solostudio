/**
 * Version 1.5 adds to the save: `practisedDays`, the days she practised that have dropped out of the
 * practice log (it keeps about four months), so the celebration after the show can still count every
 * day of a long run-up; and her thoughts after a show, saved as a note of the kind 'show'.
 * A version-5 (1.4) save must carry over:
 *  - everything already in it comes through unchanged (her parts, her guide, her videos);
 *  - no archived days yet;
 *  - the version-5 document is kept as the backup copy before the new one is written, once;
 *  - a version-5 backup file still imports, and older saves still come all the way up.
 */
import { describe, expect, it } from 'vitest'
import { ACTIVITY_KEEP_DAYS, logSeconds, logTick } from '../../src/model/activity'
import { addDays } from '../../src/model/dates'
import { weekSummary } from '../../src/model/week'
import { EXPORT_APP, parseImport } from '../../src/storage/backup'
import { KEYS } from '../../src/storage/keys'
import { migrate } from '../../src/storage/migrate'
import { CURRENT_SCHEMA_VERSION, defaultSave, emptyActivity } from '../../src/storage/schema'
import { MemoryStorage, Store, loadSave } from '../../src/storage/store'
import { v1Save } from '../fixtures/v1-save'
import { v2Save } from '../fixtures/v2-save'
import { v3Save } from '../fixtures/v3-save'
import { v4Save } from '../fixtures/v4-save'
import { v5Save } from '../fixtures/v5-save'

const V5_KEYS = Object.keys(v5Save()).filter((k) => k !== 'schemaVersion')

function storageWith(doc: unknown): MemoryStorage {
  const s = new MemoryStorage()
  s.setItem(KEYS.save, JSON.stringify(doc))
  return s
}

describe('version 6 of the save', () => {
  it('is the current one; a fresh save has no archived days yet', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(7)
    expect(defaultSave().practisedDays).toEqual([])
  })

  it('has nothing that scores or grades her', () => {
    const grading = /^(scores?|points?|streaks?|stars?|percent(age)?s?|grades?|accuracy|ranks?|levels?|leaderboards?|best|results?|mistakes?|errors?|wrong|correct|ratings?)$/i
    const keys = Object.keys(defaultSave())
    expect(keys.filter((k) => grading.test(k))).toEqual([])
  })
})

describe('a version-5 (1.4) save carries over', () => {
  it('keeps everything the grown-up set up and everything she did, her parts and her guide included', () => {
    const v5 = v5Save()
    const { data, info } = loadSave(storageWith(v5))
    expect(info).toEqual({ kind: 'migrated', from: 5 })
    expect(data.schemaVersion).toBe(7)
    const got = data as unknown as Record<string, unknown>
    for (const k of V5_KEYS) expect(got[k], k).toEqual(v5[k])
    expect(data.parts.map((p) => p.name)).toEqual(['Spin', 'The hook'])
    expect(data.guide.mixId).toBe('media-mix-0001')
  })

  it('starts with no archived days, and nothing else is added', () => {
    const v5 = v5Save()
    const { data } = loadSave(storageWith(v5))
    expect(data.practisedDays).toEqual([])
    expect(Object.keys(data).filter((k) => !(k in v5))).toEqual(['practisedDays', 'routine', 'songId', 'songs'])
  })

  it('keeps the version-5 document as the backup copy, then writes the new one, once', () => {
    const storage = storageWith(v5Save())
    const before = storage.getItem(KEYS.save)
    const store = new Store(storage, 0)
    expect(store.loadInfo.kind).toBe('migrated')
    expect(storage.getItem(KEYS.backup)).toBe(before)
    expect(JSON.parse(storage.getItem(KEYS.save)!).schemaVersion).toBe(7)
    const saved = storage.getItem(KEYS.save)
    const again = new Store(storage, 0)
    expect(again.loadInfo.kind).toBe('loaded')
    expect(storage.getItem(KEYS.save)).toBe(saved)
    expect(storage.getItem(KEYS.backup)).toBe(before)
  })

  it('is the same through migrate() on its own or the store', () => {
    const viaMigrate = migrate(v5Save()) as Record<string, unknown>
    expect(viaMigrate.schemaVersion).toBe(7)
    expect(viaMigrate.practisedDays).toEqual([])
    expect(loadSave(storageWith(v5Save())).data).toEqual(loadSave(storageWith(viaMigrate)).data)
  })

  it('imports a version-5 backup file with the same result as loading it', () => {
    const v5 = v5Save()
    const r = parseImport(JSON.stringify({ app: EXPORT_APP, exportedAt: '2031-03-07T10:00:00.000Z', schemaVersion: 5, data: v5 }))
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.data).toEqual(loadSave(storageWith(v5)).data)
  })

  it('brings 1.0 to 1.3 saves all the way up, with no archived days', () => {
    for (const old of [v1Save(), v2Save(), v3Save(), v4Save()]) {
      const { data } = loadSave(storageWith(old))
      expect(data.schemaVersion).toBe(7)
      expect(data.practisedDays).toEqual([])
    }
  })
})

describe('archived practice days', () => {
  it('are made safe: real dates only, each once, in order', () => {
    const { data } = loadSave(storageWith({ ...v5Save(), schemaVersion: 6, practisedDays: ['2031-03-05', 'soon', 7, '2031-03-04', '2031-03-05', null, '2031-02-30x'] }))
    expect(data.practisedDays).toEqual(['2031-03-04', '2031-03-05'])
    expect(loadSave(storageWith({ ...v5Save(), schemaVersion: 6, practisedDays: 'lots' })).data.practisedDays).toEqual([])
  })

  it('keep a practised day when the practice log lets it go: a minute or more, or a ticked step', () => {
    const d = defaultSave()
    d.activity['2031-01-01'] = { ...emptyActivity(), seconds: 600 }
    d.activity['2031-01-02'] = { ...emptyActivity(), ticks: [{ section: 'v1', step: 'rap-say' }] }
    d.activity['2031-01-03'] = { ...emptyActivity(), seconds: 20 }
    d.activity['2031-01-04'] = { ...emptyActivity(), shaky: ['v1'] }
    const later = addDays('2031-01-04', ACTIVITY_KEEP_DAYS + 1)
    logSeconds(d, later, 90)
    expect(Object.keys(d.activity)).toEqual([later])
    expect(d.practisedDays).toEqual(['2031-01-01', '2031-01-02'])
    // Again, after another long gap: each day once, in order.
    d.practisedDays = ['2031-01-02', '2031-01-01']
    logTick(d, addDays(later, ACTIVITY_KEEP_DAYS + 1), 'v1', 'rap-say')
    expect(d.practisedDays).toEqual(['2031-01-01', '2031-01-02', later])
  })

  it('leave the grown-ups’ week as it was', () => {
    const d = defaultSave()
    d.practisedDays = ['2031-03-01']
    d.activity['2031-03-07'] = { ...emptyActivity(), seconds: 600 }
    const w = weekSummary(d, '2031-03-07')
    expect(w.daysPractised).toBe(1)
    expect(w.days.filter((x) => x.practised).map((x) => x.date)).toEqual(['2031-03-07'])
  })
})

describe('her thoughts after a show', () => {
  it('are kept as a note of their own kind, with the show’s date', () => {
    const doc = {
      ...v5Save(),
      schemaVersion: 6,
      reflections: [
        { id: 'refl-show', at: '2031-04-13T09:00:00.000Z', kind: 'show', target: '2031-04-12', wentWell: 'I smiled', workOn: 'Breathing' },
        { id: 'refl-odd', at: '2031-04-13T09:00:00.000Z', kind: 'trophy', target: 'run', wentWell: 'a', workOn: 'b' },
      ],
    }
    const { data } = loadSave(storageWith(doc))
    expect(data.reflections[0]).toEqual(doc.reflections[0])
    // An unknown kind still comes back as a Showtime note, as before.
    expect(data.reflections[1].kind).toBe('showtime')
  })
})
