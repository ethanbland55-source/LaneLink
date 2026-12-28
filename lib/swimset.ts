/**
 * swimset — parse a coach's swim set (free text) into structure, total it,
 * estimate time and training load, and render it as text or Google-Sheets TSV.
 * Pure: no runtime imports, deterministic, never throws. Anything it cannot
 * understand is kept as a `note` node and a warning is added — never dropped.
 *
 * GRAMMAR (one line = one or more comma-separated segments; commas inside
 * brackets do not split):
 *   segment  := [reps "x"] distance [stroke|kind|zone words] [@interval] [r:rest] [(note)]
 *             | reps "x" "(" segment, segment ... ")"           (nested repeat)
 *   header   := "2x" | "x2" | "3 rounds:" | "2 rounds of"  -> repeats the INDENTED lines under it; with
 *               nothing indented, the lines under it up to a blank line, label or other header. Written
 *               straight after a block ("... / 2 rounds" then a blank), or as "2 rounds of that" /
 *               "repeat x2", it repeats the block above. "2 rounds: 200 free, 100 back" works on one line.
 *   rest     := "3 mins rest" | "rest 2:00" | "2.00 rest after set"  -> time only, no metres
 *   label    := WU | Warm up | Pre set/Pre-main | Main [set] | Kick set | Pull set |
 *               Sprint set | CD | Cool down | Swim down | Recovery | "Anything:" (custom)
 *               A label may carry content on the same line ("WU: 400 free, 4x50 kick").
 *   Accepted spellings: x × * between numbers, 200m / 1k / 1km / 1.5k / 50s / 50y (all metres),
 *   bullets (- • *), markdown bold, blank lines, "Total ..." lines (ignored on re-parse).
 *
 * DECISIONS
 *  - Lines before any label go in a section called "Set".
 *  - Intervals: @1:30, @ 1.30, @1'30, on 1:30, 1:30 TO, @55 (=55 s). Rest: r:20, r20, rest 20,
 *    20s rest, :20 rest, @10s rest, 1 min rest. A number that runs straight into "rest" is rest,
 *    even after an @. An @ too quick to swim (@10s on a 200) is rest as well.
 *  - A label with its set on the same line ("WU 400 free") covers only its own block: after a blank
 *    line the rest is not still warm-up.
 *  - Underwater kicks off the wall are a detail of the swim, not a kick set.
 *  - Stroke: any two different strokes in a segment (back/breast, "odd fly, even free") => "mixed".
 *    Kind precedence: drill > kick > pull > swim ("drill/swim" counts wholly as drill).
 *    "pull buoy" or paddles+buoy => pull.
 *  - Zone = the HIGHEST keyword present (sprint/max/all out 5; race pace/fast/broken/best avg 4;
 *    threshold/hard/strong/desc/hold 3; steady/aerobic/mod/A2 2; easy/ez/recovery/loose 1).
 *    No keyword => the section default and zoneInferred=true. Zone words are consumed from the
 *    note; "desc ...", "best avg" and "hold" stay in the note because they carry detail.
 *  - Time: interval x reps when an interval is given (rest is then already inside it, so it is
 *    NOT added again); otherwise distance at zone pace (s/100m: Z1 85, Z2 75, Z3 70, Z4 65,
 *    Z5 60; kick x1.35, drill x1.15, pull x0.98; fly/breast x1.12, back x1.1, im x1.08)
 *    plus explicit rest x reps. Anchored on an aerobic 200: about 2:30 free, 2:45 back.
 *    Rest lines between sets are added on top.
 *  - LOAD = sum(metres x zoneWeight) / 100, weights Z1 1, Z2 2, Z3 3, Z4 5, Z5 8. Rationale:
 *    intensity-weighted volume in the spirit of Mujika's swim-training load and Wallace's
 *    session-RPE method — the weights rise faster than linear because physiological cost
 *    climbs steeply above threshold. 1000 m of Z2 = 20. It is an ARBITRARY-UNIT load meant
 *    for comparing sessions within ONE athlete, not across athletes.
 *  - formatSet() output re-parses to identical totals: zone words are only written when the
 *    note would not already imply the zone, and notes with commas are wrapped in brackets.
 */

export type Stroke = "free" | "back" | "breast" | "fly" | "im" | "choice" | "mixed";
export type Kind = "swim" | "kick" | "pull" | "drill";
export type Zone = 1 | 2 | 3 | 4 | 5;
export type SetItem = {
  reps: number; // as written at this level (multipliers of enclosing repeats are NOT applied)
  distance: number; // metres per rep
  stroke: Stroke;
  kind: Kind;
  zone: Zone;
  zoneInferred: boolean;
  intervalSec: number | null;
  restSec: number | null;
  equipment: string[];
  note: string;
  raw: string;
};
export type SetNode =
  | { type: "item"; item: SetItem }
  | { type: "repeat"; times: number; children: SetNode[]; raw: string }
  | { type: "rest"; sec: number; text: string }
  | { type: "note"; text: string };
export type Section = { label: string; nodes: SetNode[] };
export type Totals = {
  distance: number;
  byStroke: Record<Stroke, number>;
  byKind: Record<Kind, number>;
  byZone: Record<Zone, number>;
  estMinutes: number;
  load: number;
  hardMetres: number;
};
export type ParsedSet = { sections: Section[]; totals: Totals; warnings: string[] };

// ---------------------------------------------------------------- constants

const STROKE_WORDS: Record<string, Stroke> = {
  free: "free", fs: "free", fc: "free", fr: "free", freestyle: "free", crawl: "free",
  back: "back", bk: "back", bc: "back", backstroke: "back",
  breast: "breast", br: "breast", bs: "breast", breaststroke: "breast",
  fly: "fly", butterfly: "fly", bf: "fly",
  im: "im", medley: "im",
  choice: "choice", ch: "choice", any: "choice",
  mix: "mixed", mixed: "mixed",
};
const KIND_WORDS: Record<string, Kind> = {
  kick: "kick", k: "kick", pull: "pull", pb: "pull", drill: "drill", dr: "drill",
};
const ZONE_RES: Array<[Zone, RegExp]> = [
  [5, /\b(sprint|max|all[- ]?out)\b/i],
  [4, /\b(race[- ]?pace|race|fast|broken|best\s*avg)\b/i],
  [3, /\b(threshold|t[- ]?pace|hard|strong|desc\w*|hold)\b/i],
  [2, /\b(steady|aerobic|moderate|a2|mod)\b/i],
  [1, /\b(easy|ez|recovery|loose)\b/i],
];
const ZONE_CONSUME =
  /\b(sprint|max|all[- ]?out|race[- ]?pace|race|fast|broken|threshold|t[- ]?pace|hard|strong|steady|aerobic|moderate|a2|mod|easy|ez|recovery|loose)\b/gi;
const ZONE_WORD: Record<Zone, string> = { 1: "easy", 2: "steady", 3: "threshold", 4: "race pace", 5: "sprint" };
const PACE_PER_100: Record<Zone, number> = { 1: 85, 2: 75, 3: 70, 4: 65, 5: 60 };
const KIND_MULT: Record<Kind, number> = { swim: 1, kick: 1.35, drill: 1.15, pull: 0.98 };
const STROKE_MULT: Record<Stroke, number> = { free: 1, back: 1.1, breast: 1.12, fly: 1.12, im: 1.08, choice: 1, mixed: 1 };
const ZONE_WEIGHT: Record<Zone, number> = { 1: 1, 2: 2, 3: 3, 4: 5, 5: 8 };
const SECTION_ZONE: Record<string, Zone> = {
  "Warm-up": 1, "Cool-down": 1, Recovery: 1, "Kick set": 2, "Pull set": 2,
  "Pre-set": 2, "Main set": 2, "Sprint set": 5,
};

// ---------------------------------------------------------------- small helpers

/** `gap`: a blank line came before it. */
type Line = { indent: number; text: string; gap?: boolean };
type Ctx = { warnings: string[]; defZone: Zone };

const TIME = String.raw`(\d+)(?:[:.'’](\d{2}))?`;
const INTERVAL_RES = [
  new RegExp(String.raw`(?:@|\bon\b)\s*${TIME}(?![\d:])(?:\s*(?:s|secs?|seconds?)\b)?`, "i"),
];
const INTERVAL_TO_RE = new RegExp(String.raw`${TIME}\s*TO\b`, "i");
const REST_RES = [
  new RegExp(String.raw`(?<![A-Za-z])r\s*[:=]?\s*${TIME}(?![\d:])`, "i"),
  new RegExp(String.raw`\brest\s*[:=]?\s*${TIME}(?![\d:])(?:\s*s\b)?`, "i"),
  new RegExp(String.raw`:?${TIME}\s*s?\s*rest\b`, "i"),
];
/** A length of time: 10, 10s, 10 secs, 1:30, 1.30, 3 mins, 1 min 30. */
const DUR = String.raw`(\d+)(?:[:.'’](\d{2}))?(?![\d:])\s*(?:(m|mins?|minutes?)(?:\s*(\d{1,2})(?!\d)\s*(?:s|secs?|seconds?)?)?|s|secs?|seconds?)?`;
const REST_WORD = String.raw`(?:rest(?![a-z])|rest(?=after)|r\.?i\b\.?)`;
/** "@10s rest", "with 1 min rest": but in "@1:30 rest 20" the rest is the 20, and in "@10s rest 3 UW kicks" it isn't the 3. */
const DUR_REST_RE = new RegExp(String.raw`(?:@|\bon\b|\bwith\b|\bw/|\+)?\s*(?<![\d:.]):?${DUR}\s*(?:(?<=[a-z]\s*)${REST_WORD}(?!\s*[:=]?\s*\d+(?:[:.]\d{2})?\s*(?:s|secs?|seconds?|mins?)?\s*(?:$|[;,(]))|${REST_WORD}(?!\s*[:=]?\s*\d(?:\d|[:.]\d)))`, "i");
const REST_LINE_RES = [
  new RegExp(String.raw`^[@+(]?\s*:?${DUR}\s*(?:(?:easy|full|complete)\s+)?${REST_WORD}`, "i"),
  new RegExp(String.raw`^rest\s*(?:for|of|[:=\-–])?\s*${DUR}(?!\s*x)\b`, "i"),
];
/** Seconds per metre nobody swims: an @ this short is rest. */
const TOO_QUICK = 0.5;
const LABEL_RE =
  /^(wu|warm[\s-]*up|pre[\s-]*(?:main|set)|main(?:\s*set)?|kick\s*set|pull\s*set|sprint\s*set|cd|cool[\s-]*down|swim[\s-]*down|recovery)\b\s*[:\-–]?\s*(.*)$/i;
const ABOVE = String.raw`(?:(?:of\s+)?(?:that|this|the\s+above|above))`;
const HEADER_RE = new RegExp(String.raw`^(repeat\s*)?(?:(\d+)\s*x?\s*(?:rounds?|sets?|times|through)|(\d+)\s*x|x\s*(\d+)(?:\s*(?:rounds?|sets?|times))?)\s*(${ABOVE})?(?:\s*of)?\s*[:\-–]?\s*$`, "i");
/** "2 rounds: 200 free, 100 back" on one line. */
const INLINE_ROUNDS_RE = /^(\d+)\s*x?\s*(?:rounds?|sets?)\s*(?:of\b)?\s*[:\-–]?\s*(\(?\d.*)$/i;

function zeroByStroke(): Record<Stroke, number> {
  return { free: 0, back: 0, breast: 0, fly: 0, im: 0, choice: 0, mixed: 0 };
}
function zeroByKind(): Record<Kind, number> {
  return { swim: 0, kick: 0, pull: 0, drill: 0 };
}
function zeroByZone(): Record<Zone, number> {
  return { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
}
function emptyTotals(): Totals {
  return { distance: 0, byStroke: zeroByStroke(), byKind: zeroByKind(), byZone: zeroByZone(), estMinutes: 0, load: 0, hardMetres: 0 };
}
const round1 = (n: number): number => Math.round(n * 10) / 10;
const secs = (a: string, b: string | undefined): number => (b === undefined ? Number(a) : Number(a) * 60 + Number(b));
/** Seconds from a DUR match starting at group `i`. */
const durSecs = (m: RegExpExecArray, i = 1): number =>
  m[i + 1] !== undefined ? secs(m[i], m[i + 1]) : m[i + 2] ? Number(m[i]) * 60 + Number(m[i + 3] ?? 0) : Number(m[i]);
const pad2 = (n: number): string => (n < 10 ? `0${n}` : String(n));
const fmtTime = (s: number): string => `${Math.floor(s / 60)}:${pad2(s % 60)}`;
const titleCase = (s: string): string => s.toLowerCase().replace(/(^|\s)[a-z]/g, (c) => c.toUpperCase());
const clean = (s: string): string => s.replace(/[\t\r\n]+/g, " ").trim();

function take(s: string, re: RegExp): { s: string; m: RegExpExecArray | null } {
  const m = re.exec(s);
  if (!m) return { s, m: null };
  return { s: `${s.slice(0, m.index)} ${s.slice(m.index + m[0].length)}`, m };
}

function zoneOf(text: string): Zone | null {
  for (const [z, re] of ZONE_RES) if (re.test(text)) return z;
  return null;
}

/** Split on top-level commas (not inside brackets). */
function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of s) {
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter((x) => x.length > 0);
}

function matchClose(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === "(") depth++;
    else if (s[i] === ")") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

// ---------------------------------------------------------------- item parsing

function parseItem(seg: string, ctx: Ctx): SetItem | null {
  const s = seg.trim();
  const unit = String.raw`(?:(km|k|m|y|s)(?![a-z]))?(?![\d:'’])`;
  const mx = new RegExp(String.raw`^(\d+)\s*x\s*(\d+(?:\.\d+)?)${unit}\s*(.*)$`, "i").exec(s);
  let reps = 1;
  let distStr: string;
  let u: string | undefined;
  let tail: string;
  if (mx) {
    reps = Number(mx[1]);
    distStr = mx[2];
    u = mx[3];
    tail = mx[4];
  } else {
    const m1 = new RegExp(String.raw`^(\d+(?:\.\d+)?)${unit}\s*(.*)$`, "i").exec(s);
    if (!m1) return null;
    distStr = m1[1];
    u = m1[2];
    tail = m1[3];
  }
  const dist = Math.round(parseFloat(distStr) * (u && u.toLowerCase().startsWith("k") ? 1000 : 1));
  if (!(reps >= 1 && reps <= 500) || dist < 5 || dist > 20000) return null;

  let t = tail;
  const parens: string[] = [];
  t = t.replace(/\(([^()]*)\)/g, (_m: string, g: string) => {
    parens.push(g.trim());
    return " ";
  });
  t = t.replace(/\s[—–]\s|—/g, " ").replace(/["”“]/g, " ");

  // "@10s rest" first, then interval (explicit markers), then other rest, then "1:30 TO"
  let intervalSec: number | null = null;
  let restSec: number | null = null;
  const dr = take(t, DUR_REST_RE);
  if (dr.m) {
    restSec = durSecs(dr.m);
    t = dr.s;
  }
  for (const re of INTERVAL_RES) {
    const r = take(t, re);
    if (r.m) {
      intervalSec = secs(r.m[1], r.m[2]);
      t = r.s;
      break;
    }
  }
  for (const re of REST_RES) {
    if (restSec !== null) break;
    const r = take(t, re);
    if (r.m) {
      restSec = secs(r.m[1], r.m[2]);
      t = r.s;
      break;
    }
  }
  if (intervalSec === null) {
    const r = take(t, INTERVAL_TO_RE);
    if (r.m) {
      intervalSec = secs(r.m[1], r.m[2]);
      t = r.s;
    }
  }

  if (intervalSec !== null && intervalSec <= dist * TOO_QUICK) {
    restSec ??= intervalSec;
    intervalSec = null;
    t = t.replace(/^(\s*)s(?:ecs?)?\b/i, "$1");
  }

  const kz = zoneOf(`${t} ${parens.join(" ")}`);

  const equipment: string[] = [];
  const addEq = (e: string): void => {
    if (!equipment.includes(e)) equipment.push(e);
  };
  t = t.replace(/\bpull\s*buoy\b/gi, () => {
    addEq("pull buoy");
    return " pull ";
  });
  t = t.replace(/\b(paddles?|fins?|snorkel|bands?|buoy)\b/gi, (w: string) => {
    const l = w.toLowerCase();
    addEq(l.startsWith("paddle") ? "paddles" : l.startsWith("fin") ? "fins" : l.startsWith("band") ? "band" : l === "buoy" ? "pull buoy" : "snorkel");
    return " ";
  });
  // "25 Fly / 25 Back", "Every 4th 25 Backstroke": how the distance is made up. Keep the wording.
  const UW_RE = /\b(?:\d\s*)?(?:(?:uw|underwater|dolphin)\s+)?kicks?\s+off\b|\b\d\s*(?:uw|underwater|dolphin)\s+kicks?\b/gi;
  const madeOf = /\b\d{2,3}\s*m?\s+(?:free\w*|fc|fly|butterfly|back\w*|bk|breast\w*|br|im|kick|fast|easy)\b/i.test(t) ? t.replace(/\s+/g, " ").trim() : null;
  t = t.replace(ZONE_CONSUME, " ");

  const strokes = new Set<Stroke>();
  const kinds = new Set<Kind>();
  const leftover: string[] = [];
  const classify = (tok: string, keep: boolean): void => {
    const lc = tok.toLowerCase().replace(/[.:]+$/, "");
    const st = STROKE_WORDS[lc];
    const kd = KIND_WORDS[lc];
    if (st) strokes.add(st);
    else if (kd) kinds.add(kd);
    else if (lc === "swim" || /^[\W_]+$/.test(tok)) return;
    else if (keep) leftover.push(tok);
  };
  const uw = UW_RE.test(t);
  for (const tok of t.replace(UW_RE, " ").split(/[\s/,;]+/).filter(Boolean)) classify(tok, !uw);
  if (uw) for (const tok of t.split(/[\s/,;]+/).filter(Boolean)) if (!STROKE_WORDS[tok.toLowerCase()] && !/^[\W_]+$/.test(tok)) leftover.push(tok);
  for (const tok of parens.join(" ").replace(UW_RE, " ").split(/[\s/,;]+/).filter(Boolean)) classify(tok, false);

  const stroke: Stroke = strokes.size === 0 ? "free" : strokes.size === 1 ? [...strokes][0] : "mixed";
  const kind: Kind = kinds.has("drill") ? "drill" : kinds.has("kick") ? "kick" : kinds.has("pull") || equipment.includes("pull buoy") ? "pull" : "swim";
  const note = [madeOf ?? leftover.join(" "), ...parens].filter((x) => x.length > 0).join("; ");

  return {
    reps, distance: dist, stroke, kind,
    zone: kz ?? ctx.defZone, zoneInferred: kz === null,
    intervalSec, restSec, equipment, note, raw: s,
  };
}

function matchRepeat(s: string): { times: number; inner: string } | null {
  const a = /^(\d+)\s*x\s*\(/i.exec(s);
  if (a) {
    const open = a[0].length - 1;
    if (matchClose(s, open) === s.length - 1) return { times: Number(a[1]), inner: s.slice(open + 1, -1) };
  }
  const b = /^\((.*)\)\s*x\s*(\d+)$/i.exec(s);
  if (b && matchClose(s, 0) === s.lastIndexOf(")")) return { times: Number(b[2]), inner: b[1] };
  return null;
}

function parseSegment(seg: string, ctx: Ctx): SetNode[] {
  const s = seg.trim();
  if (!s) return [];
  for (const re of REST_LINE_RES) {
    const m = re.exec(s);
    if (m) return [{ type: "rest", sec: durSecs(m), text: s }];
  }
  const rep = matchRepeat(s);
  if (rep && rep.times >= 1 && rep.times <= 500) {
    const children = splitTop(rep.inner).flatMap((x) => parseSegment(x, ctx));
    return [{ type: "repeat", times: rep.times, children, raw: s }];
  }
  const item = parseItem(s, ctx);
  if (item) return [{ type: "item", item }];
  // Headings and remarks are fine as notes. Warn only when there's a number that could be metres going uncounted.
  if (!/^round\b/i.test(s) && (s.match(/(?<![\d:.])\d+(?![\d:.])/g) ?? []).some((x) => Number(x) >= 25 && Number(x) % 25 === 0))
    ctx.warnings.push(`Could not parse "${clean(s)}" — kept as a note`);
  return [{ type: "note", text: s }];
}

// ---------------------------------------------------------------- line / section parsing

function normLabel(raw: string): string {
  const k = raw.toLowerCase().replace(/[\s-]+/g, "");
  if (k === "wu" || k === "warmup") return "Warm-up";
  if (k.startsWith("pre")) return "Pre-set";
  if (k === "main" || k === "mainset") return "Main set";
  if (k === "kickset") return "Kick set";
  if (k === "pullset") return "Pull set";
  if (k === "sprintset") return "Sprint set";
  if (k === "cd" || k === "cooldown" || k === "swimdown") return "Cool-down";
  return "Recovery";
}

function matchLabel(t: string): { label: string; rest: string } | null {
  const m = LABEL_RE.exec(t);
  if (m) return { label: normLabel(m[1]), rest: m[2].trim() };
  const c = /^([^\d:]{2,40}):$/.exec(t);
  if (c && c[1].trim()) return { label: titleCase(c[1].trim()), rest: "" };
  return null;
}

function prepLines(text: string): Line[] {
  const out: Line[] = [];
  let gap = false;
  for (const rawLine of text.replace(/\r/g, "").split("\n")) {
    const withSpaces = rawLine.replace(/\u00a0/g, " ").replace(/\t/g, "    ");
    const indent = withSpaces.length - withSpaces.trimStart().length;
    let t = withSpaces.trim().replace(/\*\*|__|`/g, "").replace(/^#+\s*/, "");
    t = t.replace(/^[-•*–]\s*/, "").trim();
    t = t.replace(/[×✕✖]/g, "x").replace(/(?<=\d)\s*\*\s*(?=\d)/g, "x").replace(/’/g, "'");
    if (t) out.push({ indent, text: t, gap });
    gap = !t;
  }
  return out;
}

/** Rounds written without indenting: work out which lines they cover and indent those. */
function groupRounds(src: Line[]): Line[] {
  const lines = src.map((l) => ({ ...l }));
  const stops = (l: Line): boolean => HEADER_RE.test(l.text) || matchLabel(l.text) !== null || /^(round\b|total\b)/i.test(l.text);
  for (let i = 0; i < lines.length; i++) {
    const h = HEADER_RE.exec(lines[i].text);
    if (!h) continue;
    const { indent, gap } = lines[i];
    const next = lines[i + 1];
    if (next && next.indent > indent) continue;
    let a = i;
    while (a > 0 && !(lines[a].gap && a < i) && lines[a - 1].indent >= indent && !stops(lines[a - 1])) {
      if (lines[a].gap && !(h[1] || h[5])) break;
      a--;
    }
    if (a < i && (h[1] || h[5] || (!gap && (!next || next.gap)))) {
      const [head] = lines.splice(i, 1);
      head.gap = lines[a].gap;
      lines[a].gap = false;
      for (let k = a; k < i; k++) lines[k].indent += 4;
      lines.splice(a, 0, head);
      continue;
    }
    let j = i + 1;
    while (j < lines.length && !(lines[j].gap && j > i + 1) && lines[j].indent >= indent && !stops(lines[j])) lines[j++].indent += 4;
  }
  return lines;
}

/** "4 x 50 free, 20s rest": under a minute after a comma is the rest between reps. */
function shortRest(seg: string): boolean {
  const m = REST_LINE_RES[0].exec(seg);
  return !!m && durSecs(m) < 60;
}

function parseLines(lines: Line[], ctx: Ctx, emit: (n: SetNode) => void, onLabel?: (label: string) => void): void {
  let i = 0;
  let inline = false; // under a warm-up or swim-down whose set was on the label's own line
  while (i < lines.length) {
    const ln = lines[i];
    const t = ln.text;
    if (inline && ln.gap && onLabel && !matchLabel(t)) {
      onLabel("Set");
      inline = false;
    }
    if (/^[-=_~.\s]*$/.test(t) || /^total\b/i.test(t)) {
      i++;
      continue;
    }
    const lab = onLabel ? matchLabel(t) : null;
    if (lab && onLabel) {
      onLabel(lab.label);
      inline = !!lab.rest && SECTION_ZONE[lab.label] === 1;
      if (lab.rest) lines[i] = { indent: ln.indent, text: lab.rest };
      else i++;
      continue;
    }
    const h = HEADER_RE.exec(t);
    if (h) {
      const times = Number(h[2] ?? h[3] ?? h[4]);
      let j = i + 1;
      while (j < lines.length && lines[j].indent > ln.indent) j++;
      const kids = lines.slice(i + 1, j);
      const children: SetNode[] = [];
      parseLines(kids, ctx, (n) => children.push(n));
      if (kids.length === 0 || times < 1 || times > 500) {
        ctx.warnings.push(`Repeat header "${t}" has nothing under it — kept as a note`);
        emit({ type: "note", text: t });
      } else emit({ type: "repeat", times, children, raw: t });
      i = j;
      continue;
    }
    const ir = INLINE_ROUNDS_RE.exec(t);
    if (ir && Number(ir[1]) >= 1 && Number(ir[1]) <= 500) {
      emit({ type: "repeat", times: Number(ir[1]), children: splitTop(ir[2]).flatMap((x) => parseSegment(x, ctx)), raw: t });
      i++;
      continue;
    }
    // "200 Freestyle, good technique @3:40": a comma before plain words is still the same swim.
    const segs: string[] = [];
    for (const seg of splitTop(t)) {
      if (segs.length && /^\d/.test(segs[segs.length - 1]) && (!/^[\d(x]/i.test(seg) || shortRest(seg))) segs[segs.length - 1] += `; ${seg}`;
      else segs.push(seg);
    }
    for (const seg of segs) for (const n of parseSegment(seg, ctx)) emit(n);
    i++;
  }
}

export function parseSet(text: string): ParsedSet {
  const ctx: Ctx = { warnings: [], defZone: 2 };
  const sections: Section[] = [];
  const start = (label: string): Section => {
    const sec: Section = { label, nodes: [] };
    sections.push(sec);
    ctx.defZone = SECTION_ZONE[label] ?? 2;
    return sec;
  };
  let cur: Section | null = null;
  try {
    parseLines(
      groupRounds(prepLines(typeof text === "string" ? text : "")),
      ctx,
      (n) => {
        if (!cur) cur = start("Set");
        cur.nodes.push(n);
      },
      (label) => {
        cur = start(label);
      },
    );
  } catch (e) {
    ctx.warnings.push(`Parser error: ${e instanceof Error ? e.message : "unknown"}`);
  }
  const p: ParsedSet = { sections, totals: emptyTotals(), warnings: ctx.warnings };
  p.totals = computeTotals(p);
  return p;
}

// ---------------------------------------------------------------- expand + totals

function walk(nodes: SetNode[], mult: number, section: string, out: Array<{ section: string; reps: number; item: SetItem }>): void {
  for (const n of nodes) {
    if (n.type === "item") out.push({ section, reps: mult * n.item.reps, item: n.item });
    else if (n.type === "repeat") walk(n.children, mult * n.times, section, out);
  }
}

/** Seconds of rest written on their own lines, rounds included. */
function restBetween(nodes: SetNode[]): number {
  let s = 0;
  for (const n of nodes) s += n.type === "rest" ? n.sec : n.type === "repeat" ? n.times * restBetween(n.children) : 0;
  return s;
}

export function expand(p: ParsedSet): Array<{ section: string; reps: number; item: SetItem }> {
  const out: Array<{ section: string; reps: number; item: SetItem }> = [];
  for (const s of p.sections) walk(s.nodes, 1, s.label, out);
  return out;
}

function leafSeconds(reps: number, it: SetItem): number {
  if (it.intervalSec !== null) return it.intervalSec * reps;
  const pace = (PACE_PER_100[it.zone] * (reps * it.distance)) / 100;
  return pace * KIND_MULT[it.kind] * STROKE_MULT[it.stroke] + (it.restSec ?? 0) * reps;
}

function computeTotals(p: ParsedSet): Totals {
  const t = emptyTotals();
  let sec = 0;
  let load = 0;
  for (const { reps, item } of expand(p)) {
    const m = reps * item.distance;
    t.distance += m;
    t.byStroke[item.stroke] += m;
    t.byKind[item.kind] += m;
    t.byZone[item.zone] += m;
    if (item.zone >= 3) t.hardMetres += m;
    load += (m * ZONE_WEIGHT[item.zone]) / 100;
    sec += leafSeconds(reps, item);
  }
  for (const s of p.sections) sec += restBetween(s.nodes);
  t.estMinutes = round1(sec / 60);
  t.load = round1(load);
  return t;
}

// ---------------------------------------------------------------- formatting

function fmtItem(it: SetItem): string {
  const parts: string[] = [it.reps > 1 ? `${it.reps} × ${it.distance}` : String(it.distance), it.stroke];
  const buoy = it.equipment.includes("pull buoy");
  if (it.kind !== "swim" && !(it.kind === "pull" && buoy)) parts.push(it.kind);
  parts.push(...it.equipment);
  if (it.intervalSec !== null) parts.push(`@${fmtTime(it.intervalSec)}`);
  if (it.restSec !== null) parts.push(`r:${it.restSec}`);
  if (!it.zoneInferred && zoneOf(it.note) !== it.zone) parts.push(ZONE_WORD[it.zone]);
  let s = parts.join(" ");
  if (it.note) s += ` — ${it.note.includes(",") ? `(${it.note})` : it.note}`;
  return s;
}

function fmtNode(n: SetNode): string {
  if (n.type === "item") return fmtItem(n.item);
  if (n.type === "note") return n.text;
  if (n.type === "rest") return `${fmtTime(n.sec)} rest`;
  return `${n.times} × (${n.children.map(fmtNode).join(", ")})`;
}

export function formatSet(p: ParsedSet): string {
  const blocks: string[] = [];
  p.sections.forEach((s, i) => {
    const lines: string[] = [];
    if (!(i === 0 && s.label === "Set")) lines.push(s.label in SECTION_ZONE ? s.label : `${s.label}:`);
    for (const n of s.nodes) lines.push(fmtNode(n));
    blocks.push(lines.join("\n"));
  });
  blocks.push(`Total ${p.totals.distance.toLocaleString("en-GB")} m`);
  return blocks.filter((b) => b.length > 0).join("\n\n");
}

// ---------------------------------------------------------------- sheets

const HEADER = ["Date", "Session", "Section", "Reps", "Distance (m)", "Stroke", "Type", "Interval", "Zone", "Metres", "Notes"];

export function toSheetRows(p: ParsedSet, meta?: { date?: string; session?: string }): string[][] {
  const date = clean(meta?.date ?? "");
  const session = clean(meta?.session ?? "");
  const rows: string[][] = [HEADER.slice()];
  for (const { section, reps, item } of expand(p)) {
    const notes = [item.note, item.restSec !== null ? `rest ${item.restSec}s` : "", item.equipment.join(", ")].filter(Boolean).join("; ");
    rows.push([
      date, session, section, String(reps), String(item.distance), item.stroke, item.kind,
      item.intervalSec !== null ? fmtTime(item.intervalSec) : "", String(item.zone),
      String(reps * item.distance), notes,
    ].map(clean));
  }
  rows.push(HEADER.map(() => ""));
  rows.push([date, session, "Total", "", "", "", "", "", "", String(p.totals.distance), `est ${p.totals.estMinutes} min; load ${p.totals.load}`].map(clean));
  return rows;
}

export function toTSV(p: ParsedSet, meta?: { date?: string; session?: string }): string {
  return toSheetRows(p, meta).map((r) => r.join("\t")).join("\n");
}
