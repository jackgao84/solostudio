/**
 * Moments to watch again (version 1.15) with no network: the app has fetched the body tracker by itself,
 * from My clips, while there was one; then the server is really gone, and she still gets her moment.
 * Runs on macOS on GitHub (RECORDING_SPECS), like moments.spec.ts.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BODY_DB } from '../src/storage/keys'
import { expect, expectRoute, holdGate, seedSave, tap, test, typeInto } from './helpers'
import { addTrack, LOADS, songSave, toClips, video } from './in-time-parts'

const PORTS: Record<string, number> = { 'ipad-portrait': 4301, 'ipad-landscape': 4302 }
const portFor = (project: string): number => PORTS[project] ?? 4303
test.use({ serviceWorkers: 'allow', baseURL: async ({}, use, testInfo) => use(`http://localhost:${portFor(testInfo.project.name)}/solostudio/`) })

const reachable = (url: string) => fetch(url).then((r) => r.ok, () => false)

async function startServer(port: number): Promise<ChildProcess> {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const child = spawn(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(port), '--strictPort'], { cwd: root, stdio: 'ignore' })
  await expect.poll(() => reachable(`http://localhost:${port}/solostudio/`), { timeout: 30_000 }).toBe(true)
  return child
}

/** Loads that failed because the test cut the network (the browser's own sw.js check). */
const CUT = /Failed to load resource|network connection was lost|could not connect|Load failed|NetworkError|sw\.js/i

test('with no network, the app still has a moment for her to watch again', async ({ page, problems }, testInfo) => {
  test.setTimeout(180_000)
  const port = portFor(testInfo.project.name)
  const server = await startServer(port)
  try {
    await seedSave(page, songSave())
    await page.goto('./#/today')
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, undefined, { timeout: LOADS })
    await holdGate(page)
    await addTrack(page)
    await tap(page.getByRole('button', { name: 'Videos' }))
    await typeInto(page.locator('input[name="localLabel"]'), 'Teacher demo')
    await page.locator('input[type="file"][name="localVideo"]').setInputFiles(video('dance-demo.mov'))
    await expect(page.locator('.add-local .form-status')).toContainText('3 sections', { timeout: LOADS })
    await toClips(page)
    await page.locator('input[type="file"][name="myVideo"]').setInputFiles(video('dance-mine.mov'))
    await expect(page.locator('.clip-added').getByRole('button', { name: 'Watch in time' })).toBeVisible({ timeout: LOADS })
    // Both files, whole, without her opening anything.
    const kept = () =>
      page.evaluate(async (name) => {
        if (!(await indexedDB.databases()).some((d) => d.name === name)) return 0
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const r = indexedDB.open(name)
          r.onsuccess = () => resolve(r.result)
          r.onerror = () => reject(r.error)
        })
        const n = await new Promise<number>((resolve) => {
          const r = db.transaction('files').objectStore('files').count()
          r.onsuccess = () => resolve(r.result)
        })
        db.close()
        return n
      }, BODY_DB)
    await expect.poll(kept, { timeout: LOADS }).toBe(2)

    const gone = new Promise((r) => server.once('exit', r))
    server.kill('SIGTERM')
    await gone
    await expect.poll(() => reachable(`http://localhost:${port}/solostudio/`)).toBe(false)
    await toClips(page)
    await page.reload()
    await expectRoute(page, '/clips')
    await tap(page.getByRole('button', { name: 'Watch in time' }).first())
    const play = page.getByRole('button', { name: 'Play', exact: true })
    await expect(play).toBeEnabled({ timeout: LOADS })
    await tap(play)
    await expect(page.locator('.moment[data-part="arms"]')).toBeVisible({ timeout: 60_000 })
    for (let i = problems.length - 1; i >= 0; i--) if (CUT.test(problems[i])) problems.splice(i, 1)
  } finally {
    if (server.exitCode === null) server.kill('SIGTERM')
  }
})
