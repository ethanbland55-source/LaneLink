/**
 * Copies the photo reader's models and runtime out of node_modules into
 * public/ocr/v1, so the app serves them itself and no photo or request goes to
 * anyone else. Runs before every build and dev start. The files are cached for
 * good by the browser: change v1 here, in app/ui/ocr.worker.ts and in
 * next.config.ts together when a package version changes.
 */
import { copyFileSync, mkdirSync } from "node:fs";

const to = new URL("../public/ocr/v1/", import.meta.url);
mkdirSync(to, { recursive: true });
const from = (p) => new URL(`../node_modules/${p}`, import.meta.url);
const M = "pdfmarkdown-ppocrv5-models/", O = "onnxruntime-web/dist/";
for (const [src, name] of [
  [M + "detection/PP-OCRv5_mobile_det_infer.ort", "det.ort"],
  [M + "recognition/PP-OCRv5_mobile_rec_infer.onnx", "rec.onnx"],
  [M + "recognition/ppocrv5_dict.txt", "dict.txt"],
  [O + "ort.wasm.min.mjs", "ort.wasm.min.mjs"],
  [O + "ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.mjs"],
  [O + "ort-wasm-simd-threaded.wasm", "ort-wasm-simd-threaded.wasm"],
])
  copyFileSync(from(src), new URL(name, to));
