/** Mixes her recording away from the page (version 1.16), so nothing on it stands still meanwhile. See model/studio.ts. */
import { hearBack, type BackIn, type BackOut } from '../model/studio'

export type FromStudio = { out: BackOut } | { failed: string }

const scope = self as unknown as { postMessage(m: FromStudio, give?: Transferable[]): void }

self.onmessage = ({ data }: MessageEvent<BackIn>) => {
  try {
    const out = hearBack(data)
    // Handed over rather than copied: a long part is tens of megabytes.
    scope.postMessage({ out }, out.channels.map((c) => c.buffer))
  } catch (e) {
    scope.postMessage({ failed: String(e).slice(0, 200) })
  }
}
