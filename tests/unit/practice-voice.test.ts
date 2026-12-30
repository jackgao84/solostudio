/**
 * Her voice, recorded by itself while she practises (version 1.20): on which steps, which go she is offered when she
 * pauses, and the grown-ups' switch.
 */
import { describe, expect, it } from 'vitest'
import { LADDERS } from '../../src/model/ladders'
import { recordsVoice, toOffer } from '../../src/model/practice-voice'
import { normalize } from '../../src/storage/normalize'
import { defaultSave } from '../../src/storage/schema'

describe('the steps', () => {
  const all = Object.values(LADDERS).flat().map((s) => s.id)

  it('are the four where the voice is hers', () => {
    expect(all.filter((id) => recordsVoice(defaultSave(), id))).toEqual(['rap-say', 'rap-fade', 'rap-memory-75', 'rap-memory-100'])
  })

  it('are none when a grown-up has turned it off, or for a dance', () => {
    const off = defaultSave()
    off.settings.practiceVoice = false
    expect(all.filter((id) => recordsVoice(off, id))).toEqual([])
    expect(all.filter((id) => recordsVoice({ ...defaultSave(), routine: 'dance' }, id))).toEqual([])
  })
})

describe('the grown-ups’ switch', () => {
  it('is on in every save until it is turned off, and stays off', () => {
    expect(normalize(defaultSave()).settings.practiceVoice).not.toBe(false)
    const off = defaultSave()
    off.settings.practiceVoice = false
    expect(normalize(JSON.parse(JSON.stringify(off))).settings.practiceVoice).toBe(false)
    expect(normalize({ ...defaultSave(), settings: { ...defaultSave().settings, practiceVoice: 'no' } }).settings.practiceVoice).not.toBe(false)
  })
})

describe('the go she is offered', () => {
  const [before, now] = ['before', 'now']

  it('is the one she was on', () => {
    expect(toOffer({ go: now, seconds: 9 }, before, 12)).toBe(now)
    expect(toOffer({ go: now, seconds: 3 }, null, 12)).toBe(now)
  })

  it('is the one before when the next had only just begun', () => {
    expect(toOffer({ go: now, seconds: 2 }, before, 12)).toBe(before)
    expect(toOffer(null, before, 12)).toBe(before)
    // Half of a short one is enough.
    expect(toOffer({ go: now, seconds: 2 }, before, 3.5)).toBe(now)
    // And five seconds of a long one, or of one with no end.
    expect(toOffer({ go: now, seconds: 5 }, before, 60)).toBe(now)
    expect(toOffer({ go: now, seconds: 5 }, before, Infinity)).toBe(now)
  })

  it('is nothing when there was no music yet', () => {
    expect(toOffer(null, null, 12)).toBeNull()
    expect(toOffer({ go: now, seconds: 0.6 }, null, 12)).toBeNull()
  })
})
