/** Runs the photo reader off the main thread, so the page stays responsive. */
import { readPixels, type Pixels, type Tensor } from "@/lib/ocrcore";

const post = (m: unknown) => (self as unknown as Worker).postMessage(m);

async function load(base: string) {
  // Loaded by URL, not bundled: the runtime finds its .wasm next to itself.
  const ort: any = await import(/* webpackIgnore: true */ `${base}ort.wasm.min.mjs`);
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = base;
  const get = async (name: string) => {
    const r = await fetch(base + name);
    if (!r.ok) throw new Error(`${name}: ${r.status}`);
    return r;
  };
  const model = async (name: string) => {
    const s = await ort.InferenceSession.create(new Uint8Array(await (await get(name)).arrayBuffer()), { executionProviders: ["wasm"] });
    return async (t: Tensor): Promise<Tensor> => {
      const out = (await s.run({ [s.inputNames[0]]: new ort.Tensor("float32", t.data, t.dims) }))[s.outputNames[0]];
      return { data: out.data, dims: [...out.dims] };
    };
  };
  const [det, rec, dict] = await Promise.all([model("det.ort"), model("rec.onnx"), get("dict.txt").then((r) => r.text())]);
  return { det, rec, dict: dict.split(/\r?\n/).filter((c) => c !== "") };
}

let ready: ReturnType<typeof load> | null = null;

self.onmessage = async (e: MessageEvent<{ img: Pixels; base: string }>) => {
  try {
    const m = await (ready ??= load(e.data.base));
    post({ p: 0.15 });
    const text = await readPixels(e.data.img, m.det, m.rec, m.dict, (p) => post({ p: 0.15 + 0.85 * p }));
    post({ text });
  } catch (err) {
    ready = null;
    post({ error: String(err) });
  }
};
