/**
 * The guided session in progress (in memory: a reload ends it, and every screen then works as usual).
 * Each item opens its own screen with ?session=1; that screen says the item's cue between reps, and
 * calls sessionNext() when she taps I did it or Next. A block is marked done as she leaves its last
 * item. At the end: a spoken "that's today's practice done", and back to Today.
 *
 * Version 1.13: leaving part way keeps her place, so the big button carries on at the section she left.
 * Version 1.17: a session belongs to the song it was started on.
 */
import { say } from '../audio/voice'
import { KID_COPY } from '../content/kid'
import { todayPlan } from '../model/today'
import { cueFor, resumeAt, routeFor, sessionItems, type SessionItem } from '../model/session'
import { isShowDay } from '../model/showday'
import { getActiveBlock, go, save, setActiveBlock, today, update } from './ctx'

interface Running {
  date: string
  songId: string
  items: SessionItem[]
  index: number
}

let running: Running | null = null

/** The session under way, if it is today's and on the song she is working on now. */
const current = (): Running | null => (running?.date === today() && running.songId === save().songId ? running : null)

/** Today's session items (nothing when there's no plan for today, it's all done, or it's Show day). */
export function todaysItems(): SessionItem[] {
  if (isShowDay(save(), today())) return []
  const day = todayPlan(save(), today())
  return day ? sessionItems(save(), day, today()) : []
}

/** The item she was on when she left today's session, if she did. */
function leftOff(): SessionItem | null {
  const r = current()
  return r?.items[r.index] ?? null
}

/** Today's practice on this song has begun: a step is done, or she left in the middle of one (1.13). */
export function begunToday(): boolean {
  if (leftOff()) return true
  const done = save().days[today()]?.done ?? []
  if (!done.length) return false
  const steps = new Set(todayPlan(save(), today())?.blocks.map((b) => b.id))
  return done.some((id) => steps.has(id) || id.startsWith('lesson:'))
}

export function startSession(): boolean {
  const items = todaysItems()
  if (!items.length) return false
  running = { date: today(), songId: save().songId, items, index: resumeAt(items, leftOff()) }
  enter()
  return true
}

function enter(): void {
  const it = running!.items[running!.index]
  const active = getActiveBlock()
  if (!active || active.id !== it.blockId || active.date !== running!.date) setActiveBlock({ id: it.blockId, date: running!.date, startedAt: Date.now() })
  go(routeFor(it))
}

/** The item this screen is showing in the session, or null when it isn't part of one. */
export function sessionItem(query: URLSearchParams): SessionItem | null {
  return query.get('session') === '1' ? leftOff() : null
}

/** What to say before the current item. */
export function sessionCue(): string {
  const it = running?.items[running.index]
  return it ? cueFor(it, save()) : ''
}

export function sessionProgress(): { n: number; total: number } {
  if (!running) return { n: 0, total: 0 }
  const blocks = [...new Set(running.items.map((i) => i.blockId))]
  return { n: blocks.indexOf(running.items[running.index].blockId) + 1, total: blocks.length }
}

/** On to the next item (I did it or Next). */
export function sessionNext(): void {
  if (!running) return go('/today')
  const cur = running.items[running.index]
  const nxt = running.items[running.index + 1]
  if (!nxt || nxt.blockId !== cur.blockId) {
    update((d) => {
      const s = (d.days[running!.date] ??= { order: [], done: [] })
      if (!s.done.includes(cur.blockId)) s.done.push(cur.blockId)
    })
  }
  running.index++
  if (running.index >= running.items.length) {
    running = null
    setActiveBlock(null)
    go('/today')
    say(KID_COPY.cues.sessionDone)
    return
  }
  enter()
}

export function endSession(): void {
  running = null
}
