/**
 * What YouTube's clock says about the song (version 1.19). While YouTube shows an ad its player says "not
 * started", but its clock runs with the ad's own time: taken for the song, that lit up words, counted, and at
 * the end of her part paused the ad for good (seen on the live site, 2026-12-29). So until the player says
 * otherwise the song stands where it was sent, and a clock that runs meanwhile means an ad is on.
 */
const NOT_STARTED = -1
/** This much of an ad has gone by before it is called one (seconds). */
const SURE = 0.3
/** A bigger step than this is a jump, not playing. */
const STEP = 1.5

export class SongClock {
  /** An ad is on, playing or paused. */
  ad = false
  private state = NOT_STARTED
  private last: number | null = null
  private ran = 0
  private steps = 0

  /** `at`: where in the song it is, or will start. */
  constructor(private at = 0) {}

  /** The song is sent to `t`. */
  seek(t: number): void {
    this.at = t
  }

  /** The player says it is in this state now, with its clock at `raw`. */
  to(state: number, raw: number): void {
    this.state = state
    if (state === NOT_STARTED) return
    this.ad = false
    this.last = null
    this.ran = 0
    this.steps = 0
    this.at = raw
  }

  /** The moment of the song for what YouTube's clock says now. */
  read(raw: number): number {
    if (this.state !== NOT_STARTED) return (this.at = raw)
    const step = raw - (this.last ?? raw)
    this.last = raw
    if (step > 0 && step < STEP) {
      this.ran += step
      this.steps++
    }
    // One step on its own may be the player finding its place near the start of the video.
    if (this.ran > SURE && this.steps > 1) this.ad = true
    return this.at
  }
}
