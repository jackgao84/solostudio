/**
 * Keeping her singing (version 1.16), on the iPad only: the newest 3 of each part stay (and of each whole song, 1.20),
 * for each child, as with her clips. It is kept just as the microphone heard it, so Studio sound can always be taken off again.
 */
import { save } from '../app/ctx'
import { me } from '../app/profiles'
import { clipsOf, clipsToDelete, groupOf } from '../model/clips'
import { wavBytes } from '../model/dsp'
import { media, newMediaId, type Sung } from '../storage/media'

export async function keepTake(samples: Float32Array, rate: number, sectionId: string, sung: Sung): Promise<{ id: string; deleted: number }> {
  const owner = me().id
  const db = await media()
  const group = groupOf(sectionId)
  const id = newMediaId('take')
  const blob = new Blob([wavBytes([samples], rate)], { type: 'audio/wav' })
  await db.put({ id, kind: 'take', name: sectionId, type: blob.type, size: blob.size, createdAt: Date.now(), group, owner, song: save().songId, sung, blob })
  // A whole song (1.20) is in no part of one, so the newest 3 are of this song.
  const all = clipsOf(await db.list('take'), owner).filter((t) => group !== 'run' || t.song === save().songId)
  const old = clipsToDelete(all, group)
  for (const t of old) await db.delete(t.id)
  return { id, deleted: old.length }
}
