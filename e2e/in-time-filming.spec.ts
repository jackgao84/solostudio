/**
 * A section she films in the app, in time with the demo (version 1.14). Apart from in-time.spec.ts
 * because these two record: on GitHub they run on the Mac, as Linux WebKit has no MediaRecorder.
 */
import { expect, holdGate, seedSave, tap, test } from './helpers'
import { LOADS, dance, songSave, addTrack, addDemo, film, toClips, clipsOnIpad, both } from './in-time-parts'

test('a section she films in the app plays in time with the demo, with nothing to match', async ({ page }) => {
  test.setTimeout(150_000)
  // Her track is made half a second slow to start, so the clip's place can't be right by luck.
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      return this.classList.contains('track-audio') ? new Promise<void>((r) => setTimeout(r, 500)).then(() => play.call(this)) : play.call(this)
    }
  })
  await seedSave(page, songSave((d) => (d.showtime.walkOnSeconds = 0)))
  await page.goto('./#/today')
  await holdGate(page)
  await addTrack(page)
  await addDemo(page)
  await expect(page.locator('.add-local .form-status')).toContainText('3 sections', { timeout: 30_000 })
  await page.goto('./#/record/sec-2')
  await film(page, 8000)
  const [clip] = await clipsOnIpad(page)
  // The Chorus starts at 10 seconds, and the music two seconds before it, half a second after the camera.
  expect(clip.lined).toMatchObject({ by: 'start', speed: 1 })
  expect(clip.added).toBeUndefined()
  expect(clip.lined!.at).toBeGreaterThan(6.8)
  expect(clip.lined!.at).toBeLessThan(7.6)
  const apartNow = () =>
    page.evaluate((at) => {
      const d = document.querySelector<HTMLVideoElement>('.ref-pane video')!
      const m = document.querySelector<HTMLVideoElement>('video.clip-player')!
      return d.paused || m.paused ? 9 : Math.abs(d.currentTime - 2.5 - (m.currentTime + at))
    }, clip.lined!.at)
  await tap(page.getByRole('button', { name: 'Play both' }))
  await expect.poll(apartNow, { timeout: 15_000, intervals: [100] }).toBeLessThan(0.12)
  // An iPad plays one video with sound at a time: hers is silent beside the demo, and heard again after.
  const muted = () => page.locator('video.clip-player').evaluate((v: HTMLVideoElement) => v.muted)
  expect(await muted()).toBe(true)
  await tap(page.getByRole('button', { name: 'Pause' }))
  await expect(page.getByRole('button', { name: 'Play both' })).toBeVisible()
  expect(await muted()).toBe(false)
  await toClips(page)
  await tap(page.locator('.clip-row').getByRole('button', { name: 'Watch in time' }))
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled({ timeout: LOADS })
  await expect(page.locator('.match-up')).toBeHidden()
  await expect(page.locator('.reflect'), 'she said what went well right after filming').toHaveCount(0)
})

test('a dance YouTube can’t play leaves her video to watch by itself, here and after filming', async ({ page }) => {
  test.setTimeout(150_000)
  await page.addInitScript(() => {
    ;(window as unknown as { __ytFakeErrors: Record<string, number> }).__ytFakeErrors = { abcdefghijk: 150 }
  })
  await seedSave(
    page,
    songSave((d) => {
      d.showtime.walkOnSeconds = 0
      d.refs.push(dance('performance'))
      d.sections[1].refs['ref-dance'] = { start: 12, end: 22 }
    }),
  )
  await page.goto('./#/today')
  await holdGate(page)
  await addTrack(page)
  await page.goto('./#/record/sec-2')
  await film(page, 2500)
  await tap(page.getByRole('button', { name: 'Play both' }))
  const clip = () => page.locator('video.clip-player').evaluate((v: HTMLVideoElement) => ({ t: v.currentTime, muted: v.muted }))
  await expect.poll(async () => (await clip()).t, { timeout: LOADS }).toBeGreaterThan(0.5)
  expect((await clip()).muted, 'nothing else is playing, so hers is heard').toBe(false)
  await toClips(page)
  await tap(page.locator('.clip-row').getByRole('button', { name: 'Watch in time' }))
  await expect(page.locator('.demo-pane .yt-error')).toBeVisible()
  await expect(page.locator('.match-up')).toHaveCount(0)
  await tap(page.getByRole('button', { name: 'Play', exact: true }))
  await expect.poll(async () => (await both(page)).minePlaying).toBe(true)
  expect((await both(page)).mineMuted).toBe(false)
})
