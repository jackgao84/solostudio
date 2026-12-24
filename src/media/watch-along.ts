/**
 * Watching along (version 1.15): while two videos play in time, the app looks at both, as often as this
 * iPad can and at most ten times a second, and remembers where the bodies were. It costs no waiting, a
 * second time through fills in what the first one missed, and it never holds up the playing: a picture
 * there is no time for is simply let go.
 */
import type { Look, Track } from '../model/moments'
import type { BodyTracker } from './body-tracker'

/** At most this many looks at a second of video. */
const EACH_S = 10

export interface WatchAlong {
  tracks(): { demo: Track; mine: Track }
  /** Where in the demo it has looked, from the first to the last (its own seconds); null before it has. */
  seen(): { from: number; to: number } | null
  stop(): void
}

export function watchAlong(tracker: BodyTracker, demo: HTMLVideoElement, mine: HTMLVideoElement, onGone: () => void): WatchAlong {
  let stopped = false
  const stop = () => {
    if (stopped) return
    stopped = true
    for (const v of videos) v.end()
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
      tracker.look(v).then(
        (s) => {
          busy = false
          if (s) looks.set(slot, { t, ...s })
        },
        () => {
          if (stopped) return
          stop()
          onGone()
        },
      )
    }
    call = v.requestVideoFrameCallback(onPicture)
    return {
      looks,
      end: () => v.cancelVideoFrameCallback(call),
      track: (): Track => ({ w: v.videoWidth || 1, h: v.videoHeight || 1, looks: [...looks.values()].sort((a, b) => a.t - b.t) }),
    }
  }
  const videos = [watch(demo), watch(mine)]
  return {
    tracks: () => ({ demo: videos[0].track(), mine: videos[1].track() }),
    seen: () => {
      const { looks } = videos[0].track()
      return looks.length ? { from: looks[0].t, to: looks[looks.length - 1].t } : null
    },
    stop,
  }
}
