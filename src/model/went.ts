/**
 * Where the song was at each moment of a recording (version 1.20): noted while it plays, and read when she hears
 * herself, so the words follow her voice, at any speed, and also where a video had to wait.
 */

/** Often enough for a word (seconds), and enough of them for ten minutes. */
const EVERY = 0.2
const MOST = 3000

export class Went {
  private at: number[] = []
  private song: number[] = []

  /** At `at` seconds into the recording the song was at `song`. */
  add(at: number, song: number): void {
    const n = this.at.length
    // The last one is always the newest; the one before it stays only when enough time has gone by.
    if (n > 1 && at - this.at[n - 2] < EVERY) {
      this.at[n - 1] = at
      this.song[n - 1] = song
    } else if (n < MOST) {
      this.at.push(at)
      this.song.push(song)
    }
  }

  get size(): number {
    return this.at.length
  }

  /** Where the song was then. After the last look it goes on as fast as it went. */
  when(at: number): number {
    const n = this.at.length
    if (!n) return at
    let i = 0
    let j = n - 1
    while (j - i > 1) {
      const m = (i + j) >> 1
      if (this.at[m] <= at) i = m
      else j = m
    }
    const long = this.at[j] - this.at[i]
    if (long <= 0) return this.song[j]
    if (at < this.at[0]) return this.song[0] - (this.at[0] - at)
    // Past the end the last bit may be too short to tell its speed: at least a second of it.
    if (at > this.at[n - 1]) {
      let k = n - 1
      while (k > 0 && this.at[n - 1] - this.at[k] < 1) k--
      const speed = (this.song[n - 1] - this.song[k]) / (this.at[n - 1] - this.at[k])
      return this.song[n - 1] + (at - this.at[n - 1]) * speed
    }
    return this.song[i] + ((at - this.at[i]) / long) * (this.song[j] - this.song[i])
  }
}
