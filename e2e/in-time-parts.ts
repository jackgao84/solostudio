/** What the checks of her video in time with the demo (version 1.14) share: in-time and in-time-filming. */
import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { wavFile, madeUpMusic } from '../tests/fixtures/made-up-music'
import type { MediaMeta } from '../src/storage/media'
import type { Reference, SaveData } from '../src/storage/schema'
import { expect, expectRoute, openMore, readMedia, setUpSave, tap, typeInto } from './helpers'

export const video = (name: string) => ({ name, mimeType: 'video/quicktime', buffer: readFileSync(new URL(`../tests/fixtures/${name}`, import.meta.url)) })
/** Videos can be slow to load while many checks run side by side. */
export const LOADS = 30_000
export const dance = (role: Reference['role'] = 'added'): Reference => ({ id: 'ref-dance', role, label: 'Dance practice', kind: 'youtube', youtubeId: 'abcdefghijk', mediaId: null, fileName: '', synced: true, alreadyMirrored: false, mirror: false })
/** Where the two test videos are in the song: the demo's music starts 2.5 seconds in; hers is from 8 to 20. */
export const DEMO_AT = -2.5
export const HERS_AT = 8

/** Verse 1 is 0 to 10 seconds of the made-up song, the Chorus 10 to 20, the Dance Break the rest. */
export function songSave(change: (d: SaveData) => void = () => undefined): SaveData {
  const d = setUpSave()
  d.sections.forEach((s, i) => {
    s.track = { start: i * 10, end: Math.min(24, (i + 1) * 10) }
    s.refs = {}
  })
  // Only what a check adds itself is there to watch with.
  d.refs = d.refs.filter((r) => !['performance', 'mirrored', 'original', 'slow'].includes(r.role))
  change(d)
  return d
}

export async function addTrack(page: Page): Promise<void> {
  await tap(page.getByRole('button', { name: 'Her track' }))
  await page.locator('input[type="file"][name="track"]').setInputFiles({ name: 'practice-track.wav', mimeType: 'audio/wav', buffer: Buffer.from(wavFile(madeUpMusic(24))) })
  await expect(page.locator('.track-file')).toContainText('practice-track.wav')
  await tap(page.getByRole('button', { name: 'Done' }))
  await expectRoute(page, '/grownups')
}

export async function addDemo(page: Page): Promise<void> {
  await tap(page.getByRole('button', { name: 'Videos' }))
  await typeInto(page.locator('input[name="localLabel"]'), 'Teacher demo')
  await page.locator('input[type="file"][name="localVideo"]').setInputFiles(video('demo.mov'))
  await expect(page.locator('.ref-row[data-kind="local"]')).toHaveCount(1)
}

/** Film the section on the screen for `ms`, to the review with her clip beside the reference. */
export async function film(page: Page, ms: number): Promise<void> {
  await tap(page.getByRole('button', { name: 'Start camera' }))
  await tap(page.getByRole('button', { name: 'Record', exact: true }))
  await expect(page.locator('.rec-dot')).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(ms)
  await tap(page.getByRole('button', { name: 'Stop' }))
  await expect(page.locator('video.clip-player')).toBeVisible()
}

export async function toClips(page: Page): Promise<void> {
  await page.goto('./#/today')
  await openMore(page)
  await tap(page.getByRole('button', { name: 'My clips' }))
  await expectRoute(page, '/clips')
}

export const addMine = (page: Page) => page.locator('input[type="file"][name="myVideo"]').setInputFiles(video('practice.mov'))
export const clipsOnIpad = async (page: Page) => ((await readMedia(page)) as unknown as MediaMeta[]).filter((m) => m.kind === 'clip')

/** The two videos on the page: where each is in the song, by where it was made to be, and how they play. */
export const both = (page: Page) =>
  page.evaluate(
    ([demoAt, hersAt]) => {
      const d = document.querySelector<HTMLVideoElement>('.demo-pane video')
      const m = document.querySelector<HTMLVideoElement>('.my-pane video')
      return { demo: d ? d.currentTime + demoAt : null, mine: m ? m.currentTime + hersAt : null, demoPlaying: !!d && !d.paused, minePlaying: !!m && !m.paused, demoRate: d?.playbackRate, mineRate: m?.playbackRate, demoMuted: d?.muted, mineMuted: m?.muted, flipped: m ? getComputedStyle(m).transform !== 'none' : null }
    },
    [DEMO_AT, HERS_AT] as const,
  )
export const apart = async (page: Page) => {
  const b = await both(page)
  return b.minePlaying && b.demoPlaying ? Math.abs(b.mine! - b.demo!) : 9
}

/** Version 1.15: to half speed or back to full, by the buttons. */
export async function speedTo(page: Page, percent: 50 | 100): Promise<void> {
  const speed = page.locator('.speed')
  for (let i = 0; i < 10 && !(await speed.innerText()).startsWith(`${percent}%`); i++) await tap(page.getByRole('button', { name: percent === 50 ? 'Slower' : 'Faster', exact: true }))
  await expect(speed).toHaveText(`${percent}% speed`)
}
/** Version 1.15: what the app made of it, as it keeps it with her video. */
const cameOfIt = async (page: Page) => {
  const all = (await clipsOnIpad(page)).flatMap((c) => Object.values(c.moments ?? {}))
  return all.sort((a, b) => b.when - a.when)[0]
}
/**
 * Version 1.15: until there is a moment to watch again. At half speed, where the app has twice the time for each
 * look. It rightly gives up on a machine that is too slow (tests/unit/watch-along.test.ts): then the page is opened
 * again, twice at most, as whether this machine keeps up just now is not what these checks are about. Any other
 * answer gets one more time through, which fills in what the first one missed, and then fails, by name.
 */
export async function untilMoment(page: Page, reopen: () => Promise<unknown> = () => page.reload()): Promise<void> {
  const arms = page.locator('.moment[data-part="arms"]')
  await expect(page.locator('.moments'), 'nothing before they have played').toBeHidden()
  const before = (await cameOfIt(page))?.why
  const said: string[] = before === 'busy' ? [before] : []
  let [opened, through] = [1, 0]
  while (!(await arms.isVisible())) {
    if (said.at(-1) === 'busy') {
      if (++opened > 3) break
      await reopen()
      through = 0
    }
    if (++through > 2) break
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled({ timeout: LOADS })
    await speedTo(page, 50)
    await playThrough(page)
    await arms.waitFor({ timeout: 5_000 }).catch(() => undefined)
    said.push((await cameOfIt(page))?.why ?? 'no answer')
  }
  await expect(arms, `what came of it: ${said.join(', ')}`).toBeVisible()
  // Passed, but not at once: whoever reads the results should know.
  if (said.length > 1) console.log(`a moment came after: ${said.join(', ')}`)
  await speedTo(page, 100)
}
/** Both videos from the start of her part to its end. */
export async function playThrough(page: Page): Promise<void> {
  const play = page.getByRole('button', { name: 'Play', exact: true })
  await expect(play).toBeEnabled({ timeout: LOADS })
  await tap(play)
  // By the button: hers alone may stop for a moment, to let the other catch up.
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
  await expect(play).toBeVisible({ timeout: 60_000 })
}
