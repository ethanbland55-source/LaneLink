/**
 * Clean up a set read from a photo. Only fixes look-alike slips (O for 0, l for
 * 1, "a" for "@") where the surrounding text leaves one sensible reading; any
 * word it doesn't know is left exactly as read.
 */

const WORDS = [
  "warm", "up", "main", "set", "pre", "cool", "down", "swim", "recovery", "round", "rounds", "total",
  "free", "freestyle", "back", "backstroke", "breast", "breaststroke", "fly", "butterfly", "medley", "choice", "mixed",
  "kick", "pull", "drill", "paddles", "fins", "snorkel", "buoy", "band",
  "easy", "steady", "aerobic", "moderate", "threshold", "hard", "strong", "fast", "sprint", "max", "race", "pace", "hold", "desc", "descend", "build",
  "rest", "dive", "turn", "push", "start", "best", "average", "odd", "even", "scull",
];

/** Letters that look alike collapse to one, so "sprlnt", "5print" and "sprin+" all match "sprint". */
const shape = (w: string) =>
  w.toLowerCase().replace(/rn/g, "m").replace(/w/g, "m").replace(/[1l|!]/g, "i").replace(/0/g, "o").replace(/5/g, "s").replace(/\+/g, "t").replace(/3/g, "e").replace(/4/g, "a").replace(/9/g, "g");

const BY_SHAPE = new Map<string, string | null>();
for (const w of WORDS) BY_SHAPE.set(shape(w), BY_SHAPE.has(shape(w)) ? null : w);

const digits = (s: string) => s.replace(/[oOQD]/g, "0").replace(/[lI|!]/g, "1");
const D = "[0-9oOQDlI|!]";

function word(tok: string): string {
  const m = /^([^A-Za-z0-9|!+]*)(.*?)([^A-Za-z0-9|!+]*)$/.exec(tok)!;
  const w = m[2];
  if (!/[A-Za-z]/.test(w)) return tok;
  if (WORDS.includes(w.toLowerCase())) return /^[A-Za-z][a-z]+$/.test(w) || w === w.toUpperCase() ? tok : m[1] + w[0] + w.slice(1).toLowerCase() + m[3];
  if (/^[1lI|!][MW]$/.test(w)) return m[1] + "IM" + m[3];
  const hit = w.length >= 3 ? BY_SHAPE.get(shape(w)) : null;
  if (!hit) return tok;
  return m[1] + (/^[A-Z]/.test(w) ? hit[0].toUpperCase() + hit.slice(1) : hit) + m[3];
}

function line(l: string): string {
  const indent = /^\s*/.exec(l)![0];
  let s = l.trim().replace(/[“”"]/g, "").replace(/×/g, "x").replace(/^[•·*]\s*/, "- ");
  // Words run together: Backstroke03:40, FCScull25
  s = s.replace(/([A-Za-z]{3,})(?=\d{2})/g, "$1 ").replace(/(?<![A-Za-z])(FC|BK|BC|FS|BR)(?=[A-Z][A-Za-z]{3,})/g, "$1 ");
  s = s.replace(/(\d)(FC|BK|BC|FS|BR|IM)(?![a-z])/g, "$1 $2");
  // Times: 1;30, l:3O, 1: 30
  s = s.replace(new RegExp(`(?<![A-Za-z0-9])(@?)(${D}{1,2})\\s?[:;]\\s?(${D}{2})(?![A-Za-z0-9])`, "g"), (_, at, a, b) => `${at}${digits(a)}:${digits(b)}`);
  // An @ read as a, Q, © … straight before a time
  s = s.replace(/(^|[\s0-9)]|[A-Za-z](?=a))(?:[aQGCe©®]|\(a\)|\(@)\s?([0-9oOlI|]{1,2})[:;]([0-9oO]{2})(?!\d)/g, (_, pre, a, b) => `${pre}${/\s/.test(pre) ? "" : " "}@${digits(a)}:${digits(b)}`);
  // … or as a 0: "IM 01:40", unless something else introduces the time
  s = s.replace(/(?<!\b(?:on|in|rest|r|from|to|at))(\s)0(\d:\d{2})(?!\d)/gi, "$1@$2");
  s = s.replace(/([^\s(])@/g, "$1 @").replace(/@\s+/g, "@");
  // "100 IM" run together: 1001M would be a kilometre
  s = s.replace(/(\d[05])[1lI|!][MW](?![A-Za-z0-9])/g, "$1 IM");
  // Repeats: 4xl00, 8 x 5O, 10X100
  s = s.replace(new RegExp(`(?<![A-Za-z0-9])(${D}{1,2})\\s*[xX*]\\s*(${D}{2,4})(?=$|[^0-9]|[a-z])`, "g"), (all, a, b) =>
    /\d/.test(a + b) && /^\d+$/.test(digits(b)) ? `${digits(a)} x ${digits(b)}` : all);
  s = s.replace(/(?<![A-Za-z0-9])(\d{1,2})\s*[xX]\s*\(/g, "$1 x (");
  // Distances: 2OO, l00
  s = s.replace(new RegExp(`(?<![A-Za-z0-9:@])(${D}{2,4})(?![A-Za-z0-9:])`, "g"), (all, a) => (/\d/.test(a) && /0$/.test(digits(a)) ? digits(a) : all));
  // A coach's own total beside a heading ("Warm Up 1000 / 00:20") is not a swim
  s = s.replace(/^([A-Za-z][A-Za-z -]*?)\s+\d{3,4}\s*m?\s*\/\s*@?\d{1,2}:\d{2}$/i, "$1");
  // Words stuck to numbers: 400free (but not 200m, 50s, 1k)
  s = s.replace(/(\d)([A-Za-z]{3,})/g, "$1 $2").replace(/^(wu|cd)(?=\d)/i, "$1 ").replace(/,(?=\S)/g, ", ").replace(/([A-Za-z0-9)])\(/g, "$1 (");
  return (indent ? "  " : "") + s.split(/\s+/).map(word).join(" ");
}

export function tidySet(text: string): string {
  return text.split(/\r?\n/).filter((l) => /[A-Za-z0-9]/.test(l)).map(line).join("\n");
}
