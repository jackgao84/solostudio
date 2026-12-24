/**
 * Makes the two dance films for e2e/moments.spec.ts: a drawn dancer (made-up-dancer.ts, never a real
 * person) to made-up music (made-up-music.ts). On a Mac with Xcode's command line tools:
 *   node tests/fixtures/make-dance-video.mjs
 * dance-demo.mov is the teacher, the music 2.5 seconds in; dance-mine.mov is hers, from 8 to 20 seconds of
 * the song: a smaller body, another camera, a noisy room, and her arm down where the dance has it up.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { webkit } from '@playwright/test'
import { runnerImport } from 'vite'

const here = (name) => fileURLToPath(new URL(name, import.meta.url))
const load = async (name) => (await runnerImport(here(name), { configFile: false, logLevel: 'silent' })).module
const { joints, poseAt, theDance, herArms } = await load('./made-up-dancer.ts')
const { madeUpMusic, inTheRoom, wavFile, MUSIC_RATE } = await load('./made-up-music.ts')

const FPS = 15
const SIZE = { W: 320, H: 240 }
const COUNT = 60 / 104
const FILMS = [
  { file: 'dance-demo.mov', codec: 'h264', from: -2.5, seconds: 26.5, body: { h: 1.7 }, how: {}, cam: { x: 0.53, y: 0.93, s: 0.42, yaw: 0, roll: 0 }, look: { skin: '#d9a27e', skin2: '#b57d5b', top: '#c43d4f', top2: '#8f2736', legs: '#2c3350', legs2: '#1b2036' } },
  { file: 'dance-mine.mov', codec: 'hevc', from: 8, seconds: 12, body: { h: 1.28, arm: 0.95, leg: 0.95 }, how: { size: 0.94, change: herArms }, cam: { x: 0.44, y: 0.94, s: 0.52, yaw: 12, roll: 2 }, look: { skin: '#8d5a3c', skin2: '#6d422a', top: '#3d8bc4', top2: '#27608f', legs: '#555555', legs2: '#333333' } },
]

/** In the page: one picture of the dancer in a room. Her left is on the picture's right. */
function draw({ J, W, H, cam, look }) {
  const D = Math.PI / 180
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')
  const wall = g.createLinearGradient(0, 0, 0, H)
  for (const [at, colour] of [[0, '#b9b4a6'], [0.78, '#a39d8d'], [0.781, '#7a5b40'], [1, '#5d4430']]) wall.addColorStop(at, colour)
  g.fillStyle = wall
  g.fillRect(0, 0, W, H)
  g.fillStyle = 'rgba(60,70,90,.55)'
  g.fillRect(W * 0.06, H * 0.18, W * 0.13, H * 0.32)
  g.fillStyle = 'rgba(90,40,40,.5)'
  g.fillRect(W * 0.8, H * 0.5, W * 0.14, H * 0.28)
  g.translate(W * cam.x, H * cam.y)
  g.rotate(cam.roll * D)
  g.lineCap = g.lineJoin = 'round'
  const at = (p) => [p[0] * Math.cos(cam.yaw * D) * cam.s * H, -p[1] * cam.s * H]
  const u = J.L * cam.s * H
  const path = (points) => {
    g.beginPath()
    points.forEach((p, i) => (i ? g.lineTo(...at(p)) : g.moveTo(...at(p))))
  }
  const line = (points, width, colour) => {
    path(points)
    g.strokeStyle = colour
    g.lineWidth = width * u
    g.stroke()
  }
  const limb = (points, width, light, dark) => {
    line(points, width, dark)
    line(points.map((p) => [p[0] - 0.012, p[1] + 0.006]), width * 0.72, light)
  }
  const oval = (x, y, w, h, colour) => {
    g.beginPath()
    g.ellipse(x, y, w, h, 0, 0, 7)
    g.fillStyle = colour
    g.fill()
  }
  const half = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  oval(at(J.hip)[0], 0, 0.3 * u, 0.05 * u, 'rgba(0,0,0,.25)')
  for (const [hip, knee, foot] of [[J.rh, J.rk, J.ra], [J.lh, J.lk, J.la]]) {
    limb([hip, knee], 0.17, look.legs, look.legs2)
    limb([knee, foot], 0.125, look.legs, look.legs2)
    line([foot, [foot[0] + 0.02 * Math.sign(foot[0] - J.hip[0] || 1), foot[1] - 0.05 * J.L]], 0.1, '#eeeeee')
  }
  for (const [shoulder, elbow, hand] of [[J.rs, J.re, J.rw], [J.ls, J.le, J.lw]]) {
    limb([shoulder, elbow], 0.1, look.skin, look.skin2)
    limb([elbow, hand], 0.08, look.skin, look.skin2)
    oval(...at(hand), 0.055 * u, 0.055 * u, look.skin)
  }
  path([J.rs, J.ls, J.lh, J.rh])
  g.closePath()
  for (const [colour, width] of [[look.top2, 0.13], [look.top, 0.09]]) {
    g.fillStyle = g.strokeStyle = colour
    g.lineWidth = width * u
    g.fill()
    g.stroke()
  }
  for (const [shoulder, elbow] of [[J.rs, J.re], [J.ls, J.le]]) limb([shoulder, half(shoulder, elbow)], 0.125, look.top, look.top2)
  line([J.neck, half(J.neck, J.head)], 0.1, look.skin2)
  const [x, y] = at(J.head)
  const r = 0.115 * u
  oval(x, y - 0.12 * r, r * 1.02, r * 1.2, '#20140f')
  oval(x, y + 0.12 * r, r * 0.8, r * 0.98, look.skin)
  for (const side of [-1, 1]) {
    oval(x + side * 0.32 * r, y, 0.17 * r, 0.1 * r, '#fff')
    oval(x + side * 0.32 * r, y, 0.09 * r, 0.09 * r, '#222')
  }
  oval(x, y + 0.6 * r, 0.24 * r, 0.06 * r, '#8a2f35')
  oval(x, y + 0.28 * r, 0.06 * r, 0.12 * r, look.skin2)
  return c.toDataURL('image/png').split(',')[1]
}

const work = mkdtempSync(join(tmpdir(), 'dance-films-'))
const tool = join(work, 'make-dance-video')
execFileSync('swiftc', ['-O', here('./make-dance-video.swift'), '-o', tool], { stdio: 'inherit' })
const song = madeUpMusic(24)
const browser = await webkit.launch()
await Promise.all(
  FILMS.map(async (f) => {
    const folder = join(work, f.file)
    mkdirSync(folder)
    const page = await browser.newPage()
    for (let i = 0; i < f.seconds * FPS; i++) {
      const J = joints(poseAt(theDance(), Math.max(0, f.from + i / FPS), { count: COUNT, ...f.how }), f.body)
      writeFileSync(join(folder, `${String(i).padStart(4, '0')}.png`), Buffer.from(await page.evaluate(draw, { J, ...SIZE, cam: f.cam, look: f.look }), 'base64'))
    }
    const sound = new Float32Array(Math.round(f.seconds * MUSIC_RATE))
    const start = Math.max(0, Math.round(-f.from * MUSIC_RATE))
    const heard = song.subarray(Math.max(0, Math.round(f.from * MUSIC_RATE)))
    sound.set(heard.subarray(0, sound.length - start), start)
    writeFileSync(`${folder}.wav`, Buffer.from(wavFile(f.from < 0 ? sound : inTheRoom(sound, { noise: 0.2 }))))
    execFileSync(tool, [folder, `${folder}.wav`, here(`./${f.file}`), f.codec, String(FPS)], { stdio: 'inherit' })
  }),
)
await browser.close()
rmSync(work, { recursive: true })
