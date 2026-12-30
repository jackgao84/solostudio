/**
 * Test the microphone (version 1.16), beside Test YouTube: listens for a few seconds and says in plain words
 * whether the iPad hears her well. The numbers under Details are for whoever looks after the app.
 */
import { audioContext } from '../../audio/sfx'
import { openEars, type Ears } from '../../media/ears'
import { quantile } from '../../model/dsp'
import { micKind } from '../../model/mic-kind'
import { pitchTracker, type Heard } from '../../model/pitch'
import { LOW_VOICE } from '../../model/tune'
import { readSingLate } from '../../storage/sing-late'
import { button } from '../../ui/components'
import { h } from '../../ui/dom'

const LISTEN_MS = 4000
/** A voice this far over the room is easy to follow; much less, and the app will often say it isn't sure (dB). */
const WELL = 20
/** This many notes heard (at a hundred a second) is singing, not a click or a cough. */
const SOME = 40

export type MicTest = 'well' | 'faint' | 'nothing' | 'refused'
const WORDS: Record<MicTest, string> = {
  well: 'The iPad hears you well.',
  faint: 'The iPad hears you, but only faintly. Come closer, or take the case off the microphone.',
  nothing: 'The iPad didn’t hear any singing. Try again, a little closer.',
  refused: 'The microphone didn’t start. Check that this app may use it in the iPad’s Settings.',
}

/** Which microphone it was (version 1.20). A Bluetooth one is worth a word: it is chosen by itself when headphones connect. */
function whichMic(name: string): string {
  const kind = micKind(name)
  if (kind === 'own') return 'It used the iPad’s own microphone.'
  if (kind === 'bluetooth') return `It used ${name}. A Bluetooth microphone usually sounds like a phone call. For singing, the iPad’s own is better: choose it in Control Center while the app is listening, or use headphones with a cable.`
  return name.trim() ? `It used ${name}.` : ''
}

/** What a few seconds of listening come to. */
export function micResult(heard: readonly Heard[]): Exclude<MicTest, 'refused'> {
  const sung = heard.filter((x) => x.hz > 0).map((x) => x.level)
  if (sung.length < SOME) return 'nothing'
  const room = quantile(heard.map((x) => x.level), 0.1)
  return quantile(sung, 0.5) - room >= WELL ? 'well' : 'faint'
}

export function micTest(): { el: HTMLElement; stop: () => void } {
  const left = new AbortController()
  let ears: Ears | null = null
  /** Raised by each test, so one tapped twice listens once. */
  let goes = 0
  const result = h('p', { class: 'mic-test-result', role: 'status', hidden: true })
  const more = h('div')
  const say = (text: string, r?: MicTest) => {
    result.hidden = false
    result.textContent = text
    if (r) result.setAttribute('data-result', r)
    else result.removeAttribute('data-result')
  }
  const run = async () => {
    ears?.close()
    ears = null
    const go = ++goes
    more.replaceChildren()
    say('The iPad will ask to use the microphone.')
    try {
      const mine = await openEars(left.signal, () => {
        // What was heard until then says nothing.
        ears = null
        say(WORDS.refused, 'refused')
      })
      if (go !== goes) return mine.close()
      ears = mine
      const heard: Heard[] = []
      // A grown-up may be the one who tries it.
      const tracker = pitchTracker(mine.rate, LOW_VOICE)
      mine.to((samples) => heard.push(...tracker.push(samples)))
      say('Sing any note, or say “la”, for a few seconds…')
      await new Promise((r) => window.setTimeout(r, LISTEN_MS))
      if (left.signal.aborted || ears !== mine) return
      mine.close()
      ears = null
      const r = micResult(heard)
      say(WORDS[r], r)
      const c = audioContext() as (AudioContext & { outputLatency?: number }) | null
      const db = (q: number, of: Heard[]) => (of.length ? `${Math.round(quantile(of.map((x) => x.level), q))} dB` : 'none')
      const late = readSingLate()
      const which = whichMic(mine.name)
      more.replaceChildren(
        ...(which ? [h('p', { class: 'mic-test-which' }, which)] : []),
        h(
          'details',
          null,
          h('summary', null, 'Details'),
          h('p', { class: 'note' }, `Room ${db(0.1, heard)}, voice ${db(0.5, heard.filter((x) => x.hz > 0))}, ${heard.filter((x) => x.hz > 0).length} of ${heard.length} readings sung.`),
          h('p', { class: 'note' }, `${mine.rate} samples a second, voice processing ${mine.processed ? 'on' : 'off'}, sound out ${Math.round(((c?.baseLatency ?? 0) + (c?.outputLatency ?? 0)) * 1000)} ms, singing late by ${late == null ? 'not measured yet' : `${Math.round(late * 1000)} ms`}.`),
        ),
      )
    } catch (err) {
      if (left.signal.aborted || go !== goes) return
      console.warn('[solostudio] microphone test failed', err)
      say(WORDS.refused, 'refused')
    }
  }
  return {
    el: h('section', { class: 'card mic-test' }, h('div', { class: 'yt-test__head' }, h('p', null, 'Can the iPad hear her sing?'), button('Test the microphone', () => void run())), result, more),
    stop: () => {
      left.abort()
      ears?.close()
    },
  }
}
