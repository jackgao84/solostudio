/**
 * The page can die while the body tracker works (version 1.15): an iPad short of memory closes it without
 * a word. So the app writes down that it is starting the tracker or watching along, and crosses it out
 * when it stops. Still there the next time, the page died meanwhile; twice in a row, and this version
 * leaves this iPad alone. A new version may try again.
 */
import { KEYS } from '../storage/keys'

const DIED = 2

type Keep = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export interface Guard {
  /** It died here twice in a row, on this very version. */
  gaveUp(): boolean
  /** For one page: is the tracker starting, or watching along, right now? */
  page(): GuardPage
}
export interface GuardPage {
  /** Say how it is now; only a change is written down. */
  busy(now: boolean): void
  /** They played, the app watched, and all is well: whatever happened before no longer counts. */
  fine(): void
}

export function watchGuard(version: string, keep: () => Keep = () => localStorage): Guard {
  const count = (): number => {
    const [v, n] = (keep().getItem(KEYS.watching) ?? '').split(' ')
    return v === version ? Number(n) || 0 : 0
  }
  const write = (n: number) => {
    try {
      if (n) keep().setItem(KEYS.watching, `${version} ${n}`)
      else keep().removeItem(KEYS.watching)
    } catch {
      // A full iPad: then nothing remembers it.
    }
  }
  return {
    gaveUp: () => count() >= DIED,
    page: () => {
      /** How many it was before this page's own mark; null when that isn't there. */
      let before: number | null = null
      return {
        busy: (now) => {
          if (now === (before != null)) return
          if (now) {
            before = count()
            write(before + 1)
          } else {
            // Stopped, but not after watching: a death before this one still counts.
            write(before!)
            before = null
          }
        },
        fine: () => {
          before = null
          write(0)
        },
      }
    },
  }
}

export const guard = watchGuard(import.meta.env.APP_VERSION)
