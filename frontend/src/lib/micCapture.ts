/**
 * Records the microphone on the audio thread (AudioWorklet). A ScriptProcessor runs on the page's main thread and loses audio
 * when that thread is busy, for example while a model runs. It stays as the fallback when a page's CSP blocks the worklet.
 */
const PROCESSOR = `registerProcessor("eo-mic", class extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(1024); this.n = 0; }
  process(inputs) {
    const ch = inputs[0][0];
    if (ch) for (let i = 0; i < ch.length; i++) {
      this.buf[this.n++] = ch[i];
      if (this.n === 1024) { this.port.postMessage({ chunk: this.buf, end: currentTime + (i + 1) / sampleRate }, [this.buf.buffer]); this.buf = new Float32Array(1024); this.n = 0; }
    }
    return true;
  }
});`;

export interface MicCapture {
  chunkSize: number;
  stop: () => void;
}

/** Calls onChunk with each piece of audio and the time (performance.now() scale) of its last sample. */
export async function captureMic(ctx: AudioContext, source: AudioNode, onChunk: (chunk: Float32Array, at: number) => void): Promise<MicCapture> {
  // The audio clock has no gaps when the main thread is late. The smallest offset seen is the true one.
  let offset = Infinity;
  const at = (endSeconds: number) => {
    offset = Math.min(offset, performance.now() - endSeconds * 1000);
    return endSeconds * 1000 + offset;
  };
  if (ctx.audioWorklet) {
    const url = URL.createObjectURL(new Blob([PROCESSOR], { type: "text/javascript" }));
    try {
      await ctx.audioWorklet.addModule(url);
      const node = new AudioWorkletNode(ctx, "eo-mic", { numberOfOutputs: 0 });
      node.port.onmessage = (e) => onChunk(e.data.chunk, at(e.data.end));
      source.connect(node);
      return {
        chunkSize: 1024,
        stop: () => {
          node.port.onmessage = null;
          node.disconnect();
        },
      };
    } catch (e) {
      console.warn("[MicCapture] AudioWorklet is not available on this page, using ScriptProcessor:", e);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const node = ctx.createScriptProcessor(4096, 1, 1);
  node.onaudioprocess = (e) => onChunk(new Float32Array(e.inputBuffer.getChannelData(0)), performance.now());
  source.connect(node);
  node.connect(ctx.destination);
  return {
    chunkSize: 4096,
    stop: () => {
      node.onaudioprocess = null;
      node.disconnect();
    },
  };
}
