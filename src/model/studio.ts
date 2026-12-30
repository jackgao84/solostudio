/**
 * Hearing her singing back (version 1.16). It puts her voice and her track together in time and at an even
 * loudness, and with "Studio sound" on it does what a studio would: less of the room between phrases, soft
 * parts and loud parts nearer each other, softer s-sounds, a warmer tone, a little echo and two faint doubles
 * behind her. It never moves her notes, and it never says how she sang.
 *
 * The one rule: it may never make a recording worse. A soft note is never taken for noise; where the music got
 * into the microphone and can't be taken out well, her recording is played as it is, because the music is in it
 * once already. Pure samples in and out (no Web Audio), so it runs in a worker and the checks can read it.
 */
import { biquad, convolve, dbOf, fft, filter, gainOf, quantile, rms, type Biquad } from './dsp'
import { seeded } from './rng'
import { heardDelay, takeTrackOut } from './take-line-up'

export const STUDIO = {
  /** A recording longer than this is lined up by this much of it, and gets no Studio sound: the iPad has too little memory, and it would take too long (seconds). */
  longest: 120,
  /** How late a voice is when nobody knows (seconds). */
  guess: 0.06,
  /** How loud it all ends up (LUFS), and the highest peak (dB). */
  loudness: -16,
  peak: -1.5,
  /** Her voice over her track, in dB. */
  over: 4,
  /** Neither she nor the whole is ever turned up by more than this (dB). */
  most: 40,
  /** What rings on after the part ends, and how long her last note may still go on (seconds). */
  after: 1.2,
  lastNote: 0.7,

  /** Somebody is there if the sound is this many dB over the room for this share of the time, or this many seconds: one line of a long part. */
  there: 10,
  thereShare: 0.04,
  thereSeconds: 1,
  /** From YouTube: the music is in the microphone if it makes the room this many dB louder before she starts... */
  louder: 4,
  /** ...or, when she starts at once, if her quietest moments are this many dB louder than the room. */
  louderAfter: 10,
  /**
   * What is left of the music, once taken out, must be this far under her (dB): nearer, it sounds twice, or a soft note of hers
   * can't be told from it. Judged where she is quietest, so it is really several dB nearer than it seems.
   */
  leftOver: -22,
  /** And the music must have been this far under her in the microphone to begin with (dB). */
  tooLoud: -6,
  /** Studio sound off: music this far under her in the microphone (dB) isn't noticed once the clean track plays with it. */
  unnoticed: -18,

  /** Rumble under this is cut (Hz): she sings above 200. */
  rumble: 110,
  /** The room under her notes comes down by at most this (dB), and by this again between phrases. */
  room: 10,
  gap: 12,
  /** A moment counts as her when it is this far over the quietest moments, or this near to her loudest (dB); this near, always. */
  overRoom: 9,
  underLoud: 45,
  alwaysHer: 20,
  /** And when it is this far over what is left of the music in the moments she is quietest (dB). */
  overMusic: 5,
  /** Phrases move this share of the way to her usual loudness, by at most this (dB). */
  share: 0.5,
  move: 6,
  /** Notes louder than usual are held back this many to one. */
  ratio: 2.5,
  /** S-sounds: above this (Hz), when they jump this far out of balance (dB), by at most this (dB). */
  sAbove: 4500,
  sOver: -13,
  sMost: 9,
  /** The echo and the doubles, in dB against her voice; how long the echo lasts (seconds). */
  echo: -15,
  echoSeconds: 1.1,
  double: -17,
}

export interface BackIn {
  /** What the microphone heard, one channel, and its samples a second. */
  take: Float32Array
  rate: number
  /** The part of her track that was played, at the same rate, one or two channels; null for YouTube. */
  music: Float32Array[] | null
  /** Seconds into the take, by the audio clock, when the music's first sample was sent to the speaker. */
  musicAt: number
  /** How late this iPad's headphones are, if known (seconds). */
  late: number | null
  /** Her own Sooner / Later (seconds), on top of whatever is found: more brings her voice sooner. */
  nudge: number
  /** Seconds into the take: nobody singing and no music; then the music, but not her yet. */
  quiet: [number, number]
  lead: [number, number]
  /** Studio sound, or her voice as it is. */
  studio: boolean
}

export interface BackOut {
  /**
   * Two channels, at the same rate. With a file they start with the music's first sample and go on a little after
   * its last. From YouTube they start where the take does.
   */
  channels: Float32Array[]
  /** How late her voice was taken to be, in seconds, without her nudge. */
  late: number
  /** 'heard': the music was found in the take, so it is exact. 'given': from `late`. 'guess': nobody knows. */
  by: 'heard' | 'given' | 'guess'
  /** The microphone heard the music. From YouTube, Studio sound then changes nothing: the music would be spoilt. */
  musicInTake: boolean
  /** The clean track is under her voice. If not, her recording is played by itself, and nothing can be moved. */
  withTrack: boolean
  /** Studio sound has done something to her voice. If not, it sounds the same as without. */
  touched: boolean
}

/** How much of a long recording is looked at to tell how loud the music is in it (seconds). */
const PIECE = 40

export function hearBack(x: BackIn): BackOut {
  const { rate } = x
  const take = numbers(x.take)
  const known = { late: x.late ?? STUDIO.guess, by: x.late === null ? ('guess' as const) : ('given' as const) }
  // She may sing a whole song (1.20): what can be learnt from its first two minutes is true for the rest.
  const long = Math.round(STUDIO.longest * rate)
  const isLong = take.length > long
  const studio = x.studio && take.length >= rate && !isLong
  const music = x.music?.[0]?.length ? x.music.map(numbers) : null
  if (!music) {
    const musicInTake = louderWithMusic(take, x)
    const there = isThere(take, rate)
    if (musicInTake || !studio || !there) return { channels: asItIs(take, rate, there), ...known, musicInTake, withTrack: false, touched: false }
    const longer = cut(cleanVoice(take, rate), 0, take.length + Math.round(STUDIO.after * rate))
    return { channels: together(longer, null, rate, true, true), ...known, musicInTake, withTrack: false, touched: true }
  }

  const part = music[0].length
  const began = Math.round(x.musicAt * rate)
  const track = middleOf(isLong ? music.map((c) => c.subarray(0, long)) : music)
  const found = heardDelay(track, cut(take, began, Math.min(long, take.length - began)), rate)
  const musicInTake = found.there
  const lined = { ...(found.sure ? { late: found.delay, by: 'heard' as const } : known), musicInTake }
  /** Is there anything but the room while the music plays? */
  const heard = (y: Float32Array) => isThere(y, rate, began, began + part)
  // Her recording by itself, from the music's first sample on: the music is in it already.
  const alone = () => ({ channels: asItIs(place(take, began + Math.round(found.delay * rate), part, rate), rate, true), ...lined, withTrack: false, touched: false })
  // With the clean track. Where the music was heard, the two stay exactly together.
  const withTrack = (voice: Float32Array, there: boolean) => {
    const inTime = place(voice, began + Math.round((lined.late + x.nudge) * rate), part, rate)
    return { channels: together(inTime, music, rate, studio, there), ...lined, withTrack: true, touched: studio && there }
  }

  const piece = () => {
    const from = long - PIECE * rate
    return takeTrackOut(take.subarray(from, from + PIECE * rate), track, rate, x.musicAt + found.delay - from / rate)
  }

  // Nobody, and no music to speak of: the clean track is all there is to hear, and her recording isn't turned up.
  if (!heard(take)) return withTrack(take, false)
  if (!musicInTake) return withTrack(studio ? cleanVoice(take, rate) : take, true)
  // In there, but moving about, or in two places at once: nothing can be laid on top of it.
  if (!found.sure) return alone()
  // A long one is judged by the last stretch of those two minutes.
  const { left, music: its } = isLong ? piece() : takeTrackOut(take, track, rate, x.musicAt + found.delay)
  // Only the music was heard, and it came out: the same again. (From a speaker so loud that some stays in, her recording is played.)
  if (!isLong && !heard(left)) return withTrack(left, false)
  // How loud the microphone heard the music, against her.
  const under = loudness([its], rate) - loudness([left], rate)
  if (!studio) return under > STUDIO.unnoticed ? alone() : withTrack(take, true)
  if (under > STUDIO.tooLoud || under + leftBehind(evened(levels(left, rate).at), evened(levels(its, rate).at)) > STUDIO.leftOver) return alone()
  return withTrack(cleanVoice(left, rate, its), true)
}

/** The samples with anything that isn't a number made silent: one of them would silence everything after it. */
const numbers = (x: Float32Array): Float32Array => (x.every(Number.isFinite) ? x : x.map((v) => (Number.isFinite(v) ? v : 0)))

/**
 * Both sides of the music as one. In some backing tracks made by taking a singer out, one side is the other upside
 * down: together they are silence, though the room heard them well. One side then stands for both.
 */
function middleOf(music: readonly Float32Array[]): Float32Array {
  if (music.length < 2) return music[0]
  const both = music[0].map((v, i) => (v + (music[1][i] || 0)) / 2)
  return rms(both) > rms(music[0]) * 0.1 ? both : music[0]
}

/** `n` samples of x from `from` on; silence where there are none. */
function cut(x: Float32Array, from: number, n: number): Float32Array {
  const out = new Float32Array(Math.max(0, n))
  const a = Math.max(0, from)
  if (a < x.length && from + out.length > a) out.set(x.subarray(a, Math.min(x.length, from + out.length)), a - from)
  return out
}

/**
 * Her voice from where the music starts, and out over her last note once the part (this many samples) has ended. It may
 * start in the middle of a note, so it comes in over a hundredth of a second: the echo would repeat a click.
 */
function place(x: Float32Array, from: number, part: number, rate: number): Float32Array {
  const out = cut(x, from, part + Math.round(STUDIO.after * rate))
  const first = Math.round(rate * 0.01)
  for (let i = 0; i < first && i < out.length; i++) out[i] *= i / first
  const last = STUDIO.lastNote * rate
  for (let i = part; i < out.length; i++) out[i] *= i - part < last ? 0.5 + 0.5 * Math.cos((Math.PI * (i - part)) / last) : 0
  return out
}

/** Every 5 ms: how loud it is where voices are (dB). */
function levels(x: Float32Array, rate: number): { at: Float32Array; hop: number } {
  const hop = Math.max(1, Math.round(rate * 0.005))
  const y = filter(x, [biquad('high', rate, 180), biquad('low', rate, Math.min(6000, rate * 0.45))])
  return { at: Float32Array.from({ length: Math.ceil(x.length / hop) }, (_, i) => dbOf(rms(y, i * hop, Math.min(y.length, (i + 1) * hop)))), hop }
}

/**
 * The same, evened over the 155 ms around each: long enough that one drum hit left over isn't taken for her, short
 * enough that a quick soft note isn't lost.
 */
function evened(at: Float32Array): Float32Array {
  const power = at.map((v) => 10 ** (v / 10))
  return at.map((_, i) => {
    const some = power.subarray(Math.max(0, i - 15), i + 16)
    return 10 * Math.log10(some.reduce((a, b) => a + b, 0) / some.length + 1e-18)
  })
}

/** How loud the room is in its quietest moments (dB). Dead silence (a microphone not yet awake, a block that never came) says nothing about it. */
const roomIn = (at: Float32Array, share: number): number => quantile(at.filter((v) => v > -120), share)

/** How loud what is left of the music is against what was taken out (dB): only the moments she is quietest can tell. */
function leftBehind(left: Float32Array, music: Float32Array): number {
  const playing = quantile(music, 0.95) - 25
  return quantile(
    left.map((v, i) => (music[i] > playing ? v - music[i] : NaN)).filter((v) => !Number.isNaN(v)),
    0.1,
  )
}

/**
 * Anybody there at all between these two samples, or only the room, as it is in the quietest moments of the whole take?
 * A silent take must not have its hiss turned up to the loudness of a voice.
 */
function isThere(x: Float32Array, rate: number, from = 0, to = x.length): boolean {
  const { at, hop } = levels(x, rate)
  const over = roomIn(at, 0.05) + STUDIO.there
  const some = at.subarray(Math.max(0, Math.floor(from / hop)), Math.max(0, Math.ceil(to / hop)))
  const needed = Math.min(some.length * STUDIO.thereShare, (STUDIO.thereSeconds * rate) / hop)
  return some.length > 0 && some.filter((v) => v > over).length >= needed
}

/**
 * From YouTube the app has nothing to compare with. The music is in the take when the room is clearly louder with it.
 * With nothing to go by it is taken to be there: that only means her recording is left alone.
 */
function louderWithMusic(take: Float32Array, x: BackIn): boolean {
  const lv = levels(take, x.rate).at
  const part = ([a, b]: readonly [number, number], share: number) => {
    const some = lv.subarray(Math.max(0, Math.round(a * 200)), Math.max(0, Math.round(b * 200)))
    // Less than 0.3 s says nothing.
    return some.length >= 60 ? quantile(some, share) : NaN
  }
  const quiet = part(x.quiet, 0.3)
  const lead = part(x.lead, 0.75)
  if (!Number.isNaN(quiet) && !Number.isNaN(lead)) return lead - quiet > STUDIO.louder
  // Not the last two seconds: the music has stopped by then.
  const after = part([Math.max(x.quiet[1], x.lead[1]), take.length / x.rate - 2], 0.05)
  return !(after - quiet <= STUDIO.louderAfter)
}

// ---- loudness ----

/** The weighting loudness is measured with (ITU-R BS.1770), at any rate. */
function weighted(x: Float32Array, rate: number): Float32Array {
  const shelf = (): Biquad => {
    const k = Math.tan((Math.PI * 1681.974450955533) / rate)
    const q = 0.7071752369554196
    const high = 10 ** (3.999843853973347 / 20)
    const mid = high ** 0.4996667741545416
    const a = 1 + k / q + k * k
    return [(high + (mid * k) / q + k * k) / a, (2 * (k * k - high)) / a, (high - (mid * k) / q + k * k) / a, (2 * (k * k - 1)) / a, (1 - k / q + k * k) / a]
  }
  const cutLow = (): Biquad => {
    const k = Math.tan((Math.PI * 38.13547087602444) / rate)
    const q = 0.5003270373238773
    const a = 1 + k / q + k * k
    return [1, -2, 1, (2 * (k * k - 1)) / a, (1 - k / q + k * k) / a]
  }
  return filter(x, [shelf(), cutLow()])
}

/**
 * How loud a sound is, in LUFS, leaving out its silences; -Infinity when it is all silence. One channel counts as it
 * will be heard, out of both speakers.
 */
export function loudness(channels: readonly Float32Array[], rate: number): number {
  const n = channels[0]?.length ?? 0
  const step = Math.round(rate * 0.1)
  const tenths = new Float64Array(Math.ceil(n / step))
  for (const c of channels) {
    const y = weighted(c, rate)
    for (let i = 0; i < n; i++) tenths[Math.floor(i / step)] += (y[i] * y[i] * (channels.length === 1 ? 2 : 1)) / step
  }
  const blocks: number[] = []
  for (let i = 0; i + 4 <= Math.max(4, tenths.length); i++) blocks.push(((tenths[i] || 0) + (tenths[i + 1] || 0) + (tenths[i + 2] || 0) + (tenths[i + 3] || 0)) / 4)
  const inDb = (power: number) => -0.691 + 10 * Math.log10(power + 1e-20)
  const middle = (xs: number[]) => inDb(xs.reduce((a, b) => a + b, 0) / xs.length)
  const some = blocks.filter((b) => inDb(b) > -70)
  if (!some.length) return -Infinity
  return middle(some.filter((b) => inDb(b) > middle(some) - 10))
}

// ---- cleaning her voice ----

/** Her voice, with less of the room in it and evened out. `music` is what was taken out of it, when something was: some is always left. */
export function cleanVoice(take: Float32Array, rate: number, music: Float32Array | null = null): Float32Array {
  // A steep cut: two filters, one after the other.
  const whole = filter(take, [biquad('high', rate, STUDIO.rumble, 0.541), biquad('high', rate, STUDIO.rumble, 1.307)])
  const x = lessRoom(whole, rate, music)
  const { on, hop } = betweenPhrases(x, rate, music && moreThanMusic(whole, music, rate))
  softerS(x, rate)
  const usual = evenPhrases(x, rate, on, hop)
  evenNotes(x, rate, usual + 2)
  return x
}

/**
 * The room's own sound, learnt from the quietest moments, taken down under her: frequency by frequency, and never by
 * more than STUDIO.room. What is left of the music counts as room too, as loud as it was in the moments she is quiet.
 */
function lessRoom(x: Float32Array, rate: number, music: Float32Array | null): Float32Array {
  let size = 256
  while (size < rate * 0.04) size *= 2
  const hop = size / 4
  const bins = size / 2 + 1
  const frames = Math.ceil(x.length / hop) + 3
  const window = Float64Array.from({ length: size }, (_, i) => Math.sin((Math.PI * (i + 0.5)) / size))
  const re = new Float64Array(size)
  const im = new Float64Array(size)
  const [hers, herTurn] = [new Float64Array(bins), new Float64Array(bins)]
  const power = new Float64Array(bins)
  const other = new Float64Array(bins)
  /** Her sound at frame f, frequency by frequency, its strength, and that of the music taken out of it. Both go through one FFT. */
  const strengths = (f: number) => {
    const s = (f - 3) * hop
    for (let i = 0; i < size; i++) {
      re[i] = (x[s + i] || 0) * window[i]
      im[i] = music ? (music[s + i] || 0) * window[i] : 0
    }
    fft(re, im)
    for (let k = 0; k < bins; k++) {
      const j = (size - k) % size
      hers[k] = (re[k] + re[j]) / 2
      herTurn[k] = (im[k] - im[j]) / 2
      power[k] = hers[k] ** 2 + herTurn[k] ** 2
      other[k] = ((im[k] + im[j]) ** 2 + (re[j] - re[k]) ** 2) / 4
    }
  }

  // The quietest moments that aren't dead silence: close to the very quietest, so soft singing is never learnt as room.
  const loud = new Float64Array(frames)
  for (let f = 0; f < frames; f++) {
    const s = (f - 3) * hop
    for (let i = 0; i < size; i++) loud[f] += ((x[s + i] || 0) * window[i]) ** 2
  }
  const live = loud.filter((v) => v > size * 1e-12)
  const limit = Math.min(quantile(live, 0.1), quantile(live, 0.02) * 2.5)
  const room = new Float64Array(bins)
  let some = 0
  for (let f = 0; f < frames; f++) {
    if (!(loud[f] > size * 1e-12 && loud[f] <= limit)) continue
    some++
    strengths(f)
    for (let k = 0; k < bins; k++) room[k] += power[k]
  }
  for (let k = 0; k < bins; k++) room[k] = (room[k] / Math.max(1, some)) * 1.6
  const share = music ? shareLeft(strengths, power, other, frames, size, rate) : null

  const out = new Float32Array(x.length)
  const before = new Float64Array(bins)
  const gain = new Float64Array(bins)
  const least = gainOf(-STUDIO.room)
  for (let f = 0; f < frames; f++) {
    strengths(f)
    for (let k = 0; k < bins; k++) {
      const over = power[k] / (room[k] + (share ? share[k] * other[k] : 0) + 1e-20)
      // Mostly what it was a moment ago: this is what keeps the leftover hiss from twinkling.
      const worth = 0.94 * before[k] + 0.06 * Math.max(0, over - 1)
      const g = worth / (1 + worth)
      gain[k] = Math.max(least, g)
      before[k] = g * g * over
    }
    for (let k = 0; k < bins; k++) {
      const g = (gain[Math.max(0, k - 1)] + 2 * gain[k] + gain[Math.min(bins - 1, k + 1)]) / 4
      const j = (size - k) % size
      re[k] = re[j] = hers[k] * g
      im[k] = herTurn[k] * g
      im[j] = -im[k]
    }
    fft(re, im, true)
    const s = (f - 3) * hop
    for (let i = Math.max(0, -s); i < size && s + i < out.length; i++) out[s + i] += (re[i] * window[i]) / 2
  }
  return out
}

/** How much of the music taken out is still in there, at each frequency (as a share of its strength): judged where she is quietest. */
function shareLeft(strengths: (f: number) => void, power: Float64Array, other: Float64Array, frames: number, size: number, rate: number): Float64Array {
  // In bands a third of an octave wide.
  const bandOf = Int32Array.from(power, (_, k) => Math.max(0, Math.min(23, Math.round(3 * Math.log2(((k || 1) * rate) / size / 100)))))
  const mine = Array.from({ length: 24 }, () => new Float32Array(frames))
  const its = Array.from({ length: 24 }, () => new Float32Array(frames))
  for (let f = 0; f < frames; f++) {
    strengths(f)
    for (let k = 1; k < power.length; k++) {
      mine[bandOf[k]][f] += power[k]
      its[bandOf[k]][f] += other[k]
    }
  }
  const shares = its.map((t, b) => {
    const usual = t.reduce((a, v) => a + v, 0) / frames
    const ratios = mine[b].map((v, f) => (t[f] > usual * 0.3 ? v / t[f] : NaN)).filter((v) => !Number.isNaN(v))
    return usual > 0 && ratios.length ? Math.min(0.35, quantile(ratios, 0.15) * 1.5) : 0
  })
  return Float64Array.from(power, (_, k) => shares[bandOf[k]])
}

/** x turned up or down by `db`, given every `hop` samples, going smoothly from one to the next. */
function follow(x: Float32Array, db: Float32Array, hop: number): void {
  let a = gainOf(db[0] ?? 0)
  for (let j = 0; j * hop < x.length; j++) {
    const b = gainOf(db[Math.min(db.length - 1, j + 1)])
    for (let i = 0; i < hop && j * hop + i < x.length; i++) x[j * hop + i] *= a + ((b - a) * i) / hop
    a = b
  }
}

/** Every 5 ms: is there more here than what is left of the music? Asked before the room is taken down: that would leave the leftovers less alike. */
function moreThanMusic(x: Float32Array, music: Float32Array, rate: number): Uint8Array {
  const hers = evened(levels(x, rate).at)
  const its = evened(levels(music, rate).at)
  const over = leftBehind(hers, its) + STUDIO.overMusic
  return Uint8Array.from(hers, (v, i) => (v >= its[i] + over ? 1 : 0))
}

/** Quieter between phrases. It opens a little before she starts and stays open a while after she stops. `hers`: the only moments that can be her. */
function betweenPhrases(x: Float32Array, rate: number, hers: Uint8Array | null): { on: Uint8Array; hop: number } {
  const { at, hop } = levels(x, rate)
  const room = roomIn(at, 0.02)
  // Her loudest: of the whole take, or when she sang only a little of it, of the moments there is anybody.
  const loud = Math.max(quantile(at, 0.95), quantile(at.filter((v) => v > room + STUDIO.there), 0.9) || -Infinity)
  const open = Math.min(loud - STUDIO.alwaysHer, Math.max(room + STUDIO.overRoom, loud - STUDIO.underLoud))
  const on = new Uint8Array(at.length)
  for (let i = 0; i < at.length; i++) if (at[i] > open && !(hers && !hers[i])) on.fill(1, Math.max(0, i - 5), i + 40)
  const db = new Float32Array(at.length)
  let v = on[0] ? 0 : -STUDIO.gap
  for (let i = 0; i < at.length; i++) {
    v = on[i] ? Math.min(0, v + STUDIO.gap / 4) : Math.max(-STUDIO.gap, v - STUDIO.gap / 40)
    db[i] = v
  }
  follow(x, db, hop)
  return { on, hop }
}

/** S-sounds: when the top jumps out of balance with her voice, the top alone comes down. The two halves add back up to the same sound. */
function softerS(x: Float32Array, rate: number): void {
  if (STUDIO.sAbove > rate * 0.4) return
  const top = filter(x, [biquad('high', rate, STUDIO.sAbove), biquad('high', rate, STUDIO.sAbove)])
  const rest = filter(x, [biquad('low', rate, STUDIO.sAbove), biquad('low', rate, STUDIO.sAbove)])
  const ahead = Math.round(rate * 0.002)
  const speed = (seconds: number) => 1 - Math.exp(-1 / (seconds * rate))
  const [fast, slow, down, up] = [speed(0.003), speed(0.25), speed(0.0015), speed(0.035)]
  let s = 0
  let voice = 1e-9
  let g = 0
  for (let i = 0; i < x.length; i++) {
    const h = top[Math.min(x.length - 1, i + ahead)]
    s += (h * h - s) * fast
    const v = rest[i] * rest[i]
    if (v > voice * 0.05) voice += (v - voice) * slow
    const want = Math.max(0, Math.min(STUDIO.sMost, (10 * Math.log10((s + 1e-12) / (voice + 1e-12)) - STUDIO.sOver) * 0.8))
    g += (want - g) * (want > g ? down : up)
    x[i] = rest[i] + top[i] * gainOf(-g)
  }
}

/** Soft phrases and loud ones nearer each other, slowly, and never in a gap. Gives back her usual loudness. */
function evenPhrases(x: Float32Array, rate: number, on: Uint8Array, hop: number): number {
  const y = weighted(x, rate)
  const power = Float64Array.from(on, (_, i) => rms(y, i * hop, Math.min(y.length, (i + 1) * hop)) ** 2)
  const phrase = new Float32Array(on.length).fill(NaN)
  const wide = 40
  let sum = 0
  let count = 0
  for (let i = -wide; i < on.length; i++) {
    const comes = i + wide
    const goes = i - wide - 1
    if (comes < on.length && on[comes]) {
      sum += power[comes]
      count++
    }
    if (goes >= 0 && on[goes]) {
      sum -= power[goes]
      count--
    }
    if (i >= 0 && on[i] && count > 20) phrase[i] = 10 * Math.log10(Math.max(0, sum) / count + 1e-12)
  }
  const sung = phrase.filter((v) => !Number.isNaN(v))
  if (!sung.length) return 0
  const usual = quantile(sung, 0.6)
  const db = new Float32Array(on.length)
  let to = 0
  let v = 0
  for (let i = 0; i < on.length; i++) {
    if (!Number.isNaN(phrase[i])) to = Math.max(-STUDIO.move, Math.min(STUDIO.move, (usual - phrase[i]) * STUDIO.share))
    v += (to - v) * 0.03
    db[i] = v
  }
  follow(x, db, hop)
  return usual
}

/** Notes louder than `over` (dB) are held back, softly: quick to take hold, slower to let go. */
function evenNotes(x: Float32Array, rate: number, over: number): void {
  const ahead = Math.round(rate * 0.002)
  const keep = (seconds: number) => Math.exp(-1 / (seconds * rate))
  const [middle, take, letGo] = [keep(0.004), keep(0.004), keep(0.09)]
  const bend = 8
  const less = 1 - 1 / STUDIO.ratio
  let e = 0
  let g = 0
  for (let i = 0; i < x.length; i++) {
    const v = x[Math.min(x.length - 1, i + ahead)]
    e = middle * e + (1 - middle) * v * v
    const d = 10 * Math.log10(e + 1e-12) - over
    const want = d < -bend / 2 ? 0 : d > bend / 2 ? d * less : (less * (d + bend / 2) ** 2) / (2 * bend)
    const k = want > g ? take : letGo
    g = k * g + (1 - k) * want
    x[i] *= gainOf(-g)
  }
}

// ---- putting it together ----

/** Her recording left alone: only as loud as everything else is. `there`: there is more in it than the room. */
function asItIs(x: Float32Array, rate: number, there: boolean): Float32Array[] {
  return finish([Float32Array.from(x), Float32Array.from(x)], rate, there)
}

/** Her voice with the music (or by itself), in two channels. `there`: she is in it at all. */
function together(voice: Float32Array, music: readonly Float32Array[] | null, rate: number, studio: boolean, there: boolean): Float32Array[] {
  const v = filter(voice, studio ? tone(rate) : [])
  const its = music ? loudness(music, rate) : -Infinity
  // With no music there is nothing to hold her against: `finish` gives her the right loudness.
  const want = Number.isFinite(its) ? its + STUDIO.over - loudness([v], rate) : 0
  const gain = there && Number.isFinite(want) ? gainOf(Math.min(STUDIO.most, want)) : 1
  for (let i = 0; i < v.length; i++) v[i] *= gain
  const out = [Float32Array.from(v), Float32Array.from(v)]
  if (studio) behind(out, v, rate)
  if (music) {
    // Room for her words: a little less of the music where they are.
    const dip = studio ? [biquad('peak', rate, 2800, 0.7, -2)] : []
    out.forEach((o, c) => {
      const m = filter(music[Math.min(c, music.length - 1)], dip)
      const edge = Math.round(rate * 0.005)
      for (let i = 0; i < m.length && i < o.length; i++) o[i] += m[i] * Math.min(1, i / edge, (m.length - i) / edge)
    })
  }
  return finish(out, rate, there || Number.isFinite(its))
}

/** Warmer: a little less boxiness, a little more of her words and air. */
function tone(rate: number): Biquad[] {
  const steps = [biquad('peak', rate, 350, 0.9, -2.5), biquad('peak', rate, 3400, 0.8, 2.5)]
  return rate > 24000 ? [...steps, biquad('highShelf', rate, 9000, 0.7, 2)] : steps
}

/** Adds the echo of a room, and two faint doubles of her, one to each side and a few hundredths of a second behind. */
function behind(out: Float32Array[], voice: Float32Array, rate: number): void {
  const wet = filter(voice, [biquad('high', rate, 280, 0.7)])
  const doubles = [
    { late: 0.019, sway: 0.31, sides: [0.97, 0.23] },
    { late: 0.027, sway: 0.23, sides: [0.23, 0.97] },
  ]
  const g = gainOf(STUDIO.double)
  out.forEach((o, c) => {
    const echo = convolve(wet, echoOf(rate, c))
    for (let i = 0; i < o.length; i++) o[i] += echo[i]
  })
  for (const d of doubles)
    for (let i = 0; i < voice.length; i++) {
      // The delay sways, so it is never quite the same voice. Between samples: a curve through the four nearest.
      const at = i - (d.late + 0.0013 * Math.sin((2 * Math.PI * d.sway * i) / rate)) * rate
      const j = Math.floor(at)
      if (j < 1 || j + 2 >= voice.length) continue
      const u = at - j
      const [p, q, r, s] = [voice[j - 1], voice[j], voice[j + 1], voice[j + 2]]
      const y = q + 0.5 * u * (r - p + u * (2 * p - 5 * q + 4 * r - s + u * (3 * (q - r) + s - p)))
      out[0][i] += y * g * d.sides[0]
      out[1][i] += y * g * d.sides[1]
    }
}

/** A made room for one ear: noise that fades and gets darker, starting a moment after her. */
function echoOf(rate: number, ear: number): Float32Array {
  const rand = seeded(91 + ear)
  const wait = Math.round(0.018 * rate)
  const h = new Float32Array(wait + Math.round(STUDIO.echoSeconds * 1.1 * rate))
  let dark = 0
  let all = 0
  for (let i = wait; i < h.length; i++) {
    const t = (i - wait) / rate
    const noise = Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand())
    dark += Math.max(0.08, 0.75 * Math.exp(-t * 2.2)) * (noise - dark)
    h[i] = dark * Math.exp((-6.9 * t) / STUDIO.echoSeconds) * Math.min(1, t / 0.012)
    all += h[i] * h[i]
  }
  const g = gainOf(STUDIO.echo) / Math.sqrt(all)
  return h.map((v) => v * g)
}

/** The right loudness, soft ends, and no peak over the top. `something`: there is something to hear; a silent room isn't turned up. */
function finish(out: Float32Array[], rate: number, something: boolean): Float32Array[] {
  const now = something ? loudness(out, rate) : -Infinity
  const gain = Number.isFinite(now) ? gainOf(Math.min(STUDIO.most, STUDIO.loudness - now)) : 1
  const edge = Math.round(rate * 0.01)
  for (const o of out) for (let i = 0; i < o.length; i++) o[i] *= gain * Math.min(1, i / edge, (o.length - 1 - i) / edge)
  holdBack(out, rate)
  return out
}

/** Nothing over STUDIO.peak: it looks 4 ms ahead, so it has turned down before the peak comes. */
function holdBack(out: Float32Array[], rate: number): void {
  const n = out[0].length
  const top = gainOf(STUDIO.peak)
  const need = new Float32Array(n).fill(1)
  // The sound goes higher between two samples than at either: three places there, each worked out from the 24 nearest.
  const between = [0.25, 0.5, 0.75].map((u) =>
    Float64Array.from({ length: 24 }, (_, j) => {
      const at = Math.PI * (j - 11 - u)
      return (Math.sin(at) / at) * (0.5 + 0.5 * Math.cos(at / 12.5))
    }),
  )
  for (const x of out)
    for (let i = 0; i < n; i++) {
      let m = Math.abs(x[i])
      if (i >= 11 && i < n - 12 && Math.max(m, Math.abs(x[i + 1])) > top * 0.5) {
        for (const near of between) {
          let v = 0
          for (let j = 0; j < 24; j++) v += near[j] * x[i - 11 + j]
          m = Math.max(m, Math.abs(v))
        }
      }
      if (m <= top) continue
      need[i] = Math.min(need[i], top / m)
      if (i + 1 < n) need[i + 1] = Math.min(need[i + 1], top / m)
    }
  const ahead = Math.max(1, Math.round(rate * 0.004))
  // The least needed over the next 4 ms, kept as a queue of lower and lower ones: never more than fit in those 4 ms.
  const room = ahead + 2
  const queue = new Int32Array(room)
  const least = new Float32Array(n)
  let head = 0
  let tail = 0
  for (let i = 0; i < n + ahead; i++) {
    if (i < n) {
      while (tail > head && need[queue[(tail - 1) % room]] >= need[i]) tail--
      queue[tail++ % room] = i
    }
    const o = i - ahead
    if (o < 0) continue
    while (queue[head % room] < o) head++
    least[o] = need[queue[head % room]]
  }
  const back = 1 - Math.exp(-1 / (0.08 * rate))
  let v = 1
  for (let i = 0; i < n; i++) least[i] = v = least[i] < v ? least[i] : v + (least[i] - v) * back
  // Smoothed over the same 4 ms.
  let sum = ahead
  for (let i = 0; i < n; i++) {
    sum += least[i] - (i >= ahead ? least[i - ahead] : 1)
    for (const x of out) x[i] *= sum / ahead
  }
}
