/**
 * Building in the body tracker (version 1.15): Google's MediaPipe pose landmarker, Apache License 2.0,
 * @mediapipe/tasks-vision and vendor/pose_landmarker_lite.task. It is changed on the way in:
 *  - it would report how it is used to its maker, every minute and when it closes: the reporting and the
 *    address it goes to are taken out;
 *  - it would look for its own files on another site: the page hands them over instead.
 * Its files are held to the very bytes this was written for, and the build stops if the code to change
 * isn't there, so an update of the tracker can't quietly bring either back.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'

/** The licence asks for changed files to say so. No address in it: the checks look for any. */
export const CHANGED = '/*! Contains MediaPipe Tasks Vision 1.5.0, (c) The MediaPipe Authors, Apache License 2.0 (body/LICENSE.txt), changed for Solo Studio: it does not report how it is used, and does not look for its files on another site. */'

/** Where its big files are served. The service worker leaves this folder alone. */
export const BODY_DIR = 'body/'

const here = (path: string) => new URL(path, import.meta.url)
const PACKAGE = './node_modules/@mediapipe/tasks-vision/'
const FILES = {
  model: { from: './vendor/pose_landmarker_lite.task', name: 'pose', ext: 'task', sha256: '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a' },
  wasm: { from: `${PACKAGE}wasm/vision_wasm_module_internal.wasm`, name: 'vision', ext: 'wasm', sha256: '9551169cf8ba633aef26ce709ec4fc9084540b119706440f66ce8f967418cf1a' },
} as const

const nameOf = (f: (typeof FILES)[keyof typeof FILES]) => `${BODY_DIR}${f.name}-${f.sha256.slice(0, 12)}.${f.ext}`

/** What the app fetches: each file's address under the app's own, and how big it is. */
export function bodyFiles(): Record<keyof typeof FILES, { file: string; size: number }> {
  const of = (f: (typeof FILES)[keyof typeof FILES]) => ({ file: nameOf(f), size: readFileSync(here(f.from)).length })
  return { model: of(FILES.model), wasm: of(FILES.wasm) }
}

function swap(code: string, from: string, to: string): string {
  if (code.split(from).length !== 2) throw new Error(`The body tracker isn't the one this was written for: expected once "${from.slice(0, 60)}"`)
  return code.replace(from, () => to)
}

/** The tracker's own code, with nothing left in it that talks to another site. */
export function silenced(code: string): string {
  let out = swap(code, 'this.h=setInterval(()=>{this.flush()},6e4)', 'this.h=void 0')
  out = swap(out, 'flush(t,e){if(this.error)', 'flush(t,e){this.j=[];if(1)t?.();else if(this.error)')
  out = swap(out, 'https://odml.pa.googleapis.com/v1/log', '')
  return swap(out, 'https://www.gstatic.com/mediapipe/tasks-{task}/1.5.0', '')
}

export function bodyTracker(opts: { files?: boolean } = {}): Plugin {
  return {
    name: 'solostudio-body-tracker',
    enforce: 'pre',
    transform(code, id) {
      if (id.includes('tasks-vision/vision_bundle.mjs')) return { code: silenced(code), map: null }
      if (id.includes('tasks-vision/wasm/vision_wasm_module_internal.js')) return { code: swap(code, 'return new URL("vision_wasm_module_internal.wasm", import.meta.url).href;', 'throw new Error("its file was not handed over");'), map: null }
      return null
    },
    generateBundle() {
      if (!opts.files) return
      for (const f of Object.values(FILES)) {
        const source = readFileSync(here(f.from))
        if (createHash('sha256').update(source).digest('hex') !== f.sha256) throw new Error(`${f.from} isn't the file this was written for`)
        this.emitFile({ type: 'asset', fileName: nameOf(f), source })
      }
      // The licence asks for these to go wherever the tracker goes.
      for (const name of ['LICENSE', 'NOTICE']) this.emitFile({ type: 'asset', fileName: `${BODY_DIR}${name}.txt`, source: readFileSync(here(PACKAGE + name)) })
    },
  }
}
