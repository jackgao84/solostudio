/**
 * For grown-ups, on Videos (version 1.15): what the app does with her video and the dance, and what came
 * of it the last time. She is never told that it looked and found nothing; this is where to find out why.
 */
import { save } from '../../app/ctx'
import { me } from '../../app/profiles'
import { onIpad } from '../../media/body-files'
import { canTrack } from '../../media/body-tracker'
import { guard } from '../../media/watch-guard'
import { clipsOf } from '../../model/clips'
import { MINE } from '../../model/in-time'
import type { KeptMoments } from '../../model/moments'
import { media } from '../../storage/media'

export const MOMENTS =
  'With a dance video on the iPad, the app can also pick out moments for her to watch again: it looks at both videos while she plays them side by side in Watch in time. It can’t see YouTube’s picture, so there it compares two videos of her own. It works best with one dancer in each video, the dance video too: head to feet, no mirror behind them, and the camera standing still. No picture leaves the iPad.'

const WHY: Record<Exclude<KeptMoments['why'], 'found'>, string> = {
  nothing: 'it followed both dancers, and nothing stood out.',
  dance: 'it couldn’t follow the dancer in the dance video well enough.',
  hers: 'it couldn’t follow her in her own video well enough.',
  unlike: 'the two weren’t alike enough to compare: another angle, another part, or not in time.',
  busy: 'this iPad couldn’t keep up while the videos played.',
  failed: 'what follows the dancers wouldn’t run on this iPad. If it says so again, restart the iPad.',
  short: 'too little was played to tell. It needs 6 seconds in one go.',
}

export async function lastLook(): Promise<string> {
  if (!canTrack()) return 'This iPad can’t do this. It needs iPadOS 17 or later.'
  if (guard.gaveUp()) return 'The app closed twice in a row while it was following the dancers, so this version no longer does it on this iPad. Everything else in Watch in time works as before.'
  const parts = new Set(['run', ...save().sections.map((s) => `section:${s.id}`)])
  const all = clipsOf(await (await media()).list('clip'), me().id)
    .filter((c) => parts.has(c.group) && (!c.song || c.song === save().songId))
    .flatMap((c) => Object.entries(c.moments ?? {}))
  const newest = all.sort(([, a], [, b]) => b.when - a.when)[0]
  if (newest) {
    const [beside, last] = newest
    const when = new Date(last.when).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
    const n = last.list.filter((m) => !m.known).length
    const found = n ? `it picked out ${n} ${n === 1 ? 'moment' : 'moments'}.` : 'what stood out is how she dances it in her other videos too, so it said nothing.'
    return `Last look, ${when}: ${last.why === 'found' ? found : last.why === 'dance' && beside.startsWith(`${MINE}:`) ? 'it couldn’t follow her in her other video well enough.' : WHY[last.why]}`
  }
  if (!(await onIpad().catch(() => false))) return 'What the app needs for this isn’t on the iPad yet (20 MB, once). It is fetched by itself from My clips, when there is something to compare and the iPad is online.'
  return 'It hasn’t looked at any of her videos yet.'
}
