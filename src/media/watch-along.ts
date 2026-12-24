/**
 * Watching along (version 1.15): while two videos play in time, the app looks at both, as often as this
 * iPad can and at most ten times a second, and remembers where the bodies were. It costs no waiting, a
 * second time through fills in what the first one missed, and it never holds up the playing: a picture
 * there is no time for is simply let go. An iPad too slow for it is left in peace.
 */
import type { Look, Track } from '../model/moments'
import type { BodyTracker } from './body-tracker'

/** At most this many looks at a second of video. */
const EACH_S = 10
/**
 * Usually slower than this to answer (ms, at full speed; at half speed there is twice the time): too few looks
 * to find anything, and a warm iPad for nothing. Over so many answers, about four seconds of it: every iPad
 * is busy for a moment now and then.
 */
const SLOW_MS = 200
const ANSWERS = 40

export interface WatchAlong {
  tracks(): { demo: Track; mine: Track }
  stop(): void
}

/** `onEnd`: it stopped by itself, because the tracker is gone or this iPad can't keep up. */
export function watchAlong(tracker: BodyTracker, demo: HTMLVideoElement, mine: HTMLVideoElement, onEnd: (why: 'gone' | 'busy') => void): WatchAlong {
  let stopped = false
  const took: number[] = []
  const end = (why: 'gone' | 'busy') => {
    if (stopped) return
    stop()
    onEnd(why)
  }
  const watch = (v: HTMLVideoElement) => {
    const looks = new Map<number, Look>()
    let busy = false
    let call = 0
    const onPicture = (_: number, { mediaTime: t }: VideoFrameCallbackMetadata) => {
      if (stopped) return
      call = v.requestVideoFrameCallback(onPicture)
      const slot = Math.round(t * EACH_S)
      if (busy || v.paused || looks.get(slot)?.again) return
      busy = true
      const asked = performance.now()
      tracker.look(v).then(
        (s) => {
          busy = false
          if (!s) return
          looks.set(slot, { t, ...s })
          took.push((performance.now() - asked) * v.playbackRate)
          if (took.length < ANSWERS) return
          if ([...took].sort((a, b) => a - b)[took.length >> 1] > SLOW_MS) end('busy')
          took.shift()
        },
        () => end('gone'),
      )
    }
    call = v.requestVideoFrameCallback(onPicture)
    return {
      stop: () => v.cancelVideoFrameCallback(call),
      track: (): Track => ({ w: v.videoWidth || 1, h: v.videoHeight || 1, looks: [...looks.values()].sort((a, b) => a.t - b.t) }),
    }
  }
  const videos = [watch(demo), watch(mine)]
  function stop(): void {
    stopped = true
    for (const v of videos) v.stop()
  }
  return { tracks: () => ({ demo: videos[0].track(), mine: videos[1].track() }), stop }
}
