/**
 * Moments to watch again (version 1.15), with the real body tracker and two made-up films of a drawn
 * dancer (tests/fixtures): the teacher's, and hers from 8 to 20 seconds of the song, smaller, filmed from
 * somewhere else, with her arms elsewhere from 13.3 to 15.6 seconds.
 *  - the app watches along while the two play, and has a button for that moment once they stop;
 *  - with the dance only on YouTube, the same beside another video of her own;
 *  - it fetches the tracker once, from its own address, and nothing about her goes anywhere;
 *  - whatever goes wrong with it, watching in time works as it did, and she is told nothing.
 * Runs on macOS on GitHub (TRACKER_SPECS): Linux WebKit may not run the tracker.
 */
import type { Page } from '@playwright/test'
import { BODY_DB, KEYS } from '../src/storage/keys'
import { checkScreen, expect, expectRoute, holdGate, seedSave, tap, test, typeInto } from './helpers'
import { addTrack, clipsOnIpad, dance, LOADS, playThrough, songSave, speedTo, toClips, untilMoment, video } from './in-time-parts'

/** Her arms are elsewhere here in the song. */
const ARMS = { from: 13.3, to: 15.6 }
const DEMO_AT = -2.5

const bodyFiles = (page: Page) => {
  const asked: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('/body/')) asked.push(new URL(r.url()).pathname.replace(/^.*\/body\//, '').replace(/-.*\./, '.'))
  })
  return asked
}
const addVideo = (page: Page, file: string) => page.locator('input[type="file"][name="myVideo"]').setInputFiles(video(file))
const videosOnPage = (page: Page) =>
  page.evaluate(() => {
    const [d, m] = ['.demo-pane video', '.my-pane video'].map((s) => document.querySelector<HTMLVideoElement>(s)!)
    return { demo: d.currentTime, playing: !d.paused && !m.paused, rate: d.playbackRate }
  })
async function withTeacher(page: Page): Promise<void> {
  await seedSave(page, songSave())
  await page.goto('./#/today')
  await holdGate(page)
  await addTrack(page)
  await tap(page.getByRole('button', { name: 'Videos' }))
  await typeInto(page.locator('input[name="localLabel"]'), 'Teacher demo')
  await page.locator('input[type="file"][name="localVideo"]').setInputFiles(video('dance-demo.mov'))
  await expect(page.locator('.add-local .form-status')).toContainText('3 sections', { timeout: 30_000 })
  await toClips(page)
  await addVideo(page, 'dance-mine.mov')
  await tap(page.locator('.clip-added').getByRole('button', { name: 'Watch in time' }))
  await expectRoute(page, /^\/compare\/clip-/)
}

/** What the grown-ups' Videos page says came of it. */
async function lastLook(page: Page): Promise<string> {
  await page.goto('./#/today')
  await holdGate(page)
  await tap(page.getByRole('button', { name: 'Videos' }))
  await expect(page.locator('.last-look')).not.toBeEmpty()
  return page.locator('.last-look').innerText()
}

const words = (page: Page) => page.locator('.moments').innerText()
/** What is never said to her about it. */
const NEVER = /%|better|worse|early|late\b|later|behind|higher|lower|changed|missed|mistake|should|the same|almost|wrong|different|before/i

test('played beside the teacher’s demo, the app has a moment for her to watch again', async ({ page }) => {
  test.setTimeout(300_000)
  const asked = bodyFiles(page)
  await withTeacher(page)
  await expect(page.locator('.moments'), 'nothing to say before they have played').toBeHidden()
  await untilMoment(page)
  const moments = page.locator('.moments')
  await expect(moments.locator('.moment')).toHaveCount(1)
  const arms = moments.locator('.moment[data-part="arms"]')
  await expect(arms).toHaveText('Watch the arms')
  await checkScreen(page, 'kid', 'moments to watch again')
  expect(await words(page)).not.toMatch(NEVER)

  // A tap plays that moment slowly, round and round, in both, and stopping it brings the speed back.
  await tap(arms)
  await expect(arms).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(async () => (await videosOnPage(page)).playing).toBe(true)
  const seen: number[] = []
  for (let i = 0; i < 24; i++) {
    const v = await videosOnPage(page)
    seen.push(v.demo + DEMO_AT)
    expect(v.rate).toBe(0.5)
    await page.waitForTimeout(350)
  }
  expect(Math.min(...seen)).toBeGreaterThan(ARMS.from - 1.6)
  expect(Math.max(...seen)).toBeLessThan(ARMS.to + 1.6)
  expect(seen.some((t, i) => i > 0 && t < seen[i - 1] - 0.5), 'it goes round').toBe(true)
  await tap(page.getByRole('button', { name: 'Stop the loop' }))
  await expect.poll(async () => (await videosOnPage(page)).rate).toBe(1)
  await expect(arms, 'nothing goes round any more').toHaveAttribute('aria-pressed', 'false')
  await tap(page.getByRole('button', { name: 'Pause' }))

  // Kept with her video: there at once the next time, with the tracker not even started.
  const [clip] = await clipsOnIpad(page)
  const [kept] = Object.values(clip.moments ?? {})
  expect(kept).toMatchObject({ why: 'found', turned: false, list: [{ part: 'arms' }] })
  expect(kept.list[0].from + DEMO_AT).toBeGreaterThan(ARMS.from - 0.6)
  expect(kept.list[0].to + DEMO_AT).toBeLessThan(ARMS.to + 0.6)
  expect(asked.sort()).toEqual(['pose.task', 'vision.wasm'])
  await page.reload()
  await expect(arms).toBeVisible({ timeout: LOADS })
  expect(asked, 'the tracker is on the iPad now').toHaveLength(2)
  expect(await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name))).toContain(BODY_DB)

  // Lined up differently, it was about something else: gone, and looked at again the next time they play.
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled({ timeout: LOADS })
  await tap(page.getByRole('button', { name: 'Not in time?' }))
  for (let i = 0; i < 3; i++) await tap(page.getByRole('button', { name: 'Mine sooner' }))
  await expect(moments).toBeHidden()
  for (let i = 0; i < 3; i++) await tap(page.getByRole('button', { name: 'Mine later' }))
  const watching = () => page.evaluate((k) => localStorage.getItem(k), KEYS.watching)
  await speedTo(page, 50)
  await tap(page.getByRole('button', { name: 'Play', exact: true }))
  await expect.poll(watching, 'watching along').not.toBeNull()
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible({ timeout: 60_000 })
  // Unless the app gave up, on a machine that is too busy just now.
  await arms.waitFor({ timeout: 5_000 }).catch(() => untilMoment(page))
  expect(await watching(), 'put away when they stop').toBeNull()
  expect(asked).toHaveLength(2)

  // Moved and moved back while they play: what was seen still counts once they stop.
  await tap(page.getByRole('button', { name: 'Play', exact: true }))
  for (let i = 0; i < 3; i++) await tap(page.getByRole('button', { name: 'Mine sooner' }))
  await expect(moments).toBeHidden()
  for (let i = 0; i < 3; i++) await tap(page.getByRole('button', { name: 'Mine later' }))
  await expect(moments, 'never while they play').toBeHidden()
  await tap(page.getByRole('button', { name: 'Pause' }))
  await expect(arms).toBeVisible()

  // The grown-ups can see what came of it.
  expect(await lastLook(page)).toContain('it picked out 1 moment.')
  await checkScreen(page, 'grownup', 'videos, with the last look')
})

test('with the dance only on YouTube, the same beside another video of her own', async ({ page }) => {
  test.setTimeout(300_000)
  await seedSave(page, songSave((d) => d.refs.push(dance())))
  await toClips(page)
  const added = page.locator('.clip-added')
  for (const file of ['dance-demo.mov', 'dance-mine.mov']) {
    await addVideo(page, file)
    await expect(added).toContainText('Which part is this?', { timeout: LOADS })
    await tap(added.getByRole('button', { name: 'The whole routine' }))
    await expect(added).toContainText('Kept', { timeout: LOADS })
  }
  await tap(added.getByRole('button', { name: 'Watch in time' }))
  // The dance itself still comes first. The app can't see it, so once they have played it offers her other video.
  await expect(page.locator('.demo-pane iframe')).toBeVisible({ timeout: LOADS })
  const match = page.locator('.match-up')
  await expect(match).toBeVisible({ timeout: LOADS })
  for (const step of ['demo', 'mine']) {
    await expect(match).toHaveAttribute('data-step', step)
    await tap(match.getByRole('button', { name: 'Play', exact: true }))
    await expect(match.getByRole('button', { name: 'Now!' })).toBeEnabled({ timeout: 15_000 })
    await tap(match.getByRole('button', { name: 'Now!' }))
  }
  const play = page.getByRole('button', { name: 'Play', exact: true })
  await expect(play).toBeEnabled({ timeout: LOADS })
  const offer = page.getByRole('button', { name: 'Watch it with my other video' })
  await expect(offer).toBeHidden()
  await tap(play)
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
  await tap(page.getByRole('button', { name: 'Pause', exact: true }))
  await tap(offer)
  await expect(page.getByRole('radio', { name: /^My other video, / })).toHaveAttribute('aria-checked', 'true')
  await expect(page.locator('.demo-pane')).toContainText('My other video')
  await expect(page.locator('.demo-pane video')).toBeVisible({ timeout: LOADS })
  await untilMoment(page, async () => {
    await page.reload()
    await tap(page.getByRole('radio', { name: /^My other video, / }))
    await expect(page.locator('.demo-pane video')).toBeVisible({ timeout: LOADS })
  })
  await expect(page.locator('.moment')).toHaveCount(1)
  await expect(page.locator('.moments')).toContainText('What do you notice in your two videos?')
  expect(await words(page)).not.toMatch(NEVER)
  await checkScreen(page, 'kid', 'moments beside another video of hers')
})

test('when nothing stood out she is told nothing, and the grown-ups are', async ({ page }) => {
  test.setTimeout(150_000)
  await withTeacher(page)
  // Stopped after a few seconds: too little to say anything about.
  const play = page.getByRole('button', { name: 'Play', exact: true })
  await expect(play).toBeEnabled({ timeout: LOADS })
  await tap(play)
  await expect.poll(async () => (await videosOnPage(page)).demo).toBeGreaterThan(12.5)
  await tap(page.getByRole('button', { name: 'Pause' }))
  await expect.poll(async () => Object.values((await clipsOnIpad(page))[0].moments ?? {})[0]?.why).toBe('short')
  await expect(page.locator('.moments')).toBeHidden()
  expect(await lastLook(page)).toContain('too little was played to tell')
})

for (const [what, answer, why] of [
  ['doesn’t arrive whole', 'half a file', 'isn’t on the iPad yet'],
  ['isn’t what it should be', null, 'wouldn’t run on this iPad'],
] as const) {
  test(`when the tracker ${what}, watching in time is as it was`, async ({ page }) => {
    test.setTimeout(150_000)
    await page.route('**/body/*', async (route) => {
      if (answer) return route.fulfill({ status: 200, contentType: 'application/octet-stream', body: answer })
      const real = await route.fetch()
      await route.fulfill({ response: real, body: Buffer.alloc((await real.body()).length, 1) })
    })
    await withTeacher(page)
    await playThrough(page)
    await expect(page.locator('.moments')).toBeHidden()
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled()
    expect(await page.evaluate((k) => localStorage.getItem(k), KEYS.watching)).toBeNull()
    expect(await lastLook(page)).toContain(why)
  })
}

test('if the page died twice while watching along, this version doesn’t try again', async ({ page }) => {
  test.setTimeout(150_000)
  const asked = bodyFiles(page)
  const version = JSON.parse(await (await import('node:fs/promises')).readFile(new URL('../package.json', import.meta.url), 'utf8')).version as string
  await page.addInitScript(([k, v]) => localStorage.setItem(k, v), [KEYS.watching, `${version} 2`] as const)
  await withTeacher(page)
  await playThrough(page)
  await expect(page.locator('.moments')).toBeHidden()
  expect(asked).toEqual([])
  expect(await lastLook(page)).toContain('no longer does it on this iPad')
})

test('the app’s own list of files leaves the tracker out, and the tracker has no address in it', async ({ page }) => {
  await page.goto('./')
  const worker = await (await page.request.get('./sw.js')).text()
  expect(worker).toContain('index.html')
  expect(worker).not.toContain('body/')
  const name = /assets\/body-worker-[^"']+\.js/.exec(worker)?.[0]
  expect(name, 'the worker itself is on the list').toBeTruthy()
  const code = await (await page.request.get(`./${name}`)).text()
  expect(code, 'the licence asks for this').toMatch(/MediaPipe[^*]+Apache License 2\.0[^*]+changed for Solo Studio/)
  expect(code).not.toMatch(/odml|gstatic|googleapis\.com\/v|https:\/\//)
  for (const f of ['LICENSE', 'NOTICE']) expect((await page.request.get(`./body/${f}.txt`)).ok()).toBe(true)
})
