/**
 * Every storage key, cache name and database name this app uses. The web origin
 * (<user>.github.io) is shared with other family apps, so EVERYTHING starts with "solostudio:".
 * Never use a bare key anywhere else.
 */
export const PREFIX = 'solostudio:'

export const KEYS = {
  /** The whole save document (JSON, versioned). Everything except media. */
  save: `${PREFIX}save`,
  /** Last known-good copy, written before imports, resets and migrations. */
  backup: `${PREFIX}save:backup`,
  /** Who practises on this iPad (version 1.6): each child's name and colour, and who is practising now. */
  profiles: `${PREFIX}profiles`,
  /**
   * A copy of the save exactly as it was when profiles arrived (version 1.6), written once before
   * anything else and never touched again.
   */
  beforeProfiles: `${PREFIX}save:before-profiles`,
  /**
   * The grown-ups' own YouTube key for Find videos (version 1.8). Kept on this iPad only, for every
   * child; never in a save, a backup or the app's code.
   */
  youtubeKey: `${PREFIX}youtube-key`,
  /**
   * The app is watching two videos along right now (version 1.15): its version, and how many times in a row
   * it began. Cleared when they stop; still there, the page died meanwhile (see media/watch-guard.ts).
   */
  watching: `${PREFIX}watching`,
  /**
   * How late the sound comes back on this iPad when she sings with headphones (version 1.16): measured by itself
   * whenever she sings with the speaker, in seconds. It is about the iPad, not about her.
   */
  singLate: `${PREFIX}sing-late`,
} as const

/**
 * The first child keeps the save the app has always used (KEYS.save and KEYS.backup), so the save
 * that was on the iPad before profiles never moves. Every other child gets keys of their own.
 */
export const FIRST_PROFILE = 'p1'
export const PROFILE_PREFIX = `${PREFIX}profile:`

export interface SaveKeys {
  save: string
  backup: string
}

export function saveKeysFor(profileId: string): SaveKeys {
  if (profileId === FIRST_PROFILE) return { save: KEYS.save, backup: KEYS.backup }
  return { save: `${PROFILE_PREFIX}${profileId}:save`, backup: `${PROFILE_PREFIX}${profileId}:backup` }
}

/** IndexedDB database holding media (her track, local reference videos, her clips). */
export const MEDIA_DB = `${PREFIX}media`
/** Object stores inside MEDIA_DB: the bytes, and the small records listed without loading bytes. */
export const MEDIA_STORE = 'media'
export const META_STORE = 'meta'

/** IndexedDB database holding the body tracker's two files, once they are on the iPad (version 1.15). */
export const BODY_DB = `${PREFIX}body`

/** Service worker caches are named `${CACHE_PREFIX}<build hash>` (see src/sw/sw-template.js). */
export const CACHE_PREFIX = `${PREFIX}precache:`

/** Message posted to a waiting service worker to switch on an update. */
export const SW_SKIP_WAITING = `${PREFIX}skip-waiting`

/** Every name above, for the prefix check. */
export const ALL_NAMES: readonly string[] = [KEYS.save, KEYS.backup, KEYS.profiles, KEYS.beforeProfiles, KEYS.watching, KEYS.singLate, PROFILE_PREFIX, MEDIA_DB, BODY_DB, CACHE_PREFIX, SW_SKIP_WAITING]
