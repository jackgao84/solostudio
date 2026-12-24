/**
 * Her video in time with the demo (version 1.14):
 *  - a grown-up adds the teacher's demo; the app hears her song in it and marks her sections on it;
 *  - she adds a practice video from Photos: the app says which part it is of, and it plays beside the
 *    demo at the same moment of the song, at any speed;
 *  - a video it can't place is asked about, and one tap on the same move in both matches them;
 *  - a video she films in the app is in time from the start (in-time-filming.spec.ts).
 * The music is made up; the two videos beside it are iPhone-style files of it (tests/fixtures).
 */
import { assertYouTubeRules, checkScreen, expect, expectRoute, holdGate, openMore, readSave, seedSave, tap, test, ytPlayers } from './helpers'
import { LOADS, DEMO_AT, HERS_AT, dance, songSave, addTrack, addDemo, toClips, addMine, clipsOnIpad, both, apart } from './in-time-parts'

test('the teacher’s demo marks her sections, and her video from Photos plays in time with it', async ({ page }) => {
  test.setTimeout(150_000)
  await seedSave(page, songSave())
  await page.goto('./#/today')
  await holdGate(page)
  await addTrack(page)
  await addDemo(page)
  // The app hears her song in the demo and marks the sections, with nobody tapping.
  await expect(page.locator('.add-local .form-status')).toContainText('3 sections', { timeout: 30_000 })
  const ref = (await readSave(page)).refs.find((r) => r.kind === 'local')!
  expect(ref.lined).toMatchObject({ speed: 1, by: 'sound' })
  expect(Math.abs(ref.lined!.at - DEMO_AT)).toBeLessThan(0.06)
  const marks = (await readSave(page)).sections.map((s) => s.refs[ref.id])
  expect(marks.map((m) => Math.round(m.start! * 2) / 2)).toEqual([2.5, 12.5, 22.5])
  await checkScreen(page, 'grownup', 'videos with a demo in time')

  // Her own video: one file, nothing to fill in.
  await toClips(page)
  await checkScreen(page, 'kid', 'my clips, with nothing in it')
  await addMine(page)
  const kept = page.locator('.clip-added')
  await expect(kept).toContainText('Chorus', { timeout: 30_000 })
  const [clip] = await clipsOnIpad(page)
  expect(clip).toMatchObject({ group: 'section:sec-2', added: true })
  expect(Math.abs(clip.lined!.at - HERS_AT)).toBeLessThan(0.08)
  await checkScreen(page, 'kid', 'my clips, one just added')
  // A video from Photos is shown as it was filmed, not like a mirror.
  await tap(page.locator('.clip-row').getByRole('button', { name: 'Watch', exact: true }))
  await expect(page.locator('.clip-view video')).toBeVisible()
  await expect(page.locator('.clip-view video')).not.toHaveClass(/is-mirrored/)
  await tap(page.getByRole('button', { name: 'Close' }))

  await tap(kept.getByRole('button', { name: 'Watch in time' }))
  await expectRoute(page, /^\/compare\/clip-/)
  await expect(page.locator('.demo-pane')).toContainText('Teacher demo')
  const play = page.getByRole('button', { name: 'Play', exact: true })
  await expect(play).toBeEnabled({ timeout: LOADS })
  await checkScreen(page, 'kid', 'her video beside the demo')
  // The same way round as the demo, and only the demo is heard.
  expect(await both(page)).toMatchObject({ flipped: false, mineMuted: true, demoMuted: false })
  await tap(play)
  await expect.poll(() => apart(page), { timeout: 15_000 }).toBeLessThan(0.1)
  // Slower, and still together.
  await tap(page.getByRole('button', { name: 'Slower' }))
  await expect.poll(async () => (await both(page)).demoRate).toBeLessThan(1)
  await expect.poll(() => apart(page), { timeout: 15_000 }).toBeLessThan(0.1)
  await tap(page.getByRole('button', { name: 'Pause' }))
  await expect.poll(async () => (await both(page)).minePlaying || (await both(page)).demoPlaying).toBe(false)

  // Hear hers instead, and flip it.
  await tap(page.getByRole('switch', { name: 'Hear my video' }))
  expect(await both(page)).toMatchObject({ mineMuted: false, demoMuted: true })
  await tap(page.getByRole('switch', { name: 'Flip my video' }))
  await expect.poll(async () => (await both(page)).flipped).toBe(true)

  // One thing that went well and one to work on, once.
  const reflect = page.locator('.reflect')
  await tap(reflect.getByRole('radio').first())
  await tap(reflect.getByRole('button', { name: 'Next' }))
  await tap(reflect.getByRole('radio').first())
  await tap(reflect.getByRole('button', { name: 'Save' }))
  expect((await readSave(page)).reflections.map((r) => [r.kind, r.target])).toEqual([['clip', 'sec-2']])
  await page.reload()
  await expect(play).toBeEnabled({ timeout: LOADS })
  await expect(page.locator('.reflect')).toHaveCount(0)
})

test('a YouTube dance with no marks: one move matched by hand, and the next video is in time by itself', async ({ page }) => {
  test.setTimeout(150_000)
  await seedSave(page, songSave((d) => d.refs.push(dance())))
  await page.goto('./#/today')
  await holdGate(page)
  await addTrack(page)
  await toClips(page)
  await addMine(page)
  await tap(page.locator('.clip-added').getByRole('button', { name: 'Watch in time' }))
  const match = page.locator('.match-up')
  await expect(match).toBeVisible({ timeout: LOADS })
  await expect(page.locator('.compare-status'), 'YouTube can’t be listened to, so it doesn’t say it was').toHaveText('Match one move, and these two stay together after that.')
  await expect(page.locator('.demo-pane iframe')).toBeVisible()
  await assertYouTubeRules(page, 'her video beside a YouTube dance')
  await checkScreen(page, 'kid', 'matching a move')
  await expect(match.getByRole('button', { name: 'Now!' }), 'not before the dance has played').toBeDisabled()
  await tap(match.getByRole('button', { name: 'Play', exact: true }))
  await expect.poll(async () => (await ytPlayers(page))[0]?.playing).toBe(true)
  await tap(match.getByRole('button', { name: 'Now!' }))
  await expect(match).toHaveAttribute('data-step', 'mine')
  await expect(match.getByRole('button', { name: 'Now!' }), 'nor before hers has').toBeDisabled()
  expect((await ytPlayers(page))[0].playing, 'the dance stops for her turn').toBe(false)
  await tap(match.getByRole('button', { name: 'Play', exact: true }))
  await expect.poll(() => page.locator('.my-pane video').evaluate((v) => (v as HTMLVideoElement).currentTime)).toBeGreaterThan(1)
  await tap(match.getByRole('button', { name: 'Now!' }))
  await expect(match).toBeHidden()
  const play = page.getByRole('button', { name: 'Play', exact: true })
  await expect(play).toBeEnabled({ timeout: LOADS })
  const [first] = await clipsOnIpad(page)
  expect(Object.keys(first.pairs ?? {})).toEqual(['ref-dance:abcdefghijk'])
  // A nudge moves hers a tenth of a second, and is kept.
  const shift = first.pairs!['ref-dance:abcdefghijk'].shift
  await tap(page.getByRole('button', { name: 'Not in time?' }))
  await tap(page.getByRole('button', { name: 'Mine sooner' }))
  await expect.poll(async () => (await clipsOnIpad(page))[0].pairs!['ref-dance:abcdefghijk'].shift).toBeCloseTo(shift + 0.1, 5)
  // The app now knows where that dance is in the song: another video of hers needs no matching.
  expect((await readSave(page)).refs.find((r) => r.id === 'ref-dance')!.lined).toMatchObject({ by: 'hand', speed: 1 })
  await toClips(page)
  await addMine(page)
  await tap(page.locator('.clip-added').getByRole('button', { name: 'Watch in time' }))
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled({ timeout: LOADS })
  await expect(page.locator('.match-up')).toBeHidden()
})

test('with no track to listen for, she says which part it is; a file that isn’t a video is turned away', async ({ page }) => {
  test.setTimeout(120_000)
  await seedSave(page, songSave())
  await toClips(page)
  await page.locator('input[type="file"][name="myVideo"]').setInputFiles({ name: 'notes.mov', mimeType: 'video/quicktime', buffer: Buffer.from('not a video at all') })
  await expect(page.locator('.clip-added')).toContainText('isn’t a video', { timeout: 20_000 })
  expect(await clipsOnIpad(page)).toEqual([])
  await addMine(page)
  const ask = page.locator('.clip-added')
  await expect(ask).toContainText('Which part is this?', { timeout: LOADS })
  await checkScreen(page, 'kid', 'which part is this')
  expect(await clipsOnIpad(page), 'nothing is kept until she says').toEqual([])
  await tap(ask.getByRole('button', { name: 'The whole routine' }))
  await expect(page.locator('.clip-row')).toHaveCount(1)
  expect((await clipsOnIpad(page))[0]).toMatchObject({ group: 'run', added: true })
  // Nothing to watch with yet: it says so, and her video still plays.
  await tap(page.locator('.clip-added').getByRole('button', { name: 'Watch in time' }))
  await expect(page.locator('[data-screen="compare"]')).toContainText('no dance video')
  await tap(page.getByRole('button', { name: 'Play', exact: true }))
  await expect.poll(async () => (await both(page)).minePlaying).toBe(true)
})

test('a fourth video of a part makes room, and she is told', async ({ page }) => {
  test.setTimeout(120_000)
  await seedSave(page, songSave())
  await toClips(page)
  for (let i = 1; i <= 4; i++) {
    await addMine(page)
    await tap(page.locator('.clip-added').getByRole('button', { name: 'Verse 1' }))
    await expect(page.locator('.clip-row')).toHaveCount(Math.min(3, i))
    await expect(page.locator('.clip-added .notice')).toHaveCount(i === 4 ? 1 : 0)
  }
  await expect(page.locator('.clip-added .notice')).toContainText('Verse 1')
})

test('a video that won’t load says so, with Try again', async ({ page }) => {
  test.setTimeout(150_000)
  // A busy WebKit can take a long time over a video, with no error: here the demo never gets its file at all.
  await page.addInitScript(() => {
    const src = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src')!
    const w = window as unknown as { __noDemo: boolean }
    Object.defineProperty(HTMLMediaElement.prototype, 'src', {
      ...src,
      set(this: HTMLMediaElement, url: string) {
        if (!w.__noDemo || !this.closest('.demo-pane')) src.set!.call(this, url)
      },
    })
  })
  const noDemo = (on: boolean) => page.evaluate((on) => ((window as unknown as { __noDemo: boolean }).__noDemo = on), on)
  await page.addInitScript(() => {
    const decode = BaseAudioContext.prototype.decodeAudioData
    const w = window as unknown as { __listening: (on: boolean) => void }
    let held: Promise<void> | null = null
    let release = () => undefined as void
    w.__listening = (on) => {
      release()
      held = on ? new Promise<void>((r) => (release = r)) : null
    }
    BaseAudioContext.prototype.decodeAudioData = async function (this: BaseAudioContext, ...a: Parameters<typeof decode>) {
      if (held) await held
      return decode.apply(this, a)
    }
  })
  const listening = (on: boolean) => page.evaluate((on) => (window as unknown as { __listening: (on: boolean) => void }).__listening(on), on)
  await seedSave(page, songSave())
  await page.goto('./#/today')
  await holdGate(page)
  await addTrack(page)
  await addDemo(page)
  await expect(page.locator('.add-local .form-status')).toContainText('3 sections', { timeout: 30_000 })
  await toClips(page)
  // She goes elsewhere while the app listens (held here until she has gone): her video is kept, and she is told when she is back.
  const back = async () => {
    // By tapping, as she would: opening the address would restart the app.
    await openMore(page)
    await tap(page.getByRole('button', { name: 'My clips' }))
    await expectRoute(page, '/clips')
  }
  const added = page.locator('.clip-added')
  await listening(true)
  await addMine(page)
  await expect(added).toContainText('Listening')
  await tap(page.getByRole('button', { name: 'Today' }))
  await expectRoute(page, '/today')
  await back()
  await expect(added, 'still at it').toContainText('Listening')
  await tap(page.getByRole('button', { name: 'Today' }))
  await expectRoute(page, '/today')
  expect(await clipsOnIpad(page)).toEqual([])
  await listening(false)
  await expect.poll(async () => (await clipsOnIpad(page)).length, { timeout: 30_000 }).toBe(1)
  await back()
  await expect(added).toContainText('Chorus')
  // Said once: after that, her video is in the list.
  await tap(page.getByRole('button', { name: 'Today' }))
  await back()
  await expect(page.locator('.clip-row')).toHaveCount(1)
  await expect(added).toBeHidden()
  const watch = page.locator('.clip-row').getByRole('button', { name: 'Watch in time' })
  await expect(watch).toBeVisible({ timeout: 30_000 })
  await noDemo(true)
  await tap(watch)
  await expect(page.locator('.compare-status')).toContainText('Getting your videos ready')
  await expect(page.locator('.compare-status')).toContainText('didn’t load', { timeout: 40_000 })
  const play = page.getByRole('button', { name: 'Play', exact: true })
  await expect(play).toHaveCount(0)
  await noDemo(false)
  await tap(page.getByRole('button', { name: 'Try again' }))
  await expect(play).toBeEnabled({ timeout: LOADS })
  await expect(page.locator('.compare-status')).toBeHidden()
})
