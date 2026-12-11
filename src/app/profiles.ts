/**
 * Who is practising (version 1.6). At boot the list is read (made the first time, from the save
 * already on the iPad) and the current child's save is opened. With two or more children the app
 * opens on "Who's practising?" each time it starts; the choice is kept in memory only, so a reload or
 * a fresh start asks again. Switching writes the current save first, then opens the other one.
 */
import { saveKeysFor } from '../storage/keys'
import {
  addProfile as addToList,
  currentProfile,
  editProfile as editInList,
  ensureProfiles,
  needsPicker,
  removeProfile as removeFromList,
  setCurrent,
  type Profile,
  type ProfileColour,
  type ProfilesIndex,
} from '../storage/profiles'
import type { RoutineType } from '../storage/schema'
import { initStore, loadSave, store, type Store, type StorageLike } from '../storage/store'
import { applyTheme } from '../ui/theme'

let storage: StorageLike | null = null
let index: ProfilesIndex | null = null
let chosen = false
let unsubscribe: (() => void) | null = null
/** Set when the list could not be written; shown in the grown-ups' area. */
let listError: string | null = null

function list(): ProfilesIndex {
  if (!index) throw new Error('profiles not started')
  return index
}

/** Keep the tile's name in step with the name in her save (the setup wizard and Her stage can change it). */
function watchName(s: Store): void {
  unsubscribe?.()
  unsubscribe = s.subscribe((d) => {
    const me = currentProfile(list())
    const name = d.profile.name.trim()
    if (name && name !== me.name && storage) index = editInList(storage, list(), me.id, { name })
  })
}

/** Read (or make) the list and open the current child's save. */
export function startProfiles(s: StorageLike): Store {
  storage = s
  const r = ensureProfiles(s)
  index = r.index
  listError = r.error
  chosen = !needsPicker(index)
  const opened = initStore(s, saveKeysFor(index.current))
  watchName(opened)
  return opened
}

export const profiles = (): readonly Profile[] => list().profiles
export const me = (): Profile => currentProfile(list())
export const profilesError = (): string | null => listError
/** "Who's practising?" still needs an answer (two or more children, and nobody picked yet). */
export const mustPick = (): boolean => !!index && needsPicker(index) && !chosen
export const hasPicker = (): boolean => !!index && needsPicker(index)

/** A child tapped their tile: their save opens (the other child's is written first). */
export function pick(id: string): void {
  if (!storage) return
  const cur = list().current
  index = setCurrent(storage, list(), id)
  chosen = true
  if (cur === index.current) return
  const opened = initStore(storage, saveKeysFor(index.current))
  watchName(opened)
  applyTheme(opened.data.stage.theme)
}

/** Back to "Who's practising?" (her save is written first). */
export function askAgain(): void {
  store().flush()
  chosen = false
}

export function addChild(name: string, colour: ProfileColour, routine: RoutineType = 'rapDance'): Profile | null {
  if (!storage) return null
  const r = addToList(storage, list(), name, colour, routine)
  if (!r) return null
  index = r.index
  return r.profile
}

export function editChild(id: string, change: { name?: string; colour?: ProfileColour }): void {
  if (!storage) return
  index = editInList(storage, list(), id, change)
  // Their save has the name too (it says hello with it), so the two stay the same.
  if (change.name === undefined) return
  const name = list().profiles.find((p) => p.id === id)?.name ?? ''
  if (!name) return
  if (id === list().current) return store().update((d) => (d.profile.name = name))
  const keys = saveKeysFor(id)
  const r = loadSave(storage, keys)
  if (r.info.kind !== 'loaded') return
  r.data.profile.name = name
  storage.setItem(keys.save, JSON.stringify(r.data))
}

/** A child's routine type (read from their save without opening it). */
export function routineOf(id: string): RoutineType {
  if (id === list().current) return store().data.routine
  if (!storage) return 'rapDance'
  return loadSave(storage, saveKeysFor(id)).data.routine
}

/**
 * Change a child's routine type. The child practising now: through their open save. Anyone else:
 * straight into their save, only when it is already up to date (an older save waits until it opens).
 */
export function setRoutineOf(id: string, routine: RoutineType): boolean {
  if (id === list().current) {
    store().update((d) => (d.routine = routine))
    return true
  }
  if (!storage) return false
  const keys = saveKeysFor(id)
  const r = loadSave(storage, keys)
  if (r.info.kind !== 'loaded') return false
  r.data.routine = routine
  storage.setItem(keys.save, JSON.stringify(r.data))
  return true
}

export function removeChild(id: string): void {
  if (!storage) return
  index = removeFromList(storage, list(), id)
}

/** Another tab changed the list: take its copy. */
export function reloadProfiles(): void {
  if (!storage) return
  const r = ensureProfiles(storage)
  index = r.index
}

/** For the unit checks: forget everything. */
export function resetProfilesForTests(): void {
  unsubscribe?.()
  unsubscribe = null
  storage = null
  index = null
  chosen = false
  listError = null
}
