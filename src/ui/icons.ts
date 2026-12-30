/**
 * The small line pictures on her home page's buttons (version 1.9). Drawn here, so nothing is loaded;
 * always beside a word, and hidden from screen readers. No stars: nothing here grades her.
 */
const PATHS = {
  mic: ['M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z', 'M6 11a6 6 0 0 0 12 0', 'M12 17v4'],
  list: ['M9 6h11', 'M9 12h11', 'M9 18h11', 'M4.5 6h.01', 'M4.5 12h.01', 'M4.5 18h.01'],
  book: ['M12 6c-2-1.4-5-1.6-8-1v13c3-.6 6-.4 8 1 2-1.4 5-1.6 8-1V5c-3-.6-6-.4-8 1z', 'M12 6v13'],
  film: ['M4 6h11v12H4z', 'M15 10.5l5-3v9l-5-3'],
  notes: ['M9 18V6l10-2v12', 'M6.5 20.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z', 'M16.5 18.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z'],
  // Someone singing: a face in profile is hard to read this small, so an open mouth with sound coming out.
  sing: ['M10 20a8 8 0 1 1 5.6-13.7', 'M7 9.5h.01', 'M11.5 9.5h.01', 'M7 13.5a3 3 0 0 0 5.5 0z', 'M17 9.5a4 4 0 0 1 0 6', 'M20 7a8 8 0 0 1 0 11'],
  sound: ['M4 10v4h3l5 4V6L7 10z', 'M16 9a4 4 0 0 1 0 6', 'M18.5 6.5a8 8 0 0 1 0 11'],
  big: ['M4 9.5V5h5.5', 'M20 14.5V19h-5.5', 'M4 5l6 5.5', 'M20 19l-6-5.5'],
  dancer: ['M12 5.5a1.75 1.75 0 1 0 0-3.5 1.75 1.75 0 0 0 0 3.5z', 'M5 7l7 2 7-3', 'M12 9v5', 'M12 14l-4 7', 'M12 14l5 3-1 4'],
} as const
export type IconName = keyof typeof PATHS

const NS = 'http://www.w3.org/2000/svg'

export function icon(name: IconName): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg')
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', class: 'icon', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v)
  for (const d of PATHS[name]) {
    const p = document.createElementNS(NS, 'path')
    p.setAttribute('d', d)
    svg.append(p)
  }
  return svg
}
