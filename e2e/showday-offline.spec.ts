/**
 * Show day works offline (version 1.5), with the real service worker.
 *
 * The first visit on the show date installs the worker and a grown-up loads her track. Then the
 * network goes away for real (this spec runs its own preview server and stops it): home still opens
 * on the Show day page, "Let's get ready" goes through the warm-up and the marking run on her track
 * (kept on the iPad), every step page opens from the worker's cache, and the coach's recorded voice
 * still says what is next.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BLOCK_COPY } from '../src/content/blocks'
import { KID_COPY } from '../src/content/kid'
import { KEYS } from '../src/storage/keys'
import { expect, expectRoute, holdGate, loadTrack, setUpSave, tap, trackAudio } from './helpers'
import { spoken, test } from './voice'

const D = KID_COPY.showDay
const PORTS: Record<string, number> = { 'ipad-portrait': 4298, 'ipad-landscape': 4299 }
const portFor = (project: string): number => PORTS[project] ?? 4300
test.use({ serviceWorkers: 'allow', baseURL: async ({}, use, testInfo) => use(`http://localhost:${portFor(testInfo.project.name)}/solostudio/`) })

async function reachable(url: string): Promise<boolean> {
  try {
    return (await fetch(url)).ok
  } catch {
    return false
  }
}

async function startServer(port: number): Promise<ChildProcess> {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const child = spawn(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(port), '--strictPort'], { cwd: root, stdio: 'ignore' })
  const url = `http://localhost:${port}/solostudio/`
  for (let i = 0; i < 150 && !(await reachable(url)); i++) await new Promise((r) => setTimeout(r, 200))
  expect(await reachable(url), `preview server on ${port}`).toBe(true)
  return child
}

async function stopServer(child: ChildProcess, port: number): Promise<void> {
  if (child.exitCode === null) {
    const exited = new Promise((r) => child.once('exit', r))
    child.kill('SIGTERM')
    await exited
  }
  const url = `http://localhost:${port}/solostudio/`
  for (let i = 0; i < 50 && (await reachable(url)); i++) await new Promise((r) => setTimeout(r, 100))
  expect(await reachable(url), 'the server is really gone').toBe(false)
}

/** Loads that failed because the test cut the network (the browser's own sw.js check). */
const CUT = /Failed to load resource|network connection was lost|could not connect|Load failed|NetworkError|sw\.js/i

test('Show day works offline: home, the steps, her track and the coach’s voice', async ({ page, problems }, testInfo) => {
  test.setTimeout(180_000)
  const port = portFor(testInfo.project.name)
  const server = await startServer(port)
  try {
    const save = setUpSave({ showInDays: 0, standIn: '' })
    save.showtime = { breaths: 1, walkOnSeconds: 3 }
    await page.goto('./manifest.webmanifest')
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEYS.save, JSON.stringify(save)] as const)

    // The first visit: the worker installs and takes control; a grown-up loads her track.
    await page.goto('./#/today')
    await expect(page.locator('.showday')).toBeVisible()
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, undefined, { timeout: 30_000 })
    await holdGate(page)
    await loadTrack(page, 4)

    // No network from here on.
    await stopServer(server, port)
    await page.goto('./#/today')
    await page.reload()
    await expectRoute(page, '/today')
    await expect(page.locator('.showday')).toBeVisible()
    await expect(page.locator('.showday-step')).toHaveCount(5)

    await tap(page.getByRole('button', { name: D.start }))
    await expectRoute(page, '/showday/warmup')
    await expect(page.locator('.routine .routine-step').first()).toBeVisible()
    await tap(page.getByRole('button', { name: KID_COPY.block.allDone }))
    await tap(page.getByRole('button', { name: KID_COPY.session.next }))
    await expectRoute(page, '/showday/mark')
    await expect.poll(async () => (await trackAudio(page))?.paused, { timeout: 25_000 }).toBe(false)
    await expect(page.locator('.routine-done')).toHaveText(D.markDone, { timeout: 20_000 })

    // The coach's recorded voice, from the worker's cache.
    const clips = (await spoken(page)).filter((u) => u.clip).map((u) => u.text)
    expect(clips).toEqual(expect.arrayContaining([`Next: ${BLOCK_COPY.warmup.title}`, `Next: ${D.markTitle}`, D.markHow]))

    // Every step page opens from the cache.
    for (const step of ['walkon', 'breathe', 'excited']) {
      await page.goto(`./#/showday/${step}`)
      await expect(page.locator(`[data-screen="showday-step"][data-step="${step}"]`)).toBeVisible()
    }
    await page.goto('./index.html#/showday')
    await expect(page.locator('.showday-step')).toHaveCount(5)

    for (let i = problems.length - 1; i >= 0; i--) if (CUT.test(problems[i])) problems.splice(i, 1)
  } finally {
    if (server.exitCode === null) server.kill('SIGTERM')
  }
})
