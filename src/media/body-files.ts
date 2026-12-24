/**
 * The body tracker's two files (version 1.15), about 20 MB: fetched once from the app's own address, the
 * first time they are needed, and kept on the iPad in a small database of their own. An update of the app
 * leaves them alone; a new tracker has new names, and then the old files go.
 */
import { BODY_DB } from '../storage/keys'

const STORE = 'files'
type Part = 'model' | 'wasm'
type Files = Record<Part, { file: string; size: number }>
interface Kept {
  id: string
  bytes: ArrayBuffer
}

export interface BodyFiles {
  model: ArrayBuffer
  wasm: Blob
}

/** Writes one file down, all of it or nothing: a full iPad may only say so at the very end. */
const keep = (db: IDBDatabase, rec: Kept) =>
  new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('not kept'))
    tx.objectStore(STORE).put(rec)
  })
/** There was no room for them the last time: then they aren't fetched ahead again, only when she needs them. */
let noRoom = false

const done = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error ?? new Error('IndexedDB request failed'))
  })

async function open(factory: IDBFactory): Promise<IDBDatabase> {
  const r = factory.open(BODY_DB, 1)
  r.onupgradeneeded = () => void r.result.createObjectStore(STORE, { keyPath: 'id' })
  const db = await done(r)
  db.onversionchange = () => db.close()
  return db
}

async function load(file: string): Promise<ArrayBuffer> {
  const r = await fetch(`${import.meta.env.BASE_URL}${file}`)
  if (!r.ok) throw new Error(`${file}: ${r.status}`)
  return r.arrayBuffer()
}

export interface Opts {
  files?: Files
  factory?: IDBFactory
  load?: (file: string) => Promise<ArrayBuffer>
}

async function get({ files = import.meta.env.BODY_FILES, factory = indexedDB, load: from = load }: Opts): Promise<BodyFiles> {
  if (!files) throw new Error('no body tracker in this build')
  // A full or closed database only means fetching them again next time.
  const db = await open(factory).catch(() => null)
  try {
    const one = async (part: Part): Promise<ArrayBuffer> => {
      const { file, size } = files[part]
      const kept = db && ((await done(db.transaction(STORE).objectStore(STORE).get(file)).catch(() => undefined)) as Kept | undefined)
      if (kept?.bytes.byteLength === size) return kept.bytes
      const bytes = await from(file)
      if (bytes.byteLength !== size) throw new Error(`${file}: ${bytes.byteLength} bytes, not ${size}`)
      if (db) {
        await keep(db, { id: file, bytes }).then(
          () => (noRoom = false),
          (err: unknown) => {
            noRoom = true
            console.warn('[solostudio] the body tracker was not kept', err)
          },
        )
      }
      return bytes
    }
    const model = await one('model')
    const wasm = new Blob([await one('wasm')], { type: 'application/wasm' })
    if (db) {
      const now = [files.model.file, files.wasm.file]
      const store = db.transaction(STORE, 'readwrite').objectStore(STORE)
      for (const id of await done(store.getAllKeys()).catch(() => [])) if (!now.includes(String(id))) store.delete(id)
    }
    return { model, wasm }
  } finally {
    db?.close()
  }
}

/** Fetches what isn't on the iPad yet, for later; with both there it does nothing. */
export async function fetchAhead(opts: Opts = {}): Promise<void> {
  if (!noRoom && !(await onIpad(opts))) await bodyFiles(opts)
}

/** Whether both files are on the iPad. */
export async function onIpad({ files = import.meta.env.BODY_FILES, factory = indexedDB }: Opts = {}): Promise<boolean> {
  if (!files) return false
  const db = await open(factory)
  try {
    const kept = (await done(db.transaction(STORE).objectStore(STORE).getAllKeys())).map(String)
    return Object.values(files).every((f) => kept.includes(f.file))
  } finally {
    db.close()
  }
}

let going: Promise<BodyFiles> | null = null

/** Both files, from the iPad, or fetched and kept. Asking twice at once fetches once. */
export function bodyFiles(opts: Opts = {}): Promise<BodyFiles> {
  going ??= get(opts).finally(() => {
    going = null
  })
  return going
}
