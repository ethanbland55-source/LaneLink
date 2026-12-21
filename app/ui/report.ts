"use client";

import { parseReport, REPORT_COLS, type ReportFields } from "@/lib/fitdaysreport";

/** Get an image off the clipboard (Paste button). Null if there isn't one. */
export async function imageFromClipboard(): Promise<Blob | null> {
  const items: any[] = await (navigator.clipboard as any).read();
  for (const it of items) {
    const type = (it.types as string[]).find((t) => t.startsWith("image/"));
    if (type) return it.getType(type);
  }
  if (items.some((it) => (it.types as string[]).includes("application/pdf"))) throw new Error("pdf");
  return null;
}

async function bitmap(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
}

/** Draw a region (fractions of the page) into a grey, contrast-stretched canvas `scale`× its size. */
function crop(img: HTMLImageElement, box: readonly [number, number, number, number], width: number): HTMLCanvasElement {
  const [x0, y0, x1, y1] = box;
  const sx = x0 * img.width, sy = y0 * img.height, sw = (x1 - x0) * img.width, sh = (y1 - y0) * img.height;
  const k = width / sw;
  const c = document.createElement("canvas");
  c.width = Math.round(sw * k);
  c.height = Math.round(sh * k);
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < d.data.length; i += 4) {
    const v = 0.299 * d.data[i] + 0.587 * d.data[i + 1] + 0.114 * d.data[i + 2];
    const o = v < 150 ? 0 : 255; // the report is dark text on white/grey: threshold it
    d.data[i] = d.data[i + 1] = d.data[i + 2] = o;
  }
  ctx.putImageData(d, 0, 0);
  return c;
}

/** Read a Fitdays body composition report image. All on the device. */
export async function readReport(blob: Blob, onProgress?: (p: number) => void): Promise<ReportFields> {
  const img = await bitmap(blob);
  const { createWorker, PSM } = await import("tesseract.js");
  const worker = await createWorker("eng");
  try {
    onProgress?.(0.05);
    const page = document.createElement("canvas");
    const k = Math.min(1, 2480 / img.width);
    page.width = Math.round(img.width * k);
    page.height = Math.round(img.height * k);
    page.getContext("2d")!.drawImage(img, 0, 0, page.width, page.height);
    const full = (await worker.recognize(page)).data.text;
    onProgress?.(0.6);
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK } as any);
    const cols: Record<string, string> = {};
    const keys = Object.keys(REPORT_COLS) as (keyof typeof REPORT_COLS)[];
    for (const [i, key] of keys.entries()) {
      cols[key] = (await worker.recognize(crop(img, REPORT_COLS[key], key === "other" ? 1400 : 420))).data.text;
      onProgress?.(0.6 + (0.4 * (i + 1)) / keys.length);
    }
    return parseReport(full, cols);
  } finally {
    await worker.terminate();
  }
}
