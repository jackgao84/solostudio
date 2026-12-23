/**
 * The sound of a video file (version 1.14). Safari won't decode the sound of an iPhone's own .mov
 * (its decodeAudioData refuses the file), so this reads the file's index, picks out the AAC sound and
 * hands it back as a plain AAC file, which every Safari decodes. Only the index and the sound are read,
 * never the picture, so a long video doesn't fill the iPad's memory. Pure apart from reading the file.
 */

/** Any part of a file: a Blob on the iPad, or bytes in the checks. */
export interface FileBytes {
  size: number
  read(from: number, to: number): Promise<Uint8Array<ArrayBuffer>>
}

export function bytesOf(blob: Blob): FileBytes {
  return { size: blob.size, read: async (from, to) => new Uint8Array(await blob.slice(from, to).arrayBuffer()) }
}

export interface VideoSound {
  /** The sound on its own, as an AAC file. */
  aac: Uint8Array<ArrayBuffer>
  /** Seconds of the decoded sound that come before the video's own time 0. */
  lead: number
  /** Its samples a second, before any extras (HE-AAC) double them. */
  rate: number
}

/** An AAC encoder's run-up before the sound itself, in samples: what Safari takes when a file doesn't say. */
export const RUN_UP = 2112

/** The index of even a very long video is far smaller than this. */
const MAX_INDEX = 64 * 1024 * 1024
/** Sound runs closer together than this in the file are read in one go. */
const READ_GAP = 256 * 1024
const RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350]
const AAC_FRAME = 1024

interface Box {
  type: string
  from: number
  to: number
}

const str = (d: DataView, at: number) => String.fromCharCode(d.getUint8(at), d.getUint8(at + 1), d.getUint8(at + 2), d.getUint8(at + 3))

function boxes(d: DataView, from: number, to: number): Box[] {
  const out: Box[] = []
  let at = from
  while (at + 8 <= to) {
    let size = d.getUint32(at)
    let head = 8
    if (size === 1 && at + 16 <= to) {
      size = d.getUint32(at + 8) * 2 ** 32 + d.getUint32(at + 12)
      head = 16
    } else if (size === 0) size = to - at
    if (size < head || at + size > to) break
    out.push({ type: str(d, at + 4), from: at + head, to: at + size })
    at += size
  }
  return out
}

const inside = (d: DataView, box: Box | undefined, type: string): Box | undefined => (box ? boxes(d, box.from, box.to).find((b) => b.type === type) : undefined)

/** The file's index ('moov'), wherever it is: an iPhone writes it at the end. */
async function readIndex(file: FileBytes): Promise<DataView | null> {
  let at = 0
  while (at + 8 <= file.size) {
    const h = await file.read(at, Math.min(file.size, at + 16))
    const d = new DataView(h.buffer, h.byteOffset, h.byteLength)
    let size = d.getUint32(0)
    if (size === 1 && h.byteLength >= 16) size = d.getUint32(8) * 2 ** 32 + d.getUint32(12)
    else if (size === 0) size = file.size - at
    if (size < 8) return null
    if (str(d, 4) === 'moov') {
      if (size > MAX_INDEX || at + size > file.size) return null
      const m = await file.read(at, at + size)
      return new DataView(m.buffer, m.byteOffset, m.byteLength)
    }
    at += size
  }
  return null
}

/** The AAC settings (AudioSpecificConfig) inside a sample description, wherever QuickTime nested them. */
function aacConfig(d: DataView, from: number, to: number): { object: number; rateIndex: number; channels: number } | null {
  let at = -1
  for (let i = from; i + 8 <= to; i++) if (str(d, i) === 'esds') { at = i + 8; break }
  if (at < 0) return null
  const length = (): number => {
    let n = 0
    for (let k = 0; k < 4 && at < to; k++) {
      const b = d.getUint8(at++)
      n = (n << 7) | (b & 0x7f)
      if (!(b & 0x80)) break
    }
    return n
  }
  while (at < to) {
    const tag = d.getUint8(at++)
    const len = length()
    if (tag === 3) {
      const flags = d.getUint8(at + 2)
      at += 3 + (flags & 0x80 ? 2 : 0) + (flags & 0x20 ? 2 : 0)
      if (flags & 0x40) at += 1 + d.getUint8(at)
    } else if (tag === 4) at += 13
    else if (tag === 5 && len >= 2 && at + 2 <= to) {
      const bits = d.getUint16(at)
      const object = bits >> 11
      const rateIndex = (bits >> 7) & 15
      const channels = (bits >> 3) & 15
      // 5 and 29 are AAC with extras on top of plain AAC; players that don't know them play the plain part.
      return rateIndex < RATES.length && channels > 0 && channels < 8 ? { object: object === 5 || object === 29 ? 2 : object, rateIndex, channels } : null
    } else at += len
  }
  return null
}

/** The sound of an MP4 or QuickTime video (at most its first `maxSeconds`), or null when there is none this can read (no sound, or not AAC). */
export async function videoSound(file: FileBytes, maxSeconds = Infinity): Promise<VideoSound | null> {
  const d = await readIndex(file)
  if (!d) return null
  const moov: Box = { type: 'moov', from: 8, to: d.byteLength }
  const mvhd = inside(d, moov, 'mvhd')
  const movieScale = mvhd ? d.getUint32(mvhd.from + (d.getUint8(mvhd.from) === 1 ? 20 : 12)) : 0
  for (const trak of boxes(d, moov.from, moov.to).filter((b) => b.type === 'trak')) {
    const mdia = inside(d, trak, 'mdia')
    const hdlr = inside(d, mdia, 'hdlr')
    if (!hdlr || str(d, hdlr.from + 8) !== 'soun') continue
    const mdhd = inside(d, mdia, 'mdhd')
    const stbl = inside(d, inside(d, mdia, 'minf'), 'stbl')
    const table = (type: string) => inside(d, stbl, type)
    const stsd = table('stsd')
    const stsz = table('stsz')
    const stsc = table('stsc')
    const stco = table('stco')
    const co64 = table('co64')
    if (!mdhd || !stsd || !stsz || !stsc || !(stco || co64)) continue
    // An iPhone can keep a second sound track (spatial audio); the plain AAC one is the one to read.
    if (str(d, stsd.from + 12) !== 'mp4a') continue
    const cfg = aacConfig(d, stsd.from + 8, stsd.to)
    if (!cfg || cfg.object < 1 || cfg.object > 4) continue

    // Where every packet of sound is in the file.
    const count = d.getUint32(stsz.from + 8)
    const fixed = d.getUint32(stsz.from + 4)
    const sizeOf = (i: number) => fixed || d.getUint32(stsz.from + 12 + i * 4)
    const chunks = d.getUint32((stco ?? co64)!.from + 4)
    const chunkAt = (i: number) => (stco ? d.getUint32(stco.from + 8 + i * 4) : d.getUint32(co64!.from + 8 + i * 8) * 2 ** 32 + d.getUint32(co64!.from + 12 + i * 8))
    const runs = d.getUint32(stsc.from + 4)
    const at = new Float64Array(count)
    let n = 0
    for (let r = 0, c = 0; r < runs && n < count; r++) {
      const per = d.getUint32(stsc.from + 12 + r * 12)
      const last = r + 1 < runs ? d.getUint32(stsc.from + 8 + (r + 1) * 12) - 1 : chunks
      for (; c < last && n < count; c++) {
        let pos = chunkAt(c)
        for (let k = 0; k < per && n < count; k++) {
          at[n] = pos
          pos += sizeOf(n)
          n++
        }
      }
    }
    if (!n) continue
    n = Math.min(n, Math.ceil((maxSeconds * RATES[cfg.rateIndex]) / AAC_FRAME))

    // Each packet with the small header (ADTS) that makes a plain AAC file of them.
    let total = 0
    for (let i = 0; i < n; i++) total += sizeOf(i) + 7
    const aac = new Uint8Array(total)
    let out = 0
    for (let i = 0; i < n; ) {
      let j = i
      let end = at[i] + sizeOf(i)
      while (j + 1 < n && at[j + 1] >= end && at[j + 1] - end < READ_GAP && end - at[i] < 8 * 1024 * 1024) {
        j++
        end = at[j] + sizeOf(j)
      }
      const part = await file.read(at[i], end)
      for (; i <= j; i++) {
        const size = sizeOf(i)
        const start = at[i] - (end - part.byteLength)
        if (start < 0 || start + size > part.byteLength) return null
        const len = size + 7
        aac[out] = 0xff
        aac[out + 1] = 0xf1
        aac[out + 2] = ((cfg.object - 1) << 6) | (cfg.rateIndex << 2) | (cfg.channels >> 2)
        aac[out + 3] = ((cfg.channels & 3) << 6) | (len >> 11)
        aac[out + 4] = (len >> 3) & 0xff
        aac[out + 5] = ((len & 7) << 5) | 0x1f
        aac[out + 6] = 0xfc
        aac.set(part.subarray(start, start + size), out + 7)
        out += len
      }
    }

    // The edit list says how much sound comes before the video's own start (the encoder's run-up), or
    // how long the video runs before its sound.
    const scale = d.getUint32(mdhd.from + (d.getUint8(mdhd.from) === 1 ? 20 : 12)) || RATES[cfg.rateIndex]
    let lead = RUN_UP / RATES[cfg.rateIndex]
    const elst = inside(d, inside(d, trak, 'edts'), 'elst')
    if (elst) {
      const wide = d.getUint8(elst.from) === 1
      const entries = d.getUint32(elst.from + 4)
      lead = 0
      for (let i = 0; i < entries; i++) {
        const e = elst.from + 8 + i * (wide ? 20 : 12)
        const length = wide ? d.getUint32(e) * 2 ** 32 + d.getUint32(e + 4) : d.getUint32(e)
        const media = wide ? d.getInt32(e + 8) * 2 ** 32 + d.getUint32(e + 12) : d.getInt32(e + 4)
        if (media < 0) lead -= movieScale ? length / movieScale : 0
        else {
          lead += media / scale
          break
        }
      }
    }
    return { aac: out === total ? aac : aac.slice(0, out), lead, rate: RATES[cfg.rateIndex] }
  }
  return null
}

/** How long that many AAC packets last, in seconds. */
export function aacSeconds(aac: Uint8Array): number {
  let packets = 0
  let rate = 0
  for (let i = 0; i + 7 <= aac.length; ) {
    rate = RATES[(aac[i + 2] >> 2) & 15] ?? 0
    const len = ((aac[i + 3] & 3) << 11) | (aac[i + 4] << 3) | (aac[i + 5] >> 5)
    if (len < 7) break
    packets++
    i += len
  }
  return rate ? (packets * AAC_FRAME) / rate : 0
}
