/** Her singing as it came in (version 1.16): blocks from the microphone, each with its time on the audio clock. */
export interface Piece {
  at: number
  samples: Float32Array
}

/** One recording from all its blocks. A block that never came is a silence of its own length, so nothing after it moves. */
export function joined(pieces: readonly Piece[], rate: number): Float32Array {
  if (!pieces.length) return new Float32Array(0)
  const place = (p: Piece) => Math.round((p.at - pieces[0].at) * rate)
  const last = pieces[pieces.length - 1]
  const out = new Float32Array(place(last) + last.samples.length)
  for (const p of pieces) {
    const at = place(p)
    if (at >= 0) out.set(p.samples.subarray(0, Math.max(0, out.length - at)), at)
  }
  return out
}
