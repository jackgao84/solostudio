/**
 * Who practises on this iPad (version 1.6). The list lives under KEYS.profiles: each child's name and
 * colour (typed on the iPad, never in the app) and who is practising now. Each child has a save of
 * their own (see saveKeysFor): the first child keeps the save the app has always used, so the save
 * that was on the iPad before profiles never moves. No passwords: a child taps their tile.
 */
import { FIRST_PROFILE, KEYS, saveKeysFor } from './keys'
import { STICK_COLOURS, defaultSave, emptyTrack, type RoutineType, type SaveData, type StickColour } from './schema'
import type { StorageLike } from './store'

export const PROFILE_COLOURS = STICK_COLOURS
export type ProfileColour = StickColour
export const PROFILE_NAME_MAX = 24
/** Enough tiles for a family; the tiles stay big. */
export const MAX_PROFILES = 6

export interface Profile {
  id: string
  name: string
  colour: ProfileColour
  createdAt: string
}

export interface ProfilesIndex {
  version: 1
  profiles: Profile[]
  /** Who is practising now (whose save is open). */
  current: string
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const isColour = (v: unknown): v is ProfileColour => typeof v === 'string' && (PROFILE_COLOURS as readonly string[]).includes(v)

export const cleanName = (name: string): string => name.replace(/\s+/g, ' ').trim().slice(0, PROFILE_NAME_MAX).trim()

/** A stored list, field by field; null when there is no usable list (no child in it). */
export function normalizeIndex(raw: unknown): ProfilesIndex | null {
  if (!isObj(raw) || !Array.isArray(raw.profiles)) return null
  const profiles: Profile[] = []
  const ids = new Set<string>()
  for (const p of raw.profiles) {
    if (!isObj(p) || typeof p.id !== 'string' || !/^p\d+$/.test(p.id) || ids.has(p.id)) continue
    ids.add(p.id)
    profiles.push({ id: p.id, name: cleanName(typeof p.name === 'string' ? p.name : ''), colour: isColour(p.colour) ? p.colour : 'pink', createdAt: typeof p.createdAt === 'string' ? p.createdAt : new Date(0).toISOString() })
  }
  if (!profiles.length) return null
  const current = typeof raw.current === 'string' && ids.has(raw.current) ? raw.current : profiles[0].id
  return { version: 1, profiles, current }
}

function parse(text: string | null): unknown {
  if (text == null) return undefined
  try {
    return JSON.parse(text) as unknown
  } catch {
    return undefined
  }
}

export function readIndex(storage: StorageLike): ProfilesIndex | null {
  return normalizeIndex(parse(storage.getItem(KEYS.profiles)))
}

export function writeIndex(storage: StorageLike, index: ProfilesIndex): void {
  storage.setItem(KEYS.profiles, JSON.stringify(index))
}

export interface EnsureResult {
  index: ProfilesIndex
  /** 'created': the list was made just now (from the save already on the iPad, or for a new iPad). */
  kind: 'loaded' | 'created'
  /** The list could not be written (storage full): it is made again next time. */
  error: string | null
}

/**
 * The list, made the first time version 1.6 opens. The save already on the iPad becomes the first
 * child's, exactly as it is: before anything else, a copy of it goes under KEYS.beforeProfiles (once,
 * never overwritten), and the save itself stays where it always was. The first child's name and
 * colour come from that save (her name and her light stick).
 */
export function ensureProfiles(storage: StorageLike, now: Date = new Date()): EnsureResult {
  const existing = readIndex(storage)
  if (existing) return { index: existing, kind: 'loaded', error: null }
  let error: string | null = null
  const legacy = storage.getItem(KEYS.save) ?? storage.getItem(KEYS.backup)
  if (legacy != null) {
    try {
      if (storage.getItem(KEYS.beforeProfiles) == null) storage.setItem(KEYS.beforeProfiles, legacy)
    } catch (err) {
      error = String(err)
    }
  }
  const doc = parse(legacy)
  const profile = isObj(doc) && isObj(doc.profile) ? doc.profile : {}
  const stage = isObj(doc) && isObj(doc.stage) ? doc.stage : {}
  const index: ProfilesIndex = {
    version: 1,
    profiles: [{ id: FIRST_PROFILE, name: cleanName(typeof profile.name === 'string' ? profile.name : ''), colour: isColour(stage.stick) ? stage.stick : 'pink', createdAt: now.toISOString() }],
    current: FIRST_PROFILE,
  }
  try {
    writeIndex(storage, index)
  } catch (err) {
    error = error ?? String(err)
  }
  return { index, kind: 'created', error }
}

export const profileById = (index: ProfilesIndex, id: string): Profile | null => index.profiles.find((p) => p.id === id) ?? null
export const currentProfile = (index: ProfilesIndex): Profile => profileById(index, index.current) ?? index.profiles[0]
/** The "Who's practising?" screen shows once there are two or more children. */
export const needsPicker = (index: ProfilesIndex): boolean => index.profiles.length >= 2

export function nextProfileId(index: ProfilesIndex): string {
  const n = Math.max(0, ...index.profiles.map((p) => Number(p.id.slice(1)) || 0))
  return `p${n + 1}`
}

/** A colour nobody has yet (or the first, when all are taken). */
export function freeColour(index: ProfilesIndex): ProfileColour {
  return PROFILE_COLOURS.find((c) => !index.profiles.some((p) => p.colour === c)) ?? PROFILE_COLOURS[0]
}

/**
 * A new child's first save: their name, their colour as their light stick, and an empty song (the
 * videos the app starts with are for the first song, so a new child starts with none and a
 * grown-up adds theirs).
 */
export function starterSave(name: string, colour: ProfileColour, routine: RoutineType = 'rapDance', now: Date = new Date()): SaveData {
  const d = defaultSave(now)
  d.profile.name = name
  d.stage.stick = colour
  d.routine = routine
  d.track = emptyTrack()
  d.refs = []
  return d
}

/** Add a child with their own save. Returns the new list and the child, or null when the list is full. */
export function addProfile(storage: StorageLike, index: ProfilesIndex, name: string, colour: ProfileColour, routine: RoutineType = 'rapDance', now: Date = new Date()): { index: ProfilesIndex; profile: Profile } | null {
  if (index.profiles.length >= MAX_PROFILES) return null
  const profile: Profile = { id: nextProfileId(index), name: cleanName(name), colour, createdAt: now.toISOString() }
  const keys = saveKeysFor(profile.id)
  // A save left by a child removed earlier under the same id is kept as their backup, never lost.
  const left = storage.getItem(keys.save)
  if (left != null) storage.setItem(keys.backup, left)
  storage.setItem(keys.save, JSON.stringify(starterSave(profile.name, colour, routine, now)))
  const next: ProfilesIndex = { ...index, profiles: [...index.profiles, profile] }
  writeIndex(storage, next)
  return { index: next, profile }
}

/** Change a child's name or colour. */
export function editProfile(storage: StorageLike, index: ProfilesIndex, id: string, change: { name?: string; colour?: ProfileColour }): ProfilesIndex {
  const next: ProfilesIndex = {
    ...index,
    profiles: index.profiles.map((p) => (p.id === id ? { ...p, ...(change.name !== undefined ? { name: cleanName(change.name) } : {}), ...(change.colour && isColour(change.colour) ? { colour: change.colour } : {}) } : p)),
  }
  writeIndex(storage, next)
  return next
}

/**
 * Take a child off the list. Never the first child or whoever is practising now. Their save stays in
 * storage (nothing is deleted); a child added later under the same id keeps it as their backup.
 */
export function removeProfile(storage: StorageLike, index: ProfilesIndex, id: string): ProfilesIndex {
  if (id === FIRST_PROFILE || id === index.current || !profileById(index, id)) return index
  const next: ProfilesIndex = { ...index, profiles: index.profiles.filter((p) => p.id !== id) }
  writeIndex(storage, next)
  return next
}

export function setCurrent(storage: StorageLike, index: ProfilesIndex, id: string): ProfilesIndex {
  if (!profileById(index, id)) return index
  const next: ProfilesIndex = { ...index, current: id }
  writeIndex(storage, next)
  return next
}

/** A clip's owner (clips from before version 1.6 have none and belong to the first child). */
export const clipOwner = (owner: string | undefined): string => owner || FIRST_PROFILE
