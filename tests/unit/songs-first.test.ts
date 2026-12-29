/**
 * Songs first (version 1.17):
 *  - practice doesn't wait for a show: home looks back for three days after one, then today is the
 *    next lessons on her path until a grown-up sets another;
 *  - each song keeps its own day, so what is done on one is never done on another;
 *  - the count-in's "8" says eight. It was recorded on its own as "nine"; it is now the "8" of the
 *    whole "5, 6, 7, 8", frame for frame.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import manifest from '../../src/content/voice-manifest.json'
import { KID_COPY } from '../../src/content/kid'
import { addDays } from '../../src/model/dates'
import { planDay, planInputFrom } from '../../src/model/plan'
import { sessionItems } from '../../src/model/session'
import { LOOK_BACK_DAYS, lookingBack } from '../../src/model/showday'
import { addSong, pickSong } from '../../src/model/songs'
import { freeDay, todayPlan } from '../../src/model/today'
import { SKILL_LESSON_IDS, defaultSave, type SaveData, type Section } from '../../src/storage/schema'

const SHOW = '2031-03-20'
const section = (id: string, name: string): Section => ({ id, name, order: 0, lines: [], track: { start: null, end: null }, refs: {} }) as unknown as Section

function base(): SaveData {
  const d = defaultSave()
  d.show = { name: 'Showcase', date: SHOW }
  d.plan = { startDate: '2031-03-01', holidayStart: null, holidayEnd: null, schoolMinutes: 45, holidayMinutes: 120, lightWeekday: 6 }
  d.sections = [section('v1', 'Verse 1'), section('ch', 'Chorus')]
  d.lessons.done = [...SKILL_LESSON_IDS]
  return d
}

describe('practice doesn’t wait for a show', () => {
  it('looks back for three days, and only after a show', () => {
    expect(LOOK_BACK_DAYS).toBe(3)
    const d = base()
    const on = [-1, 0, 1, 3, 4, 40].filter((n) => lookingBack(d, addDays(SHOW, n)))
    expect(on).toEqual([1, 3])
    expect(lookingBack({ show: null }, SHOW)).toBe(false)
  })

  it('then today is the next lessons on her path, with a warm-up and a cool-down', () => {
    const d = base()
    expect(todayPlan(d, addDays(SHOW, 1))).toBeNull()
    for (const n of [4, 40]) {
      const date = addDays(SHOW, n)
      const day = todayPlan(d, date)!
      expect(day).toEqual(freeDay(d, date))
      expect(day.blocks[0].type).toBe('warmup')
      expect(day.blocks.at(-1)!.type).toBe('cooldown')
      expect(day.blocks.some((b) => b.sectionIds.includes('v1'))).toBe(true)
    }
  })

  it('leaves the days before a show as the plan has them', () => {
    const d = base()
    for (const n of [-15, -3, 0]) expect(todayPlan(d, addDays(SHOW, n))).toEqual(planDay(planInputFrom(d)!, addDays(SHOW, n)))
  })
})

describe('each song keeps its own day', () => {
  for (const [name, date] of [['with a show coming', addDays(SHOW, -10)], ['with none', addDays(SHOW, 10)]] as const)
    it(`what is done on one song is still to do on the other, ${name}`, () => {
      const d = base()
      addSong(d, 'Second song').sections = [section('two', 'Intro'), section('three', 'Bridge')]
      const first = todayPlan(d, date)!
      d.days[date] = { order: [], done: first.blocks.map((b) => b.id) }
      expect(sessionItems(d, first, date)).toEqual([])

      pickSong(d, 'song-2')
      const second = todayPlan(d, date)!
      expect(second.blocks.filter((b) => first.blocks.some((x) => x.id === b.id))).toEqual([])
      expect(new Set(second.blocks.map((b) => b.id)).size).toBe(second.blocks.length)
      expect(sessionItems(d, second, date).length).toBeGreaterThan(0)

      pickSong(d, 'song-1')
      expect(todayPlan(d, date)).toEqual(first)
      expect(sessionItems(d, todayPlan(d, date)!, date)).toEqual([])
    })
})

describe('the count-in says 5, 6, 7, 8', () => {
  /** An MPEG-2 layer III file's frames (32 kbps, 22.05 kHz, mono). */
  function frames(file: string): Buffer[] {
    const buf = readFileSync(join(process.cwd(), 'public', 'voice', file))
    const out: Buffer[] = []
    let i = buf.subarray(0, 3).toString('latin1') === 'ID3' ? 10 + ((buf[6] << 21) | (buf[7] << 14) | (buf[8] << 7) | buf[9]) : 0
    while (i < buf.length - 4) {
      if (buf[i] !== 0xff || (buf[i + 1] & 0xe0) !== 0xe0) {
        i++
        continue
      }
      const kbps = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160][buf[i + 2] >> 4]
      const len = Math.floor((72 * kbps * 1000) / 22050) + ((buf[i + 2] >> 1) & 1)
      out.push(buf.subarray(i, i + len))
      i += len
    }
    return out
  }
  const fileOf = (text: string) => manifest.clips.find((c) => c.text === text)!.file

  it('its “8” is the 8 of the whole count, not one recorded on its own', () => {
    const whole = frames(fileOf(KID_COPY.cues.countIn)).map((f) => f.toString('hex'))
    // The first frame only carries what the next one needs; all the sound is in the rest.
    const eight = frames(fileOf('8')).slice(1).map((f) => f.toString('hex'))
    expect(eight.length).toBeGreaterThan(10)
    const at = whole.indexOf(eight[0])
    expect(at, 'from after “7” on').toBeGreaterThanOrEqual(whole.length / 2)
    expect(whole.slice(at, at + eight.length)).toEqual(eight)
  })

  it('no count word runs on into the next: each is said within half a second', () => {
    for (const w of ['5', '6', '7', '8']) expect(manifest.clips.find((c) => c.text === w)!.ms, w).toBeLessThanOrEqual(500)
  })
})
