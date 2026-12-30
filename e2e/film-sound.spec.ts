/**
 * Version 1.20: the sound of her videos. The camera is asked for sound without the iPad's phone-call processing, which
 * cuts holes in singing and music; and with it off the iPad may give sound for one ear only, so both sides are
 * recorded alike. Made-up camera and sound: see below. It records, so GitHub runs it on the Mac.
 */
import type { Page } from '@playwright/test'
import { KID_COPY } from '../src/content/kid'
import { expect, holdGate, loadTrack, seedSave, setUpSave, tap, test } from './helpers'

/** The camera stand-in, with a hum that is in the left ear only. */
async function withSound(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const camera = MediaDevices.prototype.getUserMedia
    const w = window as unknown as { __asked: unknown[]; __sound: MediaStreamTrack[] }
    w.__asked = []
    w.__sound = []
    MediaDevices.prototype.getUserMedia = async function (this: MediaDevices, asked?: MediaStreamConstraints) {
      const stream = await camera.call(this, asked)
      if (!asked?.video || !asked.audio) return stream
      w.__asked.push(asked.audio)
      const c = new AudioContext()
      await c.resume()
      const hum = c.createOscillator()
      hum.frequency.value = 330
      const left = c.createChannelMerger(2)
      hum.connect(left, 0, 0)
      const out = c.createMediaStreamDestination()
      left.connect(out)
      hum.start()
      const track = out.stream.getAudioTracks()[0]
      w.__sound.push(track)
      stream.addTrack(track)
      return stream
    }
  })
}
const RAW = { echoCancellation: false, channelCount: 1 }

/** How loud the newest clip is in each ear, away from its ends. */
const ears = (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok, no) => {
      const r = indexedDB.open('solostudio:media')
      r.onsuccess = () => ok(r.result)
      r.onerror = () => no(r.error)
    })
    const all = <T,>(store: string) =>
      new Promise<T[]>((ok, no) => {
        const r = db.transaction(store).objectStore(store).getAll()
        r.onsuccess = () => ok(r.result as T[])
        r.onerror = () => no(r.error)
      })
    const clip = (await all<{ id: string; kind: string; createdAt: number }>('meta')).filter((m) => m.kind === 'clip').sort((a, b) => b.createdAt - a.createdAt)[0]
    const bytes = (await all<{ id: string; blob?: Blob; buffer?: ArrayBuffer }>('media')).find((m) => m.id === clip.id)!
    db.close()
    const sound = await new AudioContext().decodeAudioData(bytes.buffer ? bytes.buffer.slice(0) : await bytes.blob!.arrayBuffer())
    return Array.from({ length: sound.numberOfChannels }, (_, i) => {
      const x = sound.getChannelData(i).subarray(Math.round(sound.length * 0.3), Math.round(sound.length * 0.7))
      return Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length)
    })
  })

test('a clip is recorded without phone-call processing, and is heard in both ears', async ({ page }) => {
  test.setTimeout(120_000)
  await withSound(page)
  await seedSave(page, setUpSave())
  await page.goto('./#/today')
  await holdGate(page)
  await loadTrack(page, 20)
  await page.goto('./#/record/sec-1')
  await tap(page.getByRole('button', { name: 'Start camera' }))
  await expect(page.locator('video.camera-preview')).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { __asked: unknown[] }).__asked)).toEqual([RAW])
  await tap(page.getByRole('button', { name: 'Record', exact: true }))
  await expect(page.locator('.rec-dot')).toBeVisible()
  await page.waitForTimeout(3000)
  await tap(page.getByRole('button', { name: 'Stop' }))
  await expect(page.locator('[data-view="review"]')).toBeVisible()
  const heard = await ears(page)
  for (const e of heard) expect(e).toBeGreaterThan(0.05)
  expect(Math.max(...heard) / Math.min(...heard)).toBeLessThan(1.1)
  // Leaving lets the camera's sound go too.
  await tap(page.getByRole('button', { name: 'Today' }))
  await expect.poll(() => page.evaluate(() => (window as unknown as { __sound: MediaStreamTrack[] }).__sound.map((t) => t.readyState))).toEqual(['ended'])
})

test('filming a run-through asks for the same sound', async ({ page }) => {
  test.setTimeout(90_000)
  await withSound(page)
  const d = setUpSave()
  d.tour.seen = true
  d.showtime = { breaths: 1, walkOnSeconds: 3 }
  d.sound.audience = false
  await seedSave(page, d)
  await page.goto('./#/today')
  await holdGate(page)
  await loadTrack(page, 6)
  await page.goto('./#/showtime')
  await tap(page.getByRole('switch', { name: KID_COPY.showtime.film }))
  await tap(page.getByRole('button', { name: 'Start', exact: true }))
  await expect.poll(() => page.evaluate(() => (window as unknown as { __asked: unknown[] }).__asked)).toEqual([RAW])
})
