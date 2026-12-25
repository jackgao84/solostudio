/**
 * Version 1.16: Tunes for singing, the grown-ups' page.
 *  - With no guide file, a grown-up taps a line on the keys, hears it, puts a note right and keeps it. The same
 *    words in another part get the same tune. It can be taken away again.
 *  - With the singer's voice as a file, the app finds every line's tune by itself; nothing reaches her until a
 *    grown-up keeps it, a part at a time.
 *  - A tune nobody has heard to the end can't be kept, from the part or from the line, nor one changed while the old
 *    one was still sounding; and two lines with the same words in one part each keep their own, in every chorus.
 *  - What somebody has made by hand is never lost: not to the same words elsewhere, nor to a guide file loaded since.
 *  - It is not looked for at line times that are only spread evenly, also half way through a tap-along in an older
 *    save, or that aren't in order any more; tapped along since, it is looked for by itself.
 *  - Test the microphone says plainly whether the iPad hears her.
 *  - However it is tapped, no microphone and no key is left on.
 * Every sound is made on the spot; no real microphone is used (see singer.ts).
 */
import type { Locator, Page } from '@playwright/test'
import type { SaveData } from '../src/storage/schema'
import { checkScreen, expectRoute, holdGate, readSave, seedSave, setUpSave, tap } from './helpers'
import { expect, loseMic, mic, sing, test } from './singer'

const RATE = 22050
/** 16-bit mono WAV bytes. */
function wav(seconds: number, sample: (t: number) => number): Buffer {
  const n = Math.round(RATE * seconds)
  const buf = Buffer.alloc(44 + n * 2)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + n * 2, 4)
  buf.write('WAVEfmt ', 8)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(RATE, 24)
  buf.writeUInt32LE(RATE * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sample(i / RATE))) * 32000), 44 + i * 2)
  return buf
}
/** Three notes for every line of the seeded parts (each line is 1.6 s): the voice on its own, silent between them. */
const NOTES: [number, number][] = [
  [0, 0.35],
  [0.4, 0.35],
  [0.8, 0.5],
]
/** The lines aren't the same tune over and over: a voice that repeats itself exactly sounds like an echo. */
const TUNES = [
  [62, 66, 64],
  [64, 67, 66],
  [69, 66, 67],
  [66, 64, 62],
]
const SECONDS = 27
const voiceAt = (t: number): number => {
  for (let part = 0; part < 3; part++)
    for (let line = 0; line < 4; line++) {
      const at = t - (2 + part * 8 + 0.4 + line * 1.6)
      for (const [i, [start, long]] of NOTES.entries()) {
        const u = at - start
        if (u < 0 || u >= long) continue
        const hz = 440 * 2 ** ((TUNES[(line + part) % 4][i] - 69) / 12)
        // With the little sway of a voice.
        const turns = hz * (u - (0.006 / (2 * Math.PI * 5)) * Math.cos(2 * Math.PI * 5 * t + part))
        let v = 0
        for (let k = 1; k <= 10; k++) v += Math.sin(2 * Math.PI * k * turns) / k
        return v * 0.22 * Math.min(1, u / 0.03, (long - u) / 0.05)
      }
    }
  return 0
}
const beat = (t: number): number => 0.3 * Math.sin(2 * Math.PI * 110 * t) + (t % 0.5 < 0.02 ? 0.3 * Math.sin(2 * Math.PI * 1900 * t) : 0)

const row = (page: Page, line: string) => page.locator(`[data-line="${line}"]`)
const press = async (page: Page, note: string, ms: number) => {
  const key = page.getByRole('button', { name: note, exact: true })
  await key.dispatchEvent('pointerdown')
  await page.waitForTimeout(ms)
  await key.dispatchEvent('pointerup')
}

test('tap a line on the keys, put it right, keep it, and the same words get it too', async ({ page }) => {
  const d = setUpSave()
  d.sections[2].lines[0].lyric = d.sections[0].lines[0].lyric
  await seedSave(page, d)
  await page.goto('./#/today')
  await holdGate(page)
  await tap(page.getByRole('button', { name: 'Tunes for singing' }))
  await expectRoute(page, '/grownups/tunes')
  await expect(page.getByText('Her music is a video, and the app can’t hear a video’s sound')).toBeVisible()
  await checkScreen(page, 'grownup', 'Tunes for singing')
  const first = row(page, d.sections[0].lines[0].id)
  await tap(first.getByRole('button').first())
  await tap(first.getByRole('button', { name: 'Tap it on the keys' }))
  await checkScreen(page, 'grownup', 'Tunes for singing, the keys')
  for (const note of ['D4', 'E4', 'F♯4']) await press(page, note, 350)
  await tap(first.getByRole('button', { name: 'Done' }))
  await expect(first.locator('.tune__box')).toHaveCount(3)
  await expect(first.getByText('Note 1 of 3: D4.')).toBeVisible()
  // The second note should have been an F.
  await tap(first.getByRole('button', { name: 'Next note' }))
  await tap(first.getByRole('button', { name: 'Higher', exact: true }))
  await expect(first.getByText('Note 2 of 3: F4.')).toBeVisible()
  await tap(first.getByRole('button', { name: 'Hear it' }))
  await checkScreen(page, 'grownup', 'Tunes for singing, a line open')
  await tap(first.getByRole('button', { name: 'Keep it' }))
  await expect(page.getByText(`Kept. Also kept for the same words in ${d.sections[2].name}.`)).toBeVisible()
  const kept = (await readSave(page)).sections
  expect(kept[0].lines[0].tune).toMatchObject({ by: 'keys', at: d.sections[0].lines[0].time, on: `yt:${d.track.standInYoutubeId}` })
  expect(kept[0].lines[0].tune!.notes.map((n) => n[2])).toEqual([62, 65, 66])
  expect(kept[2].lines[0].tune!.notes).toEqual(kept[0].lines[0].tune!.notes)
  expect(kept[0].lines[1].tune).toBeUndefined()

  await tap(first.getByRole('button').first())
  await tap(first.getByRole('button', { name: 'Take the tune away' }))
  await tap(first.getByRole('button', { name: 'Yes, take it away' }))
  await expect.poll(async () => (await readSave(page)).sections.flatMap((s) => s.lines).filter((l) => l.tune).length).toBe(0)
})

const button = (line: Locator, name: string) => line.getByRole('button', { name, exact: true })
/** Open a line and tap these notes on the keys, with Done. */
async function tapLine(page: Page, id: string, notes: string[]): Promise<Locator> {
  const line = row(page, id)
  await tap(line.getByRole('button').first())
  await tap(button(line, 'Tap it on the keys'))
  for (const note of notes) await press(page, note, 250)
  await tap(button(line, 'Done'))
  return line
}
const tunesIn = async (page: Page) => (await readSave(page)).sections.map((s) => s.lines.map((l) => l.tune?.notes.map((n) => n[2]).join(' ') ?? ''))
const stateOf = (page: Page, id: string) => row(page, id).locator('.tune-line__state')

test('a chorus with a first and a second ending: both are kept, by hand, and nothing made by hand is lost', async ({ page }) => {
  test.setTimeout(90_000)
  const d = setUpSave({ sections: 2 })
  const [one, two] = d.sections.map((s) => s.lines)
  for (const l of [one[2], two[0], two[2]]) l.lyric = one[0].lyric
  await seedSave(page, d)
  await page.goto('./#/today')
  await holdGate(page)
  await tap(page.getByRole('button', { name: 'Tunes for singing' }))
  // The second chorus is begun by hand, and not kept yet.
  await tapLine(page, two[1].id, ['A4', 'B4'])
  await tap(button(await tapLine(page, one[0].id, ['D4', 'E4', 'G4']), 'Keep it'))
  expect(await tunesIn(page)).toEqual([['62 64 67', '', '62 64 67', ''], ['62 64 67', '', '62 64 67', '']])
  await tap(button(await tapLine(page, one[2].id, ['D4', 'E4', 'C4']), 'Keep it'))
  expect(await tunesIn(page)).toEqual([['62 64 67', '', '62 64 60', ''], ['62 64 67', '', '62 64 60', '']])
  await expect(page.getByText(`Kept. Also kept for the same words in ${d.sections[1].name}. Another line here has the same words and keeps the tune it had.`)).toBeVisible()
  await expect(stateOf(page, two[1].id)).toHaveText('Changed, not kept yet')

  // Changed while it still sounds: hearing the old one out is not hearing this one.
  const line = row(page, two[1].id)
  await tap(line.getByRole('button').first())
  await tap(button(line, 'Hear it'))
  await tap(button(line, 'Higher'))
  await page.waitForTimeout(1500)
  await expect(button(line, 'Keep it')).toBeDisabled()
  await expect(line.getByText('Hear it to the end, then you can keep it.')).toBeVisible()
  await tap(button(line, 'Hear it'))
  await expect(button(line, 'Keep it')).toBeEnabled()
  await tap(button(line, 'Keep it'))
  expect((await tunesIn(page))[1][1]).toBe('70 71')

  // Tapped, and the next line opened without Done: it is there, to be heard.
  await tap(row(page, one[1].id).getByRole('button').first())
  await tap(button(row(page, one[1].id), 'Tap it on the keys'))
  await press(page, 'E4', 250)
  await tap(row(page, one[3].id).getByRole('button').first())
  await expect(stateOf(page, one[1].id)).toHaveText('Changed, not kept yet')
})

test('a guide file loaded later: what was tapped by hand is still there, and what is taken away is offered again', async ({ page }) => {
  test.setTimeout(150_000)
  const d = setUpSave({ sections: 1 })
  const [one, two] = d.sections[0].lines.map((l) => l.id)
  await withTrack(page, d)
  await page.goto('./#/grownups/tunes')
  await tapLine(page, one, ['A4', 'B4'])
  await page.goto('./#/grownups/track')
  await addVoice(page)
  await page.goto('./#/grownups/tunes')
  await expect(page.getByText(/^The app found a tune for 4 of 4 lines/)).toBeVisible({ timeout: 60_000 })
  await expect(stateOf(page, one)).toHaveText('Changed, not kept yet')
  await expect(stateOf(page, two)).toHaveText('Found')
  const line = row(page, two)
  await tap(line.getByRole('button').first())
  await tap(button(line, 'Hear it'))
  await expect(button(line, 'Keep it')).toBeEnabled()
  await tap(button(line, 'Keep it'))
  expect(await tunesIn(page)).toEqual([['', TUNES[1].join(' '), '', '']])
  await tap(line.getByRole('button').first())
  await tap(button(line, 'Take the tune away'))
  await tap(button(line, 'Yes, take it away'))
  await expect(stateOf(page, two)).toHaveText('Found', { timeout: 60_000 })
  expect(await tunesIn(page)).toEqual([['', '', '', '']])
})

test('an older save: half a tap-along, or lines moved since, is not enough to look for tunes', async ({ page }) => {
  test.setTimeout(120_000)
  const d = setUpSave({ sections: 2 })
  // As 1.15 left it: spread evenly, and nothing written down about it. The other part was tapped along, and then two lines moved.
  d.sections[0].lines.forEach((l, i) => (l.time = [2, 3.75, 5.5, 7.25][i]))
  d.sections[1].guessed = false
  await withTrack(page, d)
  await addVoice(page)
  await page.goto('./#/grownups/section/sec-2')
  await tap(page.getByRole('button', { name: 'Move line 2 up' }))
  await page.goto('./#/grownups/section/sec-1')
  await page.getByLabel('Tap-along speed').selectOption('1')
  await tap(page.getByRole('button', { name: 'Start tap-along' }))
  const next = page.getByRole('button', { name: 'Next line' })
  await expect(next).toBeVisible({ timeout: 15_000 })
  await page.waitForFunction(() => (document.querySelector('audio')?.currentTime ?? 0) >= 2.3, undefined, { timeout: 20_000 })
  await next.dispatchEvent('click')
  await tap(page.getByRole('button', { name: 'Stop', exact: true }))
  expect((await readSave(page)).sections[0].lines[0].time).toBeGreaterThan(2.05)
  await page.goto('./#/grownups/tunes')
  await expect(page.getByText('To find the tunes by itself, the app needs to know when each line starts.')).toBeVisible()
  await expect(page.locator('.tunes-working')).toHaveCount(0)
})

/** Her track, loaded as a grown-up does; and the singer's voice, on the same page. */
async function withTrack(page: Page, d: SaveData): Promise<void> {
  await seedSave(page, d)
  await page.goto('./#/today')
  await holdGate(page)
  await tap(page.getByRole('button', { name: 'Her track' }))
  await page.locator('input[type="file"][name="track"]').setInputFiles({ name: 'practice-track.wav', mimeType: 'audio/wav', buffer: wav(SECONDS, beat) })
  await expect(page.locator('.track-file')).toContainText('practice-track.wav')
}
async function addVoice(page: Page): Promise<void> {
  await page.locator('input[type="file"][name="guide"]').setInputFiles({ name: 'guide-voice.wav', mimeType: 'audio/wav', buffer: wav(SECONDS, voiceAt) })
  await tap(page.getByRole('button', { name: /voice on its own|that’s right/ }).first())
  await expect(page.locator('.guide-status')).toHaveAttribute('data-state', 'ready', { timeout: 30_000 })
}
async function withVoice(page: Page, d: SaveData): Promise<void> {
  await withTrack(page, d)
  await addVoice(page)
  await tap(page.getByRole('button', { name: 'Done' }))
  await tap(page.getByRole('button', { name: 'Tunes for singing' }))
}

test('with the singer’s voice as a file, the app finds the tunes by itself and she gets what is kept', async ({ page }) => {
  test.setTimeout(150_000)
  const d = setUpSave()
  // The part ends with the words it began with, to another tune.
  d.sections[0].lines[3].lyric = d.sections[0].lines[0].lyric
  await withVoice(page, d)
  const part = page.locator('.tune-part').first()
  await expect(page.getByText('The app found a tune for 12 of 12 lines.')).toBeVisible({ timeout: 60_000 })
  await checkScreen(page, 'grownup', 'Tunes for singing, found')
  // Found is not kept: she has nothing yet.
  expect((await readSave(page)).sections.flatMap((s) => s.lines).filter((l) => l.tune)).toEqual([])
  // Nor can it be kept before somebody has listened: stopped half way, only the lines that were played.
  await expect(part.getByRole('button', { name: /^Keep/ })).toHaveCount(0)
  await tap(part.getByRole('button', { name: 'Play this part' }))
  await expect(part.locator('[data-line].is-now')).toHaveCount(1, { timeout: 15_000 })
  await expect(row(page, 'verse1-l2')).toHaveClass(/is-now/, { timeout: 15_000 })
  await tap(part.getByRole('button', { name: 'Stop' }))
  await expect(part.getByRole('button', { name: 'Keep the line' })).toBeVisible()
  await tap(part.getByRole('button', { name: 'Play this part' }))
  await expect(part.getByRole('button', { name: 'Keep this part' })).toBeVisible({ timeout: 30_000 })
  await checkScreen(page, 'grownup', 'Tunes for singing, heard')
  await tap(part.getByRole('button', { name: 'Keep this part' }))
  await expect(part.getByText('4 of 4 lines kept')).toBeVisible()
  const { sections } = await readSave(page)
  sections[0].lines.forEach((l, i) => expect(l.tune!.notes.map((n) => n[2]), l.id).toEqual(TUNES[i]))
  expect(sections[0].lines[1].tune).toMatchObject({ by: 'voice', on: 'file:practice-track.wav:27' })
  expect(sections[1].lines.some((l) => l.tune)).toBe(false)

  // One line by itself: not before it was heard to the end, and the other parts stop for it.
  const next = page.locator('.tune-part').nth(1)
  const line = row(page, sections[1].lines[0].id)
  await tap(line.getByRole('button').first())
  await expect(line.getByRole('button', { name: 'Keep it' })).toBeDisabled()
  await expect(line.getByText('Hear it to the end, then you can keep it.')).toBeVisible()
  await tap(line.getByRole('button', { name: 'Hear it' }))
  await expect(line.getByRole('button', { name: 'Keep it' })).toBeEnabled()
  await tap(line.getByRole('button', { name: 'Keep it' }))
  await expect(next.getByText('1 of 4 lines kept')).toBeVisible()
  await tap(part.getByRole('button', { name: 'Play this part' }))
  await expect(part.getByRole('button', { name: 'Stop' })).toBeVisible()
  await tap(next.getByRole('button', { name: 'Play this part' }))
  await expect(next.getByRole('button', { name: 'Stop' })).toBeVisible()
  await expect(part.getByRole('button', { name: 'Play this part' })).toBeVisible()
  await tap(next.getByRole('button', { name: 'Stop' }))
  await page.goto('./#/sing/sec-1')
  await expect(page.locator('.sing-count')).toHaveText('Line 1 of 4')
})

test('lines only spread evenly are not looked at; once tapped along, the app looks by itself', async ({ page }) => {
  test.setTimeout(180_000)
  const d = setUpSave({ sections: 1 })
  // As Set up leaves them: the part's start and end tapped, its lines a first guess.
  d.sections[0].lines.forEach((l, i) => (l.time = [2, 3.75, 5.5, 7.25][i]))
  await withVoice(page, d)
  await expect(page.getByText('To find the tunes by itself, the app needs to know when each line starts. Tap along once with her track, in Sections.')).toBeVisible()
  await expect(page.locator('.tunes-working')).toHaveCount(0)
  await expect(page.locator('.tune-line__state').first()).toHaveText('No tune')
  await checkScreen(page, 'grownup', 'Tunes for singing, before the lines are timed')
  await tap(page.getByRole('button', { name: 'Sections', exact: true }))
  await page.goto('./#/grownups/section/sec-1')
  await page.getByLabel('Tap-along speed').selectOption('1')
  await tap(page.getByRole('button', { name: 'Start tap-along' }))
  const next = page.getByRole('button', { name: 'Next line' })
  await expect(next).toBeVisible({ timeout: 15_000 })
  for (const at of [2.4, 4, 5.6, 7.2]) {
    await page.waitForFunction((t) => (document.querySelector('audio')?.currentTime ?? 99) >= t + 0.1, at, { timeout: 20_000 })
    await next.dispatchEvent('click')
  }
  await expect(page.locator('.tapalong-done')).toBeVisible()
  expect((await readSave(page)).sections[0].guessed).toBe(false)
  await page.goto('./#/grownups/tunes')
  await expect(page.getByText(/^The app found a tune for \d of 4 lines/)).toBeVisible({ timeout: 60_000 })
  // Tapped along again later, it looks again: what it had found was cut at the old places.
  await page.goto('./#/grownups/section/sec-1')
  await tap(page.getByRole('button', { name: 'Start tap-along' }))
  await expect(next).toBeVisible({ timeout: 15_000 })
  await next.dispatchEvent('click')
  await tap(page.getByRole('button', { name: 'Stop', exact: true }))
  await page.goto('./#/grownups/tunes')
  await expect(page.locator('.tunes-working')).toBeVisible()
})

test('no key and no microphone is left on, however it is tapped', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __tones: number }
    w.__tones = 0
    const start = OscillatorNode.prototype.start
    OscillatorNode.prototype.start = function (this: OscillatorNode, ...at: [number?]) {
      w.__tones++
      this.addEventListener('ended', () => w.__tones--)
      return start.apply(this, at)
    }
    // The iPad takes its time to ask.
    const ask = MediaDevices.prototype.getUserMedia
    MediaDevices.prototype.getUserMedia = async function (this: MediaDevices, asked?: MediaStreamConstraints) {
      if (!asked?.video) await new Promise((r) => setTimeout(r, 500))
      return ask.call(this, asked)
    }
  })
  const tones = () => page.evaluate(() => (window as unknown as { __tones: number }).__tones)
  const d = setUpSave()
  await seedSave(page, d)
  await page.goto('./#/today')
  await holdGate(page)
  await tap(page.getByRole('button', { name: 'Tunes for singing' }))
  const first = row(page, d.sections[0].lines[0].id)
  await tap(first.getByRole('button').first())
  await tap(first.getByRole('button', { name: 'Tap it on the keys' }))
  // The other keys come while one is still down: it is let go, and counts.
  await page.getByRole('button', { name: 'D4', exact: true }).dispatchEvent('pointerdown')
  await page.waitForTimeout(300)
  await tap(first.getByRole('button', { name: 'Higher keys' }))
  await expect.poll(tones).toBe(0)
  await expect(first.locator('.tune__box')).toHaveCount(1)
  // Closed while one is down.
  await page.getByRole('button', { name: 'D5', exact: true }).dispatchEvent('pointerdown')
  await expect.poll(tones).toBeGreaterThan(0)
  await tap(first.getByRole('button').first())
  await expect.poll(tones).toBe(0)

  // Sing it, tapped twice; then closed while the iPad is still asking.
  await tap(first.getByRole('button').first())
  await first.getByRole('button', { name: 'Sing it' }).dispatchEvent('click')
  await first.getByRole('button', { name: 'Sing it' }).dispatchEvent('click')
  await expect(first.getByText('Sing the line now')).toBeVisible()
  await expect.poll(() => mic(page)).toMatchObject({ asked: 2, open: 1 })
  await first.getByRole('button', { name: 'Sing it' }).dispatchEvent('click')
  await tap(first.getByRole('button').first())
  await page.waitForTimeout(900)
  expect(await mic(page)).toMatchObject({ asked: 3, open: 0 })

  await tap(page.locator('.topbar').getByRole('button', { name: 'Done' }))
  const box = page.locator('.mic-test')
  await box.getByRole('button', { name: 'Test the microphone' }).dispatchEvent('click')
  await box.getByRole('button', { name: 'Test the microphone' }).dispatchEvent('click')
  await expect(box.locator('.mic-test-result')).toContainText('for a few seconds')
  await expect.poll(() => mic(page)).toMatchObject({ asked: 5, open: 1 })
  // Taken away half way: that is what it says, and goes on saying.
  await loseMic(page)
  await expect(box.locator('.mic-test-result')).toHaveAttribute('data-result', 'refused')
  await page.waitForTimeout(4500)
  await expect(box.locator('.mic-test-result')).toHaveAttribute('data-result', 'refused')
  expect(await mic(page)).toMatchObject({ open: 0 })
})

test('test the microphone', async ({ page }) => {
  await seedSave(page, setUpSave())
  await page.goto('./#/today')
  await holdGate(page)
  const box = page.locator('.mic-test')
  await tap(box.getByRole('button', { name: 'Test the microphone' }))
  await expect(box.locator('.mic-test-result')).toContainText('for a few seconds')
  await sing(page, [[0.2, 3, 64]])
  await expect(box.locator('.mic-test-result')).toHaveAttribute('data-result', 'well', { timeout: 15_000 })
  expect(await mic(page)).toMatchObject({ asked: 1, open: 0 })
  await checkScreen(page, 'grownup', 'Test the microphone')
})
