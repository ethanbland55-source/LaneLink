"use client";

/**
 * Read text from a photo or screenshot, on the device.
 *
 * Tesseract (Apache-2.0) runs as WebAssembly in the browser: free, no account,
 * and the image never leaves the phone. It is loaded only when you actually use
 * a photo, so it costs nothing on every other screen.
 *
 * Before reading, the image is cleaned up the way OCR likes it: scaled so text
 * is a comfortable size, turned grey, stretched to full contrast, and flipped
 * to dark-on-light if it was a dark-mode screenshot or a whiteboard photo with
 * light writing on dark.
 */
export async function readImage(file: File, onProgress?: (p: number) => void): Promise<string> {
  const canvas = await prepare(file);
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("eng", 1, {
    logger: (m: any) => {
      if (m.status === "recognizing text" && onProgress) onProgress(m.progress);
    },
  });
  try {
    await worker.setParameters({ preserve_interword_spaces: "1" } as any);
    const { data } = await worker.recognize(canvas);
    return data.text || "";
  } finally {
    await worker.terminate();
  }
}

async function prepare(file: File): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const target = 1800;
    const scale = Math.min(2.5, Math.max(0.5, target / Math.max(img.width, img.height)));
    const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h);
    const px = d.data;
    let lo = 255, hi = 0, sum = 0;
    const g = new Uint8ClampedArray(w * h);
    for (let i = 0, j = 0; i < px.length; i += 4, j++) {
      const v = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      g[j] = v;
      sum += v;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const invert = sum / g.length < 110;
    const span = Math.max(1, hi - lo);
    for (let i = 0, j = 0; i < px.length; i += 4, j++) {
      let v = ((g[j] - lo) / span) * 255;
      if (invert) v = 255 - v;
      px[i] = px[i + 1] = px[i + 2] = v;
    }
    ctx.putImageData(d, 0, 0);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}
