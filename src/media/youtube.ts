/**
 * YouTube through the IFrame Player API only, embedded from youtube-nocookie.com, playing inline.
 * The player sits in its own box (at least 200 × 200, sized by CSS) with nothing over it and no CSS
 * transforms on it or around it. A video that won't embed reports its error so the screen can show
 * "Open in YouTube" in its place. Version 1.3: a player that didn't load says whether the iPad is
 * offline or YouTube's player simply didn't load (its script, or the player within READY_TIMEOUT_MS),
 * and can try again. Version 1.19: an ad is never taken for the song (see SongClock), and a video that has
 * never played isn't sent anywhere until it is played: YouTube starts playing when it is told to jump.
 */
import { trackYouTube, videoStarting } from './now-playing'
import { SongClock } from '../model/song-clock'
import type { Player } from './player'
import { YT_API, YT_HOST, errorKind, loadFailure, nearestRate, playerVars, type ErrorKind, type LoadFailure } from './youtube-util'

interface YTPlayer {
  playVideo(): void
  pauseVideo(): void
  seekTo(s: number, allowSeekAhead: boolean): void
  getCurrentTime(): number
  getDuration(): number
  setPlaybackRate(r: number): void
  getPlaybackRate(): number
  getAvailablePlaybackRates(): number[]
  mute(): void
  unMute(): void
  destroy(): void
}

interface YTNamespace {
  Player: new (el: HTMLElement, opts: Record<string, unknown>) => YTPlayer
}

declare global {
  interface Window {
    YT?: YTNamespace
    onYouTubeIframeAPIReady?: () => void
  }
}

let api: Promise<YTNamespace> | null = null

/** Load the IFrame Player API once. Rejects when it can't load (offline, or blocked); a later call tries again. */
export function loadYouTubeApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  if (!api) {
    api = new Promise<YTNamespace>((resolve, reject) => {
      const prev = window.onYouTubeIframeAPIReady
      window.onYouTubeIframeAPIReady = () => {
        prev?.()
        if (window.YT?.Player) resolve(window.YT)
      }
      const s = document.createElement('script')
      s.src = YT_API
      s.async = true
      s.onerror = () => {
        api = null
        s.remove()
        reject(new Error('offline'))
      }
      document.head.append(s)
      window.setTimeout(() => {
        if (!window.YT?.Player) {
          api = null
          reject(new Error('timeout'))
        }
      }, 20_000)
    })
  }
  return api
}

export interface YouTubeOptions {
  /** The video can't play here (blocked, missing, offline, not loaded…). The player has been removed. */
  onError?: (kind: ErrorKind | LoadFailure) => void
  /** Start here (seconds) the first time it plays. */
  start?: number
  /** YouTube is showing an ad (true), or it is over (false). */
  onAd?: (on: boolean) => void
}

/** How often YouTube's clock is looked at while the song hasn't started, to tell an ad (ms). */
const WATCH_MS = 200
/** An ad whose clock has stood still this long was paused with YouTube's own button (ms). */
const STILL_MS = 1500

/** How long YouTube's player gets to be ready before she is told it didn't load (version 1.3). */
export const READY_TIMEOUT_MS = 20_000

/** A YouTube player that can try again after it didn't load. */
export interface YouTubePlayer extends Player {
  /** Load it again (after an error); a player that is fine is left alone. */
  retry(): void
}

export function youTubePlayer(container: HTMLElement, videoId: string, opts: YouTubeOptions = {}): YouTubePlayer {
  const frame = document.createElement('div')
  frame.className = 'yt-frame'
  let yt: YTPlayer | null = null
  let state = -1
  let clock = new SongClock(opts.start ?? 0)
  /** It has been told to play, or has played by its own button; before that a jump is kept for later. */
  let touched = false
  let sendTo: number | null = null
  let adOn = false
  let watching = 0
  /** She paused it, and where YouTube's clock was when it last moved. */
  let stopped = false
  let raw = 0
  let movedAt = 0
  let ended: (() => void) | null = null
  let gone = false
  let failed = false
  let wantedRate = 1
  let readyTimer = 0
  let ready: Promise<void> = Promise.resolve()

  const fail = (kind: ErrorKind | LoadFailure) => {
    if (failed || gone) return
    failed = true
    window.clearTimeout(readyTimer)
    unwatch()
    try {
      yt?.destroy()
    } catch {
      /* already gone */
    }
    yt = null
    state = -1
    clock = new SongClock(sendTo ?? opts.start ?? 0)
    tellAd()
    frame.remove()
    opts.onError?.(kind)
  }

  /** Tell the screen when an ad comes on and when it is over. */
  const tellAd = () => {
    if (clock.ad === adOn) return
    adOn = clock.ad
    opts.onAd?.(adOn)
  }
  const unwatch = () => {
    window.clearInterval(watching)
    watching = 0
  }
  /** Where the song is now. */
  const look = (): number => {
    let t = 0
    call((p) => {
      const now = p.getCurrentTime() || 0
      if (now !== raw) movedAt = performance.now()
      raw = now
      t = clock.read(raw)
    })
    return t
  }
  const watch = () => {
    if (!watching)
      watching = window.setInterval(() => {
        look()
        tellAd()
      }, WATCH_MS)
  }
  /** Send the player there now; from its first play on. */
  const send = (to: number) => {
    sendTo = null
    call((p) => p.seekTo(to, true))
  }

  /** Put the player in its box and load it (again, after Try again). */
  const load = () => {
    failed = false
    state = -1
    clock = new SongClock(sendTo ?? opts.start ?? 0)
    tellAd()
    touched = false
    const host = document.createElement('div')
    host.className = 'yt-host'
    frame.replaceChildren(host)
    container.append(frame)
    ready = new Promise<void>((resolve, reject) => {
      loadYouTubeApi().then(
        (YT) => {
          if (gone) return reject(new Error('gone'))
          // Online with the script, but the player itself may still never load (a filter, say). A
          // player kept hidden for now (Showtime's stand-in) gets its time once it is on screen.
          const check = () => {
            if (frame.isConnected && frame.getClientRects().length === 0) {
              readyTimer = window.setTimeout(check, READY_TIMEOUT_MS)
              return
            }
            fail(loadFailure(navigator.onLine))
            reject(new Error('not ready'))
          }
          readyTimer = window.setTimeout(check, READY_TIMEOUT_MS)
          yt = new YT.Player(host, {
            host: YT_HOST,
            videoId,
            width: '100%',
            height: '100%',
            playerVars: opts.start ? { ...playerVars(window.location.origin), start: Math.floor(opts.start) } : playerVars(window.location.origin),
            events: {
              onReady: () => {
                window.clearTimeout(readyTimer)
                resolve()
              },
              onStateChange: (e: { data: number }) => {
                state = e.data
                call((p) => clock.to(state, p.getCurrentTime() || 0))
                // While it plays too: an ad can come in the middle, and the song waits where it was.
                if (state === -1 || state === 1 || state === 3) watch()
                else unwatch()
                tellAd()
                if (e.data === 1 || e.data === 3) {
                  touched = true
                  // Started with YouTube's own button before the app had sent it anywhere: it goes there now.
                  if (sendTo != null) send(sendTo)
                  videoStarting()
                }
                if (e.data === 0) ended?.()
              },
              onError: (e: { data: number }) => {
                fail(errorKind(e.data))
                reject(new Error(`youtube ${e.data}`))
              },
            },
          })
        },
        () => {
          fail(loadFailure(navigator.onLine))
          reject(new Error('not loaded'))
        },
      )
    })
    ready.catch(() => undefined)
  }
  load()

  const call = (fn: (p: YTPlayer) => void) => {
    if (yt && !failed) {
      try {
        fn(yt)
      } catch (err) {
        console.warn('[solostudio] youtube call failed', err)
      }
    }
  }

  const player: YouTubePlayer = {
    kind: 'youtube',
    get ready() {
      return ready
    },
    play: () =>
      call((p) => {
        videoStarting()
        touched = true
        stopped = false
        movedAt = performance.now()
        if (sendTo != null) send(sendTo)
        watch()
        p.playVideo()
      }),
    pause: () => {
      stopped = true
      call((p) => p.pauseVideo())
      // The player reports the pause a moment later; it is not playing from now on.
      if (state === 1 || state === 3) state = 2
    },
    seek: (t) => {
      const to = Math.max(0, t)
      clock.seek(to)
      if (touched) send(to)
      else sendTo = to
    },
    time: look,
    ad: () => (!clock.ad || gone ? null : stopped || performance.now() - movedAt > STILL_MS ? 'paused' : 'on'),
    setRate: (r) => {
      let used = r
      call((p) => {
        used = nearestRate(r, p.getAvailablePlaybackRates?.() ?? [])
        p.setPlaybackRate(used)
      })
      wantedRate = used
      return used
    },
    rate: () => {
      let r = wantedRate
      call((p) => (r = p.getPlaybackRate() || wantedRate))
      return r
    },
    duration: () => {
      let d: number | null = null
      call((p) => (d = p.getDuration() || null))
      return d
    },
    playing: () => state === 1 || state === 3,
    setMuted: (on) => call((p) => (on ? p.mute() : p.unMute())),
    get onEnded() {
      return ended
    },
    set onEnded(fn) {
      ended = fn
    },
    retry: () => {
      if (gone || !failed) return
      load()
    },
    destroy: () => {
      gone = true
      state = -1
      unwatch()
      window.clearTimeout(readyTimer)
      call((p) => p.destroy())
      yt = null
      frame.remove()
    },
  }
  return trackYouTube(player) as YouTubePlayer
}
