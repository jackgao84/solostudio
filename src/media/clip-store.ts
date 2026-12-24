/**
 * Keeping a clip she filmed (on the iPad only, in IndexedDB): the newest 3 per section and the newest
 * 3 run-throughs stay, for each child (version 1.6). Returns its id and how many older clips made room.
 */
import { clipsOf, clipsToDelete, groupOf } from '../model/clips'
import { save } from '../app/ctx'
import { me } from '../app/profiles'
import { media, newMediaId, type MediaMeta } from '../storage/media'

export async function keepClip(blob: Blob, target: string, more: Partial<Pick<MediaMeta, 'owner' | 'song' | 'added' | 'lined'>> = {}): Promise<{ id: string; deleted: number }> {
  const owner = more.owner ?? me().id
  const db = await media()
  const group = groupOf(target)
  const id = newMediaId('clip')
  await db.put({ song: save().songId, ...more, id, kind: 'clip', name: target, type: blob.type || 'video/mp4', size: blob.size, createdAt: Date.now(), group, owner, blob })
  // Version 1.6: only this child's clips count towards their newest 3.
  const old = clipsToDelete(clipsOf(await db.list('clip'), owner), group)
  for (const c of old) await db.delete(c.id)
  return { id, deleted: old.length }
}

export function pickMime(): string {
  if (typeof MediaRecorder === 'undefined') return ''
  for (const t of ['video/mp4', 'video/webm']) if (MediaRecorder.isTypeSupported(t)) return t
  return ''
}
