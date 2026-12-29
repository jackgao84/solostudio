/**
 * YouTube's player as it really behaves, watched on the live site (2026-12-30), on top of helpers' stand-in:
 *  - told to jump before it has ever played, it starts to play;
 *  - the first play takes a moment to load, and may show an ad first. For the whole ad it says "not started"
 *    while its clock runs from 0 with the ad's own time. Play and Pause work on the ad; a jump waits for the song.
 *  - then it says "loading", "playing", at the place in the song it was sent to.
 * Nothing here is an ad: only the clock and what the player says.
 */
import type { Page } from '@playwright/test'
import { YT_API_STUB } from './helpers'

export interface Ads {
  /** How many have started. */
  shown: number
  on: boolean
  paused: boolean
  /** Where in the ad it is (seconds). */
  at: number
  /** The song or an ad has made a sound. */
  started: boolean
}

const REAL = `
  ;(() => {
    const Stub = window.YT.Player
    const ads = (window.__ads = { shown: 0, on: false, paused: false, at: 0, started: false, skip: () => {} })
    window.YT.Player = function (el, o) {
      const p = new Stub(el, o)
      const real = { play: p.playVideo, pause: p.pauseVideo, seek: p.seekTo, time: p.getCurrentTime }
      let fresh = true
      let loading = 0
      let ad = null
      const say = (data) => setTimeout(() => o.events && o.events.onStateChange && o.events.onStateChange({ target: p, data }), 0)
      const adTime = () => (ad.playing ? ad.pos + (performance.now() - ad.since) / 1000 : ad.pos)
      const over = () => {
        clearInterval(ad.timer)
        ad = null
        ads.on = false
        say(3)
        real.play()
      }
      const first = () => {
        fresh = false
        say(-1)
        say(3)
        say(-1)
        loading = setTimeout(() => {
          loading = 0
          ads.started = true
          if (!window.__adSeconds) return real.play()
          ads.shown++
          ads.on = true
          ad = { pos: 0, since: performance.now(), playing: true, timer: 0 }
          ad.timer = setInterval(() => {
            ads.at = adTime()
            if (ads.at >= window.__adSeconds) over()
          }, 50)
          ads.skip = () => ad && over()
        }, 400)
      }
      p.playVideo = () => {
        if (ad) {
          if (!ad.playing) Object.assign(ad, { since: performance.now(), playing: true })
          ads.paused = false
        } else if (fresh) first()
        else if (!loading) real.play()
      }
      p.pauseVideo = () => {
        if (ad) {
          Object.assign(ad, { pos: adTime(), playing: false })
          ads.paused = true
        } else if (loading) {
          clearTimeout(loading)
          loading = 0
          fresh = true
        } else real.pause()
      }
      p.seekTo = (s, ahead) => {
        real.seek(s, ahead)
        if (fresh) first()
      }
      p.getCurrentTime = () => (ad ? adTime() : real.time())
      return p
    }
  })()
`

/** From here on YouTube behaves like the real one; `adSeconds` is how long the ad before each video is (0: none). */
export async function realYouTube(page: Page, adSeconds: number): Promise<void> {
  await page.addInitScript((s) => ((window as unknown as { __adSeconds: number }).__adSeconds = s), adSeconds)
  const mark = "  if (typeof window.onYouTubeIframeAPIReady === 'function')"
  if (!YT_API_STUB.includes(mark)) throw new Error('the stand-in has changed')
  await page.route('https://www.youtube.com/iframe_api', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: YT_API_STUB.replace(mark, `${REAL}\n${mark}`) }))
}

export const ads = (page: Page): Promise<Ads> =>
  page.evaluate(() => {
    const { shown, on, paused, at, started } = (window as unknown as { __ads?: Ads }).__ads ?? { shown: 0, on: false, paused: false, at: 0, started: false }
    return { shown, on, paused, at, started }
  })

/** She taps Skip on the ad: the song is next. */
export const skipAd = (page: Page): Promise<void> => page.evaluate(() => (window as unknown as { __ads: { skip(): void } }).__ads.skip())
