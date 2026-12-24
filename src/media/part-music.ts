/**
 * The part of her track she sings with, decoded (version 1.16), so it plays on the same clock as the
 * microphone and can be mixed with her voice afterwards. Only the part is kept in memory, and only the last one.
 */
import { decode } from '../audio/narration'
import { audioContext } from '../audio/sfx'
import { media } from '../storage/media'

export interface PartMusic {
  rate: number
  channels: Float32Array[]
}

let last: { key: string; music: PartMusic } | null = null

/** Null when the file isn't on this iPad, or can't be read. */
export async function partMusic(mediaId: string, from: number, to: number): Promise<PartMusic | null> {
  const key = `${mediaId}|${from}|${to}`
  if (last?.key === key) return last.music
  last = null
  const c = audioContext()
  const rec = c && (await (await media()).get(mediaId))
  if (!c || !rec) return null
  try {
    const all = await decode(c, await rec.blob.arrayBuffer())
    const [a, b] = [Math.max(0, Math.round(from * all.sampleRate)), Math.min(all.length, Math.round(to * all.sampleRate))]
    if (b <= a) return null
    const music = { rate: all.sampleRate, channels: Array.from({ length: Math.min(2, all.numberOfChannels) }, (_, i) => all.getChannelData(i).slice(a, b)) }
    last = { key, music }
    return music
  } catch (err) {
    console.warn('[solostudio] her track could not be read for singing', err)
    return null
  }
}
