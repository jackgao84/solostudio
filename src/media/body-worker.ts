/**
 * The body tracker (Google's MediaPipe pose landmarker, Apache License 2.0), in a worker of its own.
 *
 * It is sealed first (body-seal.ts): from here nothing can be sent anywhere, to any address. The page
 * hands it everything it needs, and only points on a body come back.
 */
import './body-seal'
import { PoseLandmarker, type PoseLandmarkerResult } from '@mediapipe/tasks-vision'
import '@mediapipe/tasks-vision/vision_wasm_module_internal.js'
import type { Points } from '../model/moments'

export type ToTracker =
  | { start: { model: ArrayBuffer; wasm: Blob } }
  /** One picture, and the same picture the other way round. */
  | { look: ImageBitmap; again: ImageBitmap; id: number }
export type FromTracker = { ready: true } | { id: number; at: Points | null; again: Points | null } | { failed: string }

const scope = self as unknown as Record<string, unknown> & { postMessage(m: FromTracker): void }
const makeModule = scope.ModuleFactory
/** Left and right change places in a picture the other way round. */
const OTHER = [0, 4, 5, 6, 1, 2, 3, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15, 18, 17, 20, 19, 22, 21, 24, 23, 26, 25, 28, 27, 30, 29, 32, 31]

let tracker: PoseLandmarker | null = null

/** A second body this much of the first one's size is another dancer: whose moves they are can't be told. */
const ANOTHER = 0.5
/** From the shoulders to the hips. */
const size = (p: Points): number => Math.hypot(p[11][0] + p[12][0] - p[23][0] - p[24][0], p[11][1] + p[12][1] - p[23][1] - p[24][1])

/** The one body in a picture; null when there is none, or more than one. */
function body(r: PoseLandmarkerResult): Points | null {
  const all = r.landmarks.map((b) => b.map((p) => [p.x, p.y, p.visibility])).sort((a, b) => size(b) - size(a))
  return all.length && !(all.length > 1 && size(all[1]) > size(all[0]) * ANOTHER) ? all[0] : null
}

self.onmessage = async ({ data }: MessageEvent<ToTracker>) => {
  try {
    if ('start' in data) {
      const wasm = URL.createObjectURL(data.start.wasm)
      scope.ModuleFactory = makeModule
      // Each picture by itself: two videos are looked at in turn, and one says nothing about the other.
      tracker = await PoseLandmarker.createFromOptions(
        { wasmLoaderPath: '', wasmBinaryPath: wasm },
        { baseOptions: { modelAssetBuffer: new Uint8Array(data.start.model), delegate: 'CPU' }, runningMode: 'IMAGE', numPoses: 2, canvas: new OffscreenCanvas(1, 1) },
      )
      URL.revokeObjectURL(wasm)
      return scope.postMessage({ ready: true })
    }
    const at = body(tracker!.detect(data.look))
    const flipped = at && body(tracker!.detect(data.again))
    data.look.close()
    data.again.close()
    scope.postMessage({ id: data.id, at, again: flipped && OTHER.map((j) => [1 - flipped[j][0], flipped[j][1], flipped[j][2]]) })
  } catch (e) {
    scope.postMessage({ failed: String(e).slice(0, 200) })
  }
}
