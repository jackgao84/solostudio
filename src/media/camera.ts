/**
 * The camera with its microphone (version 1.20), for filming a part and a run-through. The iPad's voice processing is
 * asked for off: it is made for phone calls, and cuts holes in singing and music. With it off the iPad may give sound
 * for the left ear only, so what is recorded is both sides mixed into one, heard in both ears.
 */
import { audioContext } from '../audio/sfx'

/** What a page that films asks the iPad for. */
export const CAMERA: MediaStreamConstraints = {
  video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
  audio: { echoCancellation: false, channelCount: 1 },
}

export interface Camera {
  /** For the preview. */
  view: MediaStream
  /** What to record: ask each time, just before recording. */
  toRecord(): MediaStream
  close(): void
}

/** The camera and the microphone, once the iPad gives them (`asked`). Call it inside the tap. Rejects when it doesn't. */
export async function openCamera(asked: Promise<MediaStream>): Promise<Camera> {
  const c = audioContext()
  // Inside the tap, before anything is waited for.
  void c?.resume().catch(() => undefined)
  const view = await asked
  // Held from the moment it starts, so these very ones are stopped later (WebKit hands out new objects for them).
  const tracks = view.getTracks()
  const sound = tracks.find((t) => t.kind === 'audio')
  let even: MediaStreamTrack | null = null
  let undo = (): void => undefined
  if (c && sound) {
    try {
      const source = c.createMediaStreamSource(new MediaStream([sound]))
      const one = new GainNode(c, { channelCount: 1, channelCountMode: 'explicit' })
      const out = c.createMediaStreamDestination()
      source.connect(one).connect(out)
      even = out.stream.getAudioTracks()[0] ?? null
      undo = () => {
        source.disconnect()
        one.disconnect()
        even?.stop()
      }
    } catch (err) {
      console.warn('[solostudio] the sound is recorded as it comes', err)
    }
  }
  return {
    view,
    // A clip with sound in one ear is better than one without any: that is what a stopped clock would give.
    toRecord: () => (even && c?.state === 'running' ? new MediaStream([...view.getVideoTracks(), even]) : view),
    close: () => {
      undo()
      for (const t of tracks) t.stop()
    },
  }
}
