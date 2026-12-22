// Worker for the PaddleOCR reader (ppu-paddle-ocr 6.12.0, web build, PP-OCRv6 tiny). WASM only, single thread.
import * as ort from "onnxruntime-web";
import { PaddleOcrService } from "ppu-paddle-ocr/web";
ort.env.wasm.wasmPaths = "/dist/ort/";
ort.env.wasm.numThreads = 1;
let service = null;
self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.type === "init") {
      const t0 = performance.now();
      service = new PaddleOcrService({
        model: { detection: "/models/PP-OCRv6_tiny_det.onnx", recognition: "/models/PP-OCRv6_tiny_rec.onnx", charactersDictionary: "/models/ppocrv6_tiny_dict.txt" },
        session: { executionProviders: ["wasm"], graphOptimizationLevel: "all" },
      });
      await service.initialize();
      self.postMessage({ type: "ready", ms: performance.now() - t0 });
    } else if (m.type === "run") {
      const t0 = performance.now();
      const r = await service.recognize(m.bytes);
      self.postMessage({ type: "result", id: m.id, ms: performance.now() - t0, text: r.text });
    }
  } catch (err) { self.postMessage({ type: "error", id: m.id, error: String(err && err.stack || err).slice(0, 600) }); }
};
