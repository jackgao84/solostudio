/**
 * Big video (version 1.19): the video as wide as the iPad, with the words she is on, the count-in and her main
 * buttons under it. YouTube's own full screen would hide all of those. Only the page's layout changes: the
 * player stays where it is in the page, because moving it would load the video again. The button is only there
 * while there is a video (see the styles).
 */
import { KID_COPY } from '../content/kid'
import { button } from './components'
import { icon } from './icons'

const V = KID_COPY.video

export interface BigVideo {
  /** Big video, for the bar at the top. */
  readonly el: HTMLElement
  /** The part of the page with the video, the words and her buttons. */
  of(stage: HTMLElement): void
  destroy(): void
}

export function bigVideo(): BigVideo {
  let stage: HTMLElement | null = null
  /** The rest of the page, out of reach while the video is big. */
  let behind: HTMLElement[] = []
  const el = button([icon('big'), V.big], () => set(true), { variant: 'quiet', class: 'big-open' })
  const small = button(V.small, () => set(false), { variant: 'quiet', class: 'big-close' })
  small.hidden = true

  function set(on: boolean): void {
    if (!stage) return
    stage.classList.toggle('is-big', on)
    document.documentElement.classList.toggle('has-big', on)
    el.hidden = on
    small.hidden = !on
    for (const x of behind) x.inert = false
    behind = []
    if (on)
      for (let at: HTMLElement = stage; at.parentElement && at !== document.body; at = at.parentElement)
        for (const x of Array.from(at.parentElement.children)) if (x !== at && x instanceof HTMLElement && !x.inert) behind.push(x)
    for (const x of behind) x.inert = true
    // The words have another shape now: the line she is on stays in sight.
    const line = stage.querySelector<HTMLElement>('.lyric-line.is-active')
    if (line) line.parentElement!.scrollTop = line.offsetTop
  }

  return {
    el,
    of: (x) => {
      stage = x
      x.append(small)
    },
    destroy: () => set(false),
  }
}
