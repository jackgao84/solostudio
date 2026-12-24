/**
 * The picture of a tune (version 1.16): a box for each note, higher up for a higher note, longer for a longer
 * one. While the tones play, a line passes over the boxes. While she sings, the boxes stand still and a dot at
 * the side shows how high her voice is. Afterwards her voice is drawn on the boxes, and an arrow at one or two
 * of them says which way the tune goes. Its label comes from the screen; nothing here is copy.
 */
import { h } from './dom'
import type { TuneNote } from '../storage/schema'

export interface Mark {
  note: number
  way: 'higher' | 'lower' | null
}
export interface VoicePoint {
  /** In the tune's own seconds. */
  at: number
  semitone: number | null
}

const NS = 'http://www.w3.org/2000/svg'
function shape(tag: string, attrs: Record<string, string | number>): SVGElement {
  const el = document.createElementNS(NS, tag)
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v))
  return el
}

/** Room at the side for her dot, and at the other end (px). */
const SIDE = 64
const END = 16
/** At least this many semitones from top to bottom, so a small step never looks like a leap. */
const ROWS = 12
/** Room above and below the tune for an arrow, in semitones. */
const AROUND = 2.5
const DOT = 11

export class TuneView {
  readonly el: HTMLElement
  private readonly svg = shape('svg', { class: 'tune__svg', 'aria-hidden': 'true' }) as SVGSVGElement
  private notes: readonly TuneNote[] = []
  private voice: readonly VoicePoint[] = []
  private marks: readonly Mark[] = []
  private boxes: SVGElement[] = []
  private head: SVGElement | null = null
  private dotEl: SVGElement | null = null
  private level: SVGElement | null = null
  private wide = 0
  private high = 0
  private low = 0
  private top = 0
  private picked = -1
  private unsure: readonly number[] = []
  private readonly size: ResizeObserver

  /** With `onPick`, the boxes can be tapped (the grown-ups' page): the nearest note is the one that is meant. */
  constructor(label: string, private readonly onPick: ((note: number) => void) | null = null) {
    this.el = h('div', { class: 'tune', role: 'img', 'aria-label': label })
    this.el.append(this.svg)
    this.size = new ResizeObserver(() => this.draw())
    this.size.observe(this.el)
    if (onPick)
      this.svg.addEventListener('click', (e) => {
        const box = this.svg.getBoundingClientRect()
        const t = this.timeAt(e.clientX - box.left)
        let best = -1
        let near = Infinity
        this.notes.forEach(([start, long], i) => {
          const away = Math.max(start - t, t - start - long, 0)
          if (away < near) [best, near] = [i, away]
        })
        if (best >= 0) this.onPick?.(best)
      })
  }

  /** `unsure` are the notes the app may have heard wrong: a grown-up should listen to them. */
  show(notes: readonly TuneNote[], picked = -1, unsure: readonly number[] = []): void {
    this.notes = notes
    this.picked = picked
    this.unsure = unsure
    this.voice = []
    this.marks = []
    this.draw()
  }

  /** Where the tones are now, in the tune's seconds; null takes the line away. */
  playhead(t: number | null): void {
    if (!this.head) return
    const on = t != null && t >= 0
    this.head.toggleAttribute('hidden', !on)
    if (on) for (const [k, v] of [['x1', this.x(t)], ['x2', this.x(t)]] as const) this.head.setAttribute(k, String(v))
    this.boxes.forEach((b, i) => b.classList.toggle('is-on', on && t >= this.notes[i][0] && t < this.notes[i][0] + this.notes[i][1]))
  }

  /** How high her voice is now; null when it can't be told. */
  dot(semitone: number | null): void {
    if (!this.dotEl || !this.level) return
    this.dotEl.toggleAttribute('hidden', semitone == null)
    this.level.toggleAttribute('hidden', semitone == null)
    if (semitone == null) return
    const y = Math.min(this.high - DOT, Math.max(DOT, this.y(semitone)))
    this.dotEl.setAttribute('cy', String(y))
    this.level.setAttribute('y1', String(y))
    this.level.setAttribute('y2', String(y))
  }

  /** Her voice laid on the boxes, and the boxes to try again. */
  sung(voice: readonly VoicePoint[], marks: readonly Mark[]): void {
    this.voice = voice
    this.marks = marks
    this.draw()
  }

  destroy(): void {
    this.size.disconnect()
  }

  private length(): number {
    return Math.max(1, ...this.notes.map(([start, long]) => start + long))
  }
  private x(t: number): number {
    return SIDE + (t / this.length()) * (this.wide - SIDE - END)
  }
  private timeAt(x: number): number {
    return ((x - SIDE) / (this.wide - SIDE - END)) * this.length()
  }
  private y(semitone: number): number {
    return ((this.top - semitone) / (this.top - this.low)) * this.high
  }

  private draw(): void {
    const { clientWidth, clientHeight } = this.el
    if (!clientWidth || !clientHeight) return
    this.wide = clientWidth
    this.high = clientHeight
    const all = this.notes.map((n) => n[2])
    const middle = all.length ? (Math.min(...all) + Math.max(...all)) / 2 : 60
    const half = Math.max(ROWS / 2, all.length ? (Math.max(...all) - Math.min(...all)) / 2 + AROUND : 0)
    this.top = middle + half
    this.low = middle - half
    // Real pixels, never a scaled picture: what is drawn is the size it says it is.
    this.svg.setAttribute('width', String(this.wide))
    this.svg.setAttribute('height', String(this.high))
    const row = this.high / (this.top - this.low)
    const tall = Math.min(30, Math.max(14, row * 1.1))
    this.boxes = this.notes.map(([start, long, semitone], i) => {
      const box = shape('rect', { class: 'tune__box', x: this.x(start) + 1, y: this.y(semitone) - tall / 2, width: Math.max(6, this.x(start + long) - this.x(start) - 3), height: tall, rx: Math.min(8, tall / 2) })
      if (this.marks.some((m) => m.note === i)) box.classList.add('is-marked')
      if (i === this.picked) box.classList.add('is-picked')
      if (this.unsure.includes(i)) box.classList.add('is-unsure')
      return box
    })
    this.head = shape('line', { class: 'tune__head', x1: 0, x2: 0, y1: 0, y2: this.high, hidden: '' })
    this.level = shape('line', { class: 'tune__level', x1: SIDE / 2, x2: this.wide - END, y1: 0, y2: 0, hidden: '' })
    this.dotEl = shape('circle', { class: 'tune__dot', cx: SIDE / 2, cy: 0, r: DOT, hidden: '' })
    this.svg.replaceChildren(...this.boxes, ...this.voiceLines(), ...this.marks.flatMap((m) => this.arrow(m, tall)), this.head, this.level, this.dotEl)
  }

  private voiceLines(): SVGElement[] {
    const runs: string[] = []
    let run = ''
    for (const p of this.voice) {
      if (p.semitone == null) {
        if (run) runs.push(run)
        run = ''
        continue
      }
      const y = Math.min(this.high - 3, Math.max(3, this.y(p.semitone)))
      run += `${run ? 'L' : 'M'}${this.x(p.at).toFixed(1)} ${y.toFixed(1)}`
    }
    if (run) runs.push(run)
    return runs.map((d) => shape('path', { class: 'tune__voice', d }))
  }

  /** From where her voice was towards the box: up into it when the tune goes higher, down into it when lower. */
  private arrow(m: Mark, tall: number): SVGElement[] {
    const n = this.notes[m.note]
    if (!n || !m.way) return []
    const up = m.way === 'higher'
    const x = Math.min(this.wide - END, Math.max(SIDE, this.x(n[0] + n[1] / 2)))
    const k = up ? 1 : -1
    const tip = this.y(n[2]) + k * (tall / 2 + 7)
    return [shape('path', { class: 'tune__arrow', 'data-way': m.way, d: `M${x} ${tip + k * 30}V${tip}m-12 ${k * 12}l12 ${-k * 12}l12 ${k * 12}` })]
  }
}
