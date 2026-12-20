/** Minimal .xlsx → rows reader (first sheet), using the browser's own unzip. */
async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const ds = new (window as any).DecompressionStream("deflate-raw");
  const out = new Response(new Blob([data as BlobPart]).stream().pipeThrough(ds));
  return new Uint8Array(await out.arrayBuffer());
}

async function unzip(buf: ArrayBuffer): Promise<Map<string, Uint8Array>> {
  const v = new DataView(buf);
  const b = new Uint8Array(buf);
  let eocd = b.length - 22;
  while (eocd >= 0 && v.getUint32(eocd, true) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error("Not a zip file");
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const files = new Map<string, Uint8Array>();
  for (let i = 0; i < count; i++) {
    const method = v.getUint16(p + 10, true);
    const size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true), extra = v.getUint16(p + 30, true), comment = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nameLen));
    const lstart = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const raw = b.subarray(lstart, lstart + size);
    if (/sharedStrings|worksheets\/sheet1\.xml$/.test(name)) files.set(name, method === 8 ? await inflate(raw) : raw);
    p += 46 + nameLen + extra + comment;
  }
  return files;
}

export async function readXlsx(file: File): Promise<string[][]> {
  const files = await unzip(await file.arrayBuffer());
  const xml = (n: string) => {
    const k = [...files.keys()].find((x) => x.endsWith(n));
    return k ? new DOMParser().parseFromString(new TextDecoder().decode(files.get(k)!), "application/xml") : null;
  };
  const ss = [...(xml("sharedStrings.xml")?.getElementsByTagName("si") ?? [])].map((si) => si.textContent ?? "");
  const sheet = xml("sheet1.xml");
  if (!sheet) throw new Error("No sheet in that file");
  const col = (ref: string) => ref.replace(/\d+/g, "").split("").reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1;
  return [...sheet.getElementsByTagName("row")].map((row) => {
    const out: string[] = [];
    for (const c of [...row.getElementsByTagName("c")]) {
      const v = c.getElementsByTagName("v")[0]?.textContent ?? c.getElementsByTagName("t")[0]?.textContent ?? "";
      out[col(c.getAttribute("r") ?? "A")] = c.getAttribute("t") === "s" ? ss[Number(v)] ?? "" : v;
    }
    return Array.from(out, (x) => x ?? "");
  });
}
