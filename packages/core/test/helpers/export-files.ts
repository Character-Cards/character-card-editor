// What a reader finds in a PNG or CHARX that holds a V4 card and its V3 export (fixtures/README.md, "Container cases"
// under "Export cases"), as a JSON value both sides of a comparison can give: spec-export.test.ts and the cross-check's
// export aspect observe ccedit's file and the reference's the same way. Files are read with the reference's readers.
import { zlibSync } from "fflate";
import { readChunks, textChunk, textKeyword, type PngChunk } from "../../src/container/png.ts";
import type { Json } from "../../src/json.ts";
import { detect, read, refValidate } from "./reference.ts";
import { makePng } from "./png.ts";
import { withoutOwn } from "./without-own.ts";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** The bytes an export test hands a writer for an asset path; the same text the reference's own test uses. */
export const assetBytes = (path: string): Uint8Array => encoder.encode(`bytes of ${path}`);

/** A picture holding the given chunks (a tEXt, zTXt or iTXt with a keyword, or another chunk type) after its IDAT. */
export function pictureWith(chunks: readonly { type: string; keyword?: string }[]): Uint8Array {
  const made = chunks.map((c): PngChunk => {
    if (c.keyword === undefined) return { type: c.type, data: new Uint8Array([1, 2, 3, 4, 5, 6, 7]) };
    const key = encoder.encode(c.keyword);
    if (c.type === "tEXt") return textChunk(c.keyword, "text");
    // zTXt: keyword, NUL, method 0, zlib data. iTXt: keyword, NUL, not compressed, method, empty language and
    // translated keyword, text.
    if (c.type === "zTXt") return { type: c.type, data: new Uint8Array([...key, 0, 0, ...zlibSync(encoder.encode("text"))]) };
    return { type: c.type, data: new Uint8Array([...key, 0, 0, 0, 0, 0, ...encoder.encode("text")]) };
  });
  return makePng(made);
}

/** The chunks other than IHDR, IDAT and IEND, as `{type, keyword?}`; then whether the file ends with IEND. */
function chunkList(png: Uint8Array): { chunks: Json[]; endsWithIend: boolean } {
  const all = readChunks(png);
  const chunks = all.filter((c) => !["IHDR", "IDAT", "IEND"].includes(c.type)).map((c): Json => {
    const keyword = ["tEXt", "zTXt", "iTXt"].includes(c.type) ? textKeyword(c) : null;
    return keyword === null ? { type: c.type } : { type: c.type, keyword };
  });
  return { chunks, endsWithIend: all.at(-1)?.type === "IEND" };
}

/** The local file headers in file order: each name, and whether every entry is stored and dated 1980-01-01 00:00. */
function archiveEntries(bytes: Uint8Array): { names: string[]; storedAndDated: boolean } {
  const names: string[] = [];
  let storedAndDated = true;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = 0; at + 30 <= bytes.length && dv.getUint32(at, true) === 0x04034b50;) {
    const size = dv.getUint32(at + 18, true);
    const nameLength = dv.getUint16(at + 26, true);
    const extraLength = dv.getUint16(at + 28, true);
    if (dv.getUint16(at + 8, true) !== 0 || dv.getUint16(at + 10, true) !== 0 || dv.getUint16(at + 12, true) !== ((1 << 5) | 1)) storedAndDated = false;
    names.push(decoder.decode(bytes.subarray(at + 30, at + 30 + nameLength)));
    at += 30 + nameLength + extraLength + size;
  }
  return { names, storedAndDated };
}

/** The cards a reader finds, in the order found or (`bySource`, for a CHARX, whose order the reader doesn't promise)
 * sorted by source, with ccedit's own keys removed. */
const cardsOf = (bytes: Uint8Array, bySource = false): Json[] => {
  const cards = detect(bytes).cards.map((c) => ({ source: c.source, version: c.version, card: withoutOwn(c.card as Json) }));
  return bySource ? cards.sort((a, b) => (a.source < b.source ? -1 : a.source > b.source ? 1 : 0)) : cards;
};

/** The schema errors of the V3 card in the file, as the reference's validate gives them for its version. */
function v3Errors(bytes: Uint8Array): Json {
  const v3 = detect(bytes).cards.find((c) => c.version === "v3" || c.version === "v3.1");
  if (v3 === undefined) return "no V3 card";
  return refValidate(v3.card as never, v3.version!).errors as unknown as Json;
}

/** A PNG: its chunks in order, the cards found, the version read, and the V3 card's schema errors. */
export function observePng(bytes: Uint8Array): Json {
  const { chunks, endsWithIend } = chunkList(bytes);
  return { chunks, endsWithIend, cards: cardsOf(bytes), version: read(bytes).version, v3Errors: v3Errors(bytes) };
}

/** A CHARX: its files in order, whether stored and dated, the cards found (by source), the version read, the assets read (path
 * and bytes as text) and the V3 card's schema errors. */
export function observeCharx(bytes: Uint8Array): Json {
  const { names, storedAndDated } = archiveEntries(bytes);
  const r = read(bytes);
  return {
    files: names, storedAndDated, cards: cardsOf(bytes, true), version: r.version,
    assets: r.assets.map((a) => ({ path: a.path, bytes: decoder.decode(a.bytes) })), v3Errors: v3Errors(bytes),
  };
}

/** A writer's result as a value: what a reader finds, or `{ error, message }` with the name of what it threw and its
 * message. */
export function observeWrite(kind: "png" | "charx", write: () => Uint8Array): Json {
  let bytes: Uint8Array;
  try { bytes = write(); } catch (e) { return e instanceof Error ? { error: e.name, message: e.message } : { error: String(e), message: String(e) }; }
  return kind === "png" ? observePng(bytes) : observeCharx(bytes);
}
