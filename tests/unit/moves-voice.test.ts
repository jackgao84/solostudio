/**
 * The coach reads the moves aloud (version 1.10), as she does the lessons:
 *  - a move's script is exactly the words on its page, in order: title, what it is, the steps, one
 *    thing to try, her own teachers first;
 *  - every line has a clip recorded from exactly those words, so nothing falls back to the iPad's voice;
 *  - a title is recorded on its own, as the lessons' titles are; each line after it with the lines
 *    around it, so it sounds like one person talking;
 *  - a move takes under a minute and a quarter to hear;
 *  - adding them left every clip recorded before them as it was.
 */
import { describe, expect, it } from 'vitest'
import { speechPlan } from '../../src/audio/speech-plan'
import { LESSONS } from '../../src/content/lessons'
import { MOVES } from '../../src/content/moves'
import { clipKey, lessonScript, moveScript, narrationLines } from '../../src/content/narration'
import manifest from '../../src/content/voice-manifest.json'

const byText = new Map(manifest.clips.map((c) => [c.text, c]))

describe('the moves, read aloud', () => {
  it('word for word as they are on screen, in order', () => {
    for (const m of MOVES) expect(moveScript(m), m.id).toEqual([m.title, m.what, ...m.steps, m.tryIt, m.teachersFirst])
  })

  it('all in the coach’s voice, each line one clip of exactly its words', () => {
    const missing: string[] = []
    for (const m of MOVES)
      for (const t of moveScript(m)) {
        const plan = speechPlan(t)
        if (plan.length !== 1 || plan[0].kind !== 'clip' || plan[0].clip.text !== t) missing.push(`${m.id}: ${t}`)
      }
    expect(missing).toEqual([])
  })

  it('are recorded with the lines around them, and the titles on their own', () => {
    const lines = new Map(narrationLines().map((l) => [l.text, l]))
    for (const m of MOVES) {
      expect(lines.get(m.title), m.id).toEqual({ text: m.title })
      expect(lines.get(m.steps[0]), m.id).toEqual({ text: m.steps[0], prev: m.what, next: m.steps[1] })
    }
  })

  it('take between 15 and 75 seconds each', () => {
    for (const m of MOVES) {
      const ms = moveScript(m).reduce((a, t) => a + (byText.get(t)?.ms ?? 0), 0)
      expect(ms, m.id).toBeGreaterThanOrEqual(15_000)
      expect(ms, m.id).toBeLessThanOrEqual(75_000)
    }
  })

  it('no clip is far too long or far too short for its words', () => {
    // A recording that repeats itself, trails off or is cut short stands out by its pace. Beats she moves
    // to ("pop, relax, pop, relax") are said slowly, so each comma allows half a second more.
    const odd = MOVES.flatMap(moveScript)
      .map((t) => ({ t, ms: byText.get(t)?.ms ?? 0 }))
      .filter(({ t, ms }) => ms < 250 + t.length * 30 || ms > 1500 + t.length * 110 + (t.split(',').length - 1) * 500)
      .map(({ t, ms }) => `${ms} ms: ${t}`)
    expect(odd).toEqual([])
  })

  it('no title is cut short: even one word lasts six tenths of a second or more', () => {
    // Recorded with the next line as context, "Head" came out at 0.3 s and "Ticking" at 0.5 s, cut off.
    expect(MOVES.filter((m) => (byText.get(m.title)?.ms ?? 0) < 600).map((m) => m.title)).toEqual([])
  })

  it('never answer for a different line: no two lines the coach says are looked up as the same words', () => {
    const lines = narrationLines()
    expect(new Set(lines.map((l) => clipKey(l.text))).size).toBe(lines.length)
    // The lessons still have their own lines, recorded as before, with no words around them.
    const byLine = new Map(lines.map((l) => [l.text, l]))
    for (const l of LESSONS) for (const t of lessonScript(l)) expect(byLine.get(t), t).toEqual({ text: t })
  })
})
