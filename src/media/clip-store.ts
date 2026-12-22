/**
 * Keeping a clip she filmed (on the iPad only, in IndexedDB): the newest 3 per section and the newest
 * 3 run-throughs stay, for each child (version 1.6). Returns how many older clips made room.
 */
import { clipsOf, clipsToDelete, groupOf } from '../model/clips'
import { me } from '../app/profiles'
import { media, newMediaId } from '../storage/media'

export async function keepClip(blob: Blob, target: string, owner: string = me().id): Promise<number> {
  const db = await media()
  const group = groupOf(target)
  await db.put({ id: newMediaId('clip'), kind: 'clip', name: target, type: blob.type, size: blob.size, createdAt: Date.now(), group, owner, blob })
  // Version 1.6: only this child's clips count towards their newest 3.
  const old = clipsToDelete(clipsOf(await db.list('clip'), owner), group)
  for (const c of old) await db.delete(c.id)
  return old.length
}

export function pickMime(): string {
  if (typeof MediaRecorder === 'undefined') return ''
  for (const t of ['video/mp4', 'video/webm']) if (MediaRecorder.isTypeSupported(t)) return t
  return ''
}
