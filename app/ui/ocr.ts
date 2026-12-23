"use client";

import { tidySet } from "@/lib/swimocr";
import type { Pixels } from "@/lib/ocrcore";

/**
 * Read a swim set from a photo or screenshot, on the device: the photo never
 * leaves the phone. PP-OCRv5 does the reading (see lib/ocrcore.ts); its ~36 MB
 * of files download the first time a photo is used and are cached after that.
 * If a browser can't run it, Tesseract has a go instead.
 */
export async function readSet(file: File, onProgress: (p: number) => void): Promise<string> {
  const canvas = await draw(file);
  try {
    return tidySet(await withPaddle(canvas, onProgress));
  } catch (e) {
    console.warn("Photo reader fell back to Tesseract:", e);
    return tidySet(await withTesseract(canvas, onProgress));
  }
}

/** Upright and at a workable size: big enough for small writing, small enough for a phone's memory. */
async function draw(file: File): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const long = Math.max(img.naturalWidth, img.naturalHeight);
    const k = Math.min(2, Math.max(1280, Math.min(2600, long)) / long);
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function withPaddle(c: HTMLCanvasElement, onProgress: (p: number) => void): Promise<string> {
  const { data, width, height } = c.getContext("2d")!.getImageData(0, 0, c.width, c.height);
  const worker = new Worker(new URL("./ocr.worker.ts", import.meta.url));
  return new Promise<string>((res, rej) => {
    worker.onmessage = (e) => {
      if (e.data.error) rej(new Error(e.data.error));
      else if (e.data.text != null) res(e.data.text);
      else onProgress(e.data.p);
    };
    worker.onerror = (e) => rej(new Error(e.message || "worker failed"));
    const img: Pixels = { data, width, height };
    worker.postMessage({ img, base: `${location.origin}/ocr/v1/` }, [data.buffer]);
  }).finally(() => worker.terminate()); // hands the memory straight back
}

async function withTesseract(c: HTMLCanvasElement, onProgress: (p: number) => void): Promise<string> {
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("eng", 1, { logger: (m: any) => m.status === "recognizing text" && onProgress(m.progress) });
  try {
    await worker.setParameters({ preserve_interword_spaces: "1" } as any);
    return (await worker.recognize(c)).data.text || "";
  } finally {
    await worker.terminate();
  }
}
