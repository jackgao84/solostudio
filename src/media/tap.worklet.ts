/**
 * Beside the page, on the sound's own thread (version 1.16): it hands the page what the microphone hears, in
 * blocks, each with the number of its first sample. Nothing is worked out or kept here.
 */
declare const currentFrame: number
declare class AudioWorkletProcessor {
  readonly port: MessagePort
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void

export interface Block {
  /** The audio clock's number of its first sample. */
  frame: number
  samples: Float32Array
}

/** About 20 ms: small enough for the dot to follow her voice, large enough not to flood the page. */
const BLOCK = 1024

class Tap extends AudioWorkletProcessor {
  private samples = new Float32Array(BLOCK)
  private filled = 0
  private frame = 0
  private on = true

  constructor() {
    super()
    // Anything the page says means stop.
    this.port.onmessage = () => (this.on = false)
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const x = inputs[0]?.[0]
    const size = x?.length ?? outputs[0]?.[0]?.length ?? 128
    for (let i = 0; i < size; i++) {
      if (!this.filled) this.frame = currentFrame + i
      // No input for a moment is silence, so the count of samples never slips.
      this.samples[this.filled++] = x ? x[i] : 0
      if (this.filled === BLOCK) {
        this.port.postMessage({ frame: this.frame, samples: this.samples } satisfies Block, [this.samples.buffer])
        this.samples = new Float32Array(BLOCK)
        this.filled = 0
      }
    }
    return this.on
  }
}

registerProcessor('tap', Tap)
