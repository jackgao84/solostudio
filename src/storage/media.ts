/**
 * Media in IndexedDB ("solostudio:media"): her track, local reference videos and her clips. Nothing
 * here ever leaves the iPad. Bytes and the small records that describe them live in separate stores,
 * so listing clips never loads any video.
 *
 * Safari stores Blobs directly. Where a browser can't (private browsing, some test browsers), the
 * bytes are stored as an ArrayBuffer instead; either way a Blob comes back out.
 */
import type { Pair } from '../model/in-time'
import type { KeptMoments } from '../model/moments'
import { MEDIA_DB, MEDIA_STORE, META_STORE } from './keys'
import type { SongLine } from './schema'

/** 'guide' (1.4): the guide file as loaded; 'mix': her track and the guide in one four-channel file; 'take' (1.16): her singing. */
export type MediaKind = 'track' | 'video' | 'clip' | 'guide' | 'mix' | 'take'

/** What the app needs to play her singing back in time (version 1.16). Seconds; `take` means the recording's own. */
export interface Sung {
  /** Where in the song the music began, and which music it was (see tuneMusic in src/model/tunes-kept.ts). */
  from: number
  on: string
  /** When the music began, in the take, and how long the part ran. */
  musicAt: number
  seconds: number
  /** In the take: nobody singing and no music yet; then the music, but not her yet. */
  quiet: [number, number]
  lead: [number, number]
  /** How late her voice came, once that is known: found in the recording, or set with Sooner / Later. */
  late: number | null
}

export interface MediaMeta {
  id: string
  kind: MediaKind
  name: string
  type: string
  size: number
  createdAt: number
  /** Clips: 'section:<id>' or 'run'. Empty otherwise. */
  group: string
  /** Clips (version 1.6): the child who filmed it. Older clips have none and belong to the first child. */
  owner?: string
  /** Clips (version 1.14): a video added from Photos, not filmed in the app. */
  added?: true
  /** Clips (version 1.14): the song it is of. Older ones have none. */
  song?: string
  /** Clips (version 1.14): where it is in the song. */
  lined?: SongLine
  /** Clips (version 1.14): matched to one demo directly, by what demo it is. */
  pairs?: Record<string, Pair>
  /** Clips (version 1.14): she has said what went well in it. */
  thought?: true
  /** Clips (version 1.15): the moments the app found to watch again, by what it was beside. */
  moments?: Record<string, KeptMoments>
  /** Takes (version 1.16): how to play it back in time. */
  sung?: Sung
}

export interface MediaRecord extends MediaMeta {
  blob: Blob
}

interface StoredBytes {
  id: string
  type: string
  blob?: Blob
  buffer?: ArrayBuffer
}

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error ?? new Error('IndexedDB request failed'))
  })
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'))
  })
}

export interface OpenOptions {
  factory?: IDBFactory
  /** false: always store ArrayBuffers (as a browser that can't store Blobs would). */
  storeBlobs?: boolean
}

export class MediaDb {
  readonly name = MEDIA_DB
  private blobsWork: boolean

  private constructor(
    private readonly db: IDBDatabase,
    storeBlobs: boolean,
  ) {
    this.blobsWork = storeBlobs
    // Another page wants to delete or upgrade the database: let it.
    db.onversionchange = () => db.close()
  }

  static async open(opts: OpenOptions = {}): Promise<MediaDb> {
    const factory = opts.factory ?? indexedDB
    const open = factory.open(MEDIA_DB, 1)
    open.onupgradeneeded = () => {
      const db = open.result
      if (!db.objectStoreNames.contains(MEDIA_STORE)) db.createObjectStore(MEDIA_STORE, { keyPath: 'id' })
      if (!db.objectStoreNames.contains(META_STORE)) db.createObjectStore(META_STORE, { keyPath: 'id' })
    }
    const db = await req(open)
    return new MediaDb(db, opts.storeBlobs !== false)
  }

  private async write(meta: MediaMeta, bytes: StoredBytes): Promise<void> {
    const tx = this.db.transaction([MEDIA_STORE, META_STORE], 'readwrite')
    const finished = done(tx)
    try {
      tx.objectStore(MEDIA_STORE).put(bytes)
      tx.objectStore(META_STORE).put(meta)
    } catch (err) {
      try {
        tx.abort()
      } catch {
        /* already finished */
      }
      await finished.catch(() => undefined)
      throw err
    }
    await finished
  }

  async put(rec: MediaRecord): Promise<void> {
    const meta: MediaMeta = {
      id: rec.id,
      kind: rec.kind,
      name: rec.name,
      type: rec.type,
      size: rec.size,
      createdAt: rec.createdAt,
      group: rec.group,
      ...(rec.owner ? { owner: rec.owner } : {}),
      ...(rec.added ? { added: rec.added } : {}),
      ...(rec.song ? { song: rec.song } : {}),
      ...(rec.lined ? { lined: rec.lined } : {}),
      ...(rec.pairs ? { pairs: rec.pairs } : {}),
      ...(rec.thought ? { thought: rec.thought } : {}),
      ...(rec.moments ? { moments: rec.moments } : {}),
      ...(rec.sung ? { sung: rec.sung } : {}),
    }
    if (this.blobsWork) {
      try {
        await this.write(meta, { id: rec.id, type: rec.type, blob: rec.blob })
        return
      } catch {
        this.blobsWork = false
      }
    }
    const buffer = await rec.blob.arrayBuffer()
    await this.write(meta, { id: rec.id, type: rec.type, buffer })
  }

  async get(id: string): Promise<MediaRecord | null> {
    const tx = this.db.transaction([MEDIA_STORE, META_STORE], 'readonly')
    const [bytes, meta] = await Promise.all([req(tx.objectStore(MEDIA_STORE).get(id)) as Promise<StoredBytes | undefined>, req(tx.objectStore(META_STORE).get(id)) as Promise<MediaMeta | undefined>])
    if (!bytes || !meta) return null
    const blob = bytes.blob instanceof Blob ? bytes.blob : new Blob(bytes.buffer ? [bytes.buffer] : [], { type: bytes.type })
    return { ...meta, blob: blob.type === meta.type ? blob : new Blob([blob], { type: meta.type }) }
  }

  /** One record without its bytes. */
  async meta(id: string): Promise<MediaMeta | null> {
    const tx = this.db.transaction(META_STORE, 'readonly')
    return ((await req(tx.objectStore(META_STORE).get(id))) as MediaMeta | undefined) ?? null
  }

  /** Change what is known about a record; its bytes aren't touched. False when it is gone. */
  async note(id: string, change: Partial<Pick<MediaMeta, 'group' | 'name' | 'lined' | 'pairs' | 'thought' | 'moments' | 'sung'>>): Promise<boolean> {
    const tx = this.db.transaction(META_STORE, 'readwrite')
    const finished = done(tx)
    const store = tx.objectStore(META_STORE)
    const old = (await req(store.get(id))) as MediaMeta | undefined
    if (old) store.put({ ...old, ...change })
    await finished
    return !!old
  }

  async has(id: string): Promise<boolean> {
    const tx = this.db.transaction(META_STORE, 'readonly')
    return (await req(tx.objectStore(META_STORE).count(id))) > 0
  }

  async delete(id: string): Promise<void> {
    const tx = this.db.transaction([MEDIA_STORE, META_STORE], 'readwrite')
    tx.objectStore(MEDIA_STORE).delete(id)
    tx.objectStore(META_STORE).delete(id)
    await done(tx)
  }

  /** Records without bytes, oldest first. */
  async list(kind?: MediaKind): Promise<MediaMeta[]> {
    const tx = this.db.transaction(META_STORE, 'readonly')
    const all = (await req(tx.objectStore(META_STORE).getAll())) as MediaMeta[]
    return all.filter((m) => !kind || m.kind === kind).sort((a, b) => a.createdAt - b.createdAt)
  }

  close(): void {
    this.db.close()
  }
}

let shared: Promise<MediaDb> | null = null

/** The app's one connection (opened on first use). */
export function media(): Promise<MediaDb> {
  if (!shared) {
    shared = MediaDb.open().catch((err: unknown) => {
      shared = null
      throw err
    })
  }
  return shared
}

export function newMediaId(kind: MediaKind): string {
  const rand = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`
  return `${kind}-${rand}`
}
