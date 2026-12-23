/**
 * The image half of the photo reader: everything around the two PP-OCRv5
 * models that isn't the models themselves. Pure, so it runs in a worker.
 *
 *   photo → detector → a tilted box round each run of writing
 *         → each box straightened and cut out → recogniser → text + confidence
 *         → boxes sorted back into lines, with indents kept
 *
 * PP-OCRv5 (Apache-2.0) is trained on handwriting and photos as well as print.
 */

export type Pixels = { data: Uint8ClampedArray; width: number; height: number };
/** a = the crop's tilt, radians. slope = the writing's own rise over run, a truer measure on long runs. */
export type Box = { cx: number; cy: number; w: number; h: number; a: number; slope?: number };
export type Tensor = { data: Float32Array; dims: number[] };
export type Run = (t: Tensor) => Promise<Tensor>;
export type Piece = Box & { text: string; conf: number };

const DET_SIDE = 1280;

/** Shrink to the detector's size (multiples of 32), normalised, BGR planes. */
export function detInput(p: Pixels): Tensor {
  const k = Math.min(1, DET_SIDE / Math.max(p.width, p.height));
  const w = Math.max(32, Math.round((p.width * k) / 32) * 32);
  const h = Math.max(32, Math.round((p.height * k) / 32) * 32);
  const out = new Float32Array(3 * w * h);
  const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
  const sx = p.width / w, sy = p.height / h;
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * sy), y1 = Math.min(p.height, Math.max(y0 + 1, Math.floor((y + 1) * sy)));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * sx), x1 = Math.min(p.width, Math.max(x0 + 1, Math.floor((x + 1) * sx)));
      let r = 0, g = 0, b = 0, n = 0;
      for (let j = y0; j < y1; j++)
        for (let i = x0; i < x1; i++) {
          const q = (j * p.width + i) * 4;
          r += p.data[q]; g += p.data[q + 1]; b += p.data[q + 2]; n++;
        }
      const o = y * w + x;
      [b, g, r].forEach((v, c) => (out[c * w * h + o] = (v / n / 255 - mean[c]) / std[c]));
    }
  }
  return { data: out, dims: [1, 3, h, w] };
}

type Pt = [number, number];

function hull(pts: Pt[]): Pt[] {
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (src: Pt[]) => {
    const s: Pt[] = [];
    for (const p of src) {
      while (s.length > 1 && cross(s[s.length - 2], s[s.length - 1], p) <= 0) s.pop();
      s.push(p);
    }
    s.pop();
    return s;
  };
  return [...half(pts), ...half([...pts].reverse())];
}

/** Smallest tilted rectangle round the points, with the tilt kept within ±45°. */
function minRect(pts: Pt[]): Box {
  const hl = hull(pts);
  let best: Box | null = null;
  for (let i = 0; i < hl.length; i++) {
    const [p, q] = [hl[i], hl[(i + 1) % hl.length]];
    let a = Math.atan2(q[1] - p[1], q[0] - p[0]);
    a -= Math.round(a / (Math.PI / 2)) * (Math.PI / 2);
    const c = Math.cos(a), s = Math.sin(a);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, y] of hl) {
      const u = x * c + y * s, v = -x * s + y * c;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    const w = u1 - u0, h = v1 - v0;
    if (!best || w * h < best.w * best.h) {
      const u = (u0 + u1) / 2, v = (v0 + v1) / 2;
      best = { cx: u * c - v * s, cy: u * s + v * c, w, h, a };
    }
  }
  return best ?? { cx: pts[0][0], cy: pts[0][1], w: 1, h: 1, a: 0 };
}

/** Turn the detector's heat map into boxes, in the photo's own pixels. */
export function boxesFrom(map: Tensor, width: number, height: number): Box[] {
  const [h, w] = map.dims.slice(-2);
  const seen = new Uint8Array(w * h), m = map.data, out: Box[] = [];
  const kx = width / w, ky = height / h;
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || m[s] < 0.3) continue;
    const stack = [s], edge: Pt[] = [];
    seen[s] = 1;
    let sum = 0, n = 0, X1 = 0, Y1 = 0, XX = 0, XY = 0;
    while (stack.length) {
      const q = stack.pop()!, x = q % w, y = (q / w) | 0;
      sum += m[q]; n++;
      const px = x * kx, py = y * ky;
      X1 += px; Y1 += py; XX += px * px; XY += px * py;
      let inside = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const X = x + dx, Y = y + dy;
          if ((!dx && !dy) || X < 0 || Y < 0 || X >= w || Y >= h) continue;
          const r = Y * w + X;
          if (m[r] < 0.3) continue;
          inside++;
          if (!seen[r]) { seen[r] = 1; stack.push(r); }
        }
      if (inside < 8) edge.push([x * kx, y * ky]);
    }
    if (n < 12 || sum / n < 0.5) continue;
    const b = minRect(edge);
    b.w += kx; b.h += ky;
    // The heat map marks only the core of the writing: grow it back out.
    const d = (b.w * b.h * 1.7) / (2 * (b.w + b.h));
    const slope = (n * XY - X1 * Y1) / Math.max(1, n * XX - X1 * X1);
    out.push({ ...b, w: b.w + 2 * d, h: b.h + 2 * d, slope });
  }
  return unstack(out.filter((b) => Math.min(b.w, b.h) > 6));
}

/** A column of single digits (reps down the side of a sheet) comes back as one tall box: cut it into its rows. */
export function unstack(boxes: Box[]): Box[] {
  const hs = boxes.filter((b) => b.w > b.h * 1.5).map((b) => b.h).sort((x, y) => x - y);
  if (hs.length < 3) return boxes;
  const line = hs[hs.length >> 1];
  return boxes.flatMap((b) => {
    const n = Math.round(b.h / line);
    if (n < 2 || b.w > line * 1.5 || b.h < b.w * 1.7) return [b];
    const step = b.h / n;
    return Array.from({ length: n }, (_, i) => {
      const v = (i - (n - 1) / 2) * step;
      return { cx: b.cx - v * Math.sin(b.a), cy: b.cy + v * Math.cos(b.a), w: b.w, h: step, a: b.a };
    });
  });
}

/** Cut a box out of the photo, straightened, 48 px tall, ready for the recogniser. */
export function recInput(p: Pixels, b: Box): Tensor {
  const H = 48;
  const tw = Math.max(16, Math.min(2000, Math.round((H * b.w) / b.h)));
  const W = Math.max(320, tw);
  const out = new Float32Array(3 * H * W);
  const c = Math.cos(b.a), s = Math.sin(b.a), k = b.h / H, kx = b.w / tw;
  const sub = Math.max(1, Math.min(4, Math.round(k))); // average when shrinking, so thin pen strokes survive
  for (let y = 0; y < H; y++)
    for (let x = 0; x < tw; x++) {
      const acc = [0, 0, 0];
      for (let j = 0; j < sub; j++)
        for (let i = 0; i < sub; i++) {
          const u = (x + (i + 0.5) / sub) * kx - b.w / 2, v = (y + (j + 0.5) / sub) * k - b.h / 2;
          const X = Math.max(0, Math.min(p.width - 1.001, b.cx + u * c - v * s - 0.5));
          const Y = Math.max(0, Math.min(p.height - 1.001, b.cy + u * s + v * c - 0.5));
          const x0 = X | 0, y0 = Y | 0, fx = X - x0, fy = Y - y0;
          const x1 = Math.min(p.width - 1, x0 + 1), y1 = Math.min(p.height - 1, y0 + 1);
          for (let ch = 0; ch < 3; ch++) {
            const g = (xx: number, yy: number) => p.data[(yy * p.width + xx) * 4 + ch];
            acc[ch] += (g(x0, y0) * (1 - fx) + g(x1, y0) * fx) * (1 - fy) + (g(x0, y1) * (1 - fx) + g(x1, y1) * fx) * fy;
          }
        }
      for (let ch = 0; ch < 3; ch++) out[(2 - ch) * H * W + y * W + x] = acc[ch] / (sub * sub) / 127.5 - 1;
    }
  return { data: out, dims: [1, 3, H, W] };
}

/**
 * Which of the recogniser's 18,000 characters can appear in a swim set: plain
 * keyboard ones. Ruling the rest out makes it pick the best *sensible* reading.
 */
export function allowed(dict: string[]): { idx: number[]; chars: string[] } {
  const idx = [0], chars = [""];
  dict.forEach((ch, i) => {
    if (/^[\x21-\x7e×]$/.test(ch)) { idx.push(i + 1); chars.push(ch); }
  });
  // Space is the last class; some dictionaries list it, some leave it implied.
  const sp = dict.indexOf(" ");
  idx.push(sp >= 0 ? sp + 1 : dict.length + 1);
  chars.push(" ");
  return { idx, chars };
}

export function decode(t: Tensor, ok: { idx: number[]; chars: string[] }): { text: string; conf: number } {
  const [T, C] = t.dims.slice(-2);
  let text = "", sum = 0, n = 0, prev = 0;
  for (let i = 0; i < T; i++) {
    let bi = 0, bv = -1;
    ok.idx.forEach((c, j) => { const v = c < C ? t.data[i * C + c] : -1; if (v > bv) { bv = v; bi = j; } });
    if (bi && bi !== prev) { text += ok.chars[bi]; sum += bv; n++; }
    prev = bi;
  }
  return { text: text.trim(), conf: n ? sum / n : 0 };
}

/**
 * How steeply the writing runs at any point of the page: a smooth fit (across,
 * down, and the two together) through the long runs' own slopes. That covers
 * tilt, perspective and a page curling in the hand. With little to go on the
 * penalty flattens it to the average tilt.
 */
function bend(pieces: Piece[]): (x: number, y: number) => number {
  const long = pieces.filter((p) => p.w > p.h * 4);
  if (!long.length) return () => 0;
  const of = (p: Piece) => p.slope ?? Math.tan(p.a);
  const xs = pieces.map((p) => p.cx), ys = pieces.map((p) => p.cy);
  const mid = (v: number[]) => (Math.min(...v) + Math.max(...v)) / 2;
  const cx = mid(xs), cy = mid(ys), k = Math.max(1, Math.max(...xs) - cx, Math.max(...ys) - cy);
  const f = (x: number, y: number) => { const u = (x - cx) / k, v = (y - cy) / k; return [1, u, v, u * v]; };
  // Weighted ridge regression, solved by elimination.
  const total = long.reduce((n, p) => n + p.w, 0);
  const A = [0, 1, 2, 3].map((i) => [0, 1, 2, 3, 4].map((j) => (i === j && i ? 0.02 : 0)));
  for (const p of long) {
    const v = [...f(p.cx, p.cy), of(p)];
    for (let i = 0; i < 4; i++) for (let j = 0; j < 5; j++) A[i][j] += (v[i] * v[j] * p.w) / total;
  }
  for (let i = 0; i < 4; i++)
    for (let r = 0; r < 4; r++) {
      if (r === i) continue;
      const q = A[r][i] / A[i][i];
      for (let j = i; j < 5; j++) A[r][j] -= q * A[i][j];
    }
  const c = A.map((r, i) => r[4] / r[i]);
  const seen = long.map(of), lo = Math.min(...seen) - 0.04, hi = Math.max(...seen) + 0.04;
  return (x, y) => Math.max(lo, Math.min(hi, f(x, y).reduce((n, v, i) => n + v * c[i], 0)));
}

/**
 * Put the pieces back into lines, top to bottom, keeping indents. Sheets often
 * have the times in a column far to the right, so a small tilt is enough to
 * slide one row's time level with the next row. Rows are therefore followed
 * from left to right along the page's own slope, which is taken from the long
 * runs of text (short ones measure badly) and may change down the page. A page
 * bent in the hand still leaves a time between two rows; then what it is
 * settles it: times belong to swims, bare totals to headings.
 */
export function layout(pieces: Piece[]): string {
  if (!pieces.length) return "";
  const slopeAt = bend(pieces);
  const x0 = Math.min(...pieces.map((p) => p.cx - p.w / 2));
  const flat = pieces.map((p) => ({ ...p, x: p.cx - p.w / 2 })).sort((p, q) => p.x - q.x);
  type P = (typeof flat)[number];
  const open: P[][] = [];
  const isTime = (p: P) => /^@?\d{1,2}[:.]\d{2}$/.test(p.text);
  const isSwim = (r: P[]) => /^[\dxX×]/.test(r[0].text) && !isTime(r[0]);
  /** How far p sits from continuing row r, in line heights; null if it can't be on it. */
  const gap = (r: P[], p: P): number | null => {
    const q = r.filter((z) => z.x < p.x).pop();
    if (!q || r.some((z) => Math.min(z.x + z.w, p.x + p.w) - Math.max(z.x, p.x) > Math.min(p.w, z.w) * 0.3)) return null;
    return Math.abs(p.cy - q.cy - slopeAt((p.cx + q.cx) / 2, (p.cy + q.cy) / 2) * (p.cx - q.cx)) / Math.min(p.h, q.h);
  };
  const place = (p: P) => {
    let best: P[] | null = null, off = 0.75;
    for (const r of open) {
      const d = gap(r, p);
      if (d == null) continue;
      const odd = (isTime(p) && !isSwim(r)) || (/^\d{3,4}$/.test(p.text) && isSwim(r) && r.some((z) => /[A-Za-z]{2}/.test(z.text)));
      const cost = d + (odd ? 0.4 : 0);
      if (cost < off) { off = cost; best = r; }
    }
    if (best) { best.push(p); best.sort((x, z) => x.x - z.x); }
    else open.push([p]);
  };
  flat.filter((p) => !isTime(p)).forEach(place);

  // Times go on a column at a time, matched to the swims in order, so one that
  // sits between two rows can't take its neighbour's.
  const cols: P[][] = [];
  for (const p of flat.filter(isTime)) {
    const c = cols.find((c) => Math.abs(c[0].cx - p.cx) < c[0].w * 0.6);
    if (c) c.push(p);
    else cols.push([p]);
  }
  for (const col of cols) {
    col.sort((p, q) => p.cy - q.cy);
    const swims = open.filter(isSwim).sort((r, q) => r[0].cy - q[0].cy);
    const T = col.length, R = swims.length, LOOSE = 1.3;
    const cost = col.map((p) => swims.map((r) => { const d = gap(r, p); return d == null || d > 1.1 ? Infinity : d; }));
    const D = Array.from({ length: T + 1 }, (_, i) => new Array<number>(R + 1).fill(i * LOOSE));
    for (let i = 1; i <= T; i++)
      for (let j = 1; j <= R; j++) D[i][j] = Math.min(D[i - 1][j] + LOOSE, D[i][j - 1], D[i - 1][j - 1] + cost[i - 1][j - 1]);
    const spare: P[] = [];
    let i = T, j = R;
    while (i > 0) {
      if (j > 0 && D[i][j] === D[i][j - 1]) j--;
      else if (j > 0 && D[i][j] === D[i - 1][j - 1] + cost[i - 1][j - 1]) { swims[--j].push(col[--i]); swims[j].sort((x, z) => x.x - z.x); }
      else spare.push(col[--i]);
    }
    spare.forEach(place);
  }
  const level = (r: typeof flat) => r[0].cy - slopeAt((r[0].cx + x0) / 2, r[0].cy) * (r[0].cx - x0);
  const rows = open.sort((r, q) => level(r) - level(q));
  const charW = (() => {
    const v = pieces.filter((p) => p.text.length > 3).map((p) => p.w / p.text.length).sort((x, y) => x - y);
    return v.length ? v[v.length >> 1] : 20;
  })();
  let left = Infinity;
  return rows
    .map((r, i) => {
      if (i === 0) left = r[0].x;
      const inset = r[0].x - left;
      if (inset < charW * 1.5) left = r[0].x; // follow the margin as perspective drifts it
      return (inset > charW * 1.5 ? "  " : "") + r.map((p) => p.text).join(" ");
    })
    .join("\n");
}

function turn(p: Pixels): Pixels {
  const src = new Uint32Array(p.data.buffer, p.data.byteOffset, p.width * p.height);
  const out = new Uint32Array(src.length), W = p.height, H = p.width;
  for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) out[x * W + (W - 1 - y)] = src[y * p.width + x];
  return { data: new Uint8ClampedArray(out.buffer), width: W, height: H };
}

/** Read a photo. Tries it the other ways up if it was taken sideways. */
export async function readPixels(img: Pixels, det: Run, rec: Run, dict: string[], onProgress?: (p: number) => void): Promise<string> {
  const ok = allowed(dict);
  const attempt = async (p: Pixels, base: number, span: number) => {
    const boxes = boxesFrom(await det(detInput(p)), p.width, p.height);
    const wide = boxes.filter((b) => b.w >= b.h).length >= boxes.length / 2;
    onProgress?.(base + span * 0.35);
    const pieces: Piece[] = [];
    if (wide)
      for (const [i, b] of boxes.entries()) {
        const r = decode(await rec(recInput(p, b)), ok);
        if (r.text && r.conf > 0.35) pieces.push({ ...b, ...r });
        onProgress?.(base + span * (0.35 + (0.65 * (i + 1)) / boxes.length));
      }
    const chars = pieces.reduce((n, q) => n + q.text.length, 0);
    return { text: layout(pieces), wide, found: boxes.length, score: chars ? pieces.reduce((n, q) => n + q.conf * q.text.length, 0) / chars : 0 };
  };
  let best = await attempt(img, 0, 1);
  if (best.found && (!best.wide || best.score < 0.6)) {
    let p = img;
    for (let i = 0; i < 3; i++) {
      p = turn(p);
      const r = await attempt(p, 0, 1);
      if (r.score > best.score) best = r;
      if (best.score > 0.8) break;
    }
  }
  return best.text;
}
