import { ReadError } from "../errors.ts";

export interface PngChunk {
  type: string;
  data: Uint8Array;
}

export const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(...parts: Uint8Array[]): number {
  let c = 0xffffffff;
  for (const part of parts) for (const b of part) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const latin1 = (s: string): Uint8Array => Uint8Array.from(s, (ch) => ch.charCodeAt(0) & 0xff);
/** Latin-1 text from bytes, in 32 KiB slices so large chunks don't overflow the call stack. */
const fromLatin1 = (b: Uint8Array): string => {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return s;
};

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const BASE64_VALUE = new Int16Array(256).fill(-1);
for (let i = 0; i < 64; i++) BASE64_VALUE[BASE64.charCodeAt(i)] = i;

/** A chunk's base64 text as bytes (packages/CHOICES.md, "Base64"): whitespace is ignored, and so is `=` padding at
 * the end; any other character outside the alphabet gives null. A length that is not a multiple of four is read for
 * the bits that make whole bytes. */
export function decodeBase64(text: string): Uint8Array | null {
  const spaced = text.replace(/\s/g, "");
  // Trailing `=` trimmed with a loop: `/=+$/` retries at every `=` of a run that is not at the end, which is
  // quadratic (1 MB of `=` then a letter took minutes).
  let end = spaced.length;
  while (end > 0 && spaced.charCodeAt(end - 1) === 61) end--;
  const clean = end === spaced.length ? spaced : spaced.slice(0, end);
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let bits = 0;
  let value = 0;
  let at = 0;
  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i);
    const v = code < 256 ? BASE64_VALUE[code]! : -1;
    if (v < 0) return null;
    value = ((value << 6) | v) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[at++] = (value >> bits) & 0xff;
    }
  }
  return out.subarray(0, at);
}

export function isPng(bytes: Uint8Array): boolean {
  return bytes.length >= 8 && PNG_SIGNATURE.every((b, i) => bytes[i] === b);
}

export function readChunks(bytes: Uint8Array, limits: PngLimits = "reader"): PngChunk[] {
  return readPng(bytes, limits).chunks;
}

/** The most card chunks (`chara`, `ccv3`, `ccv4`, in any text form) a reader keeps; a PNG with more is refused
 * (packages/CHOICES.md, "PNG chunks"): each kept chunk costs an object and its strings. The reference's 100,000
 * (character-card-specs 70658ea), down from 1,000,000; a writer's picture may still hold MAX_PICTURE_CHUNKS. */
export const MAX_CARD_CHUNKS = 100_000;
/** The most asset chunks (`chara-ext-asset_…`, in any text form) a reader keeps, counted apart from the card chunks. */
export const MAX_ASSET_CHUNKS = 100_000;
/** The most chunks of any kind in a picture a writer takes. */
export const MAX_PICTURE_CHUNKS = 1_000_000;

/** "reader": the card and asset chunks are capped (MAX_CARD_CHUNKS, MAX_ASSET_CHUNKS), others not. "picture" (a
 * writer's picture): the chunks of any kind are (MAX_PICTURE_CHUNKS). */
export type PngLimits = "reader" | "picture";

const TEXT = 0x74455874;
const ZTXT = 0x7a545874;
const ITXT = 0x69545874;
const CCV = latin1("ccv");
const CHARA = latin1("chara");
const ASSET_PREFIX = latin1("chara-ext-asset_");
const startsWith = (b: Uint8Array, at: number, end: number, word: Uint8Array): boolean => {
  if (end - at < word.length) return false;
  for (let i = 0; i < word.length; i++) if (b[at + i] !== word[i]) return false;
  return true;
};

/**
 * Whether the text chunk data `b[start..end)` is a card chunk's (keyword `chara`, `ccv3` or `ccv4`, then a NUL) or an
 * asset chunk's (`chara-ext-asset_…`, then a NUL), else null. Told from the bytes, as the reference tells it, so
 * nothing is built for a chunk before it is counted. An asset keyword longer than `maxKeyword` (the longest string, by
 * default) is no keyword. `start` is where the chunk's data starts: its type is the 4 bytes before.
 */
export function chunkKind(b: Uint8Array, start: number, end: number, maxKeyword: number = MAX_PNG_TEXT): "card" | "asset" | null {
  const code = ((b[start - 4]! << 24) | (b[start - 3]! << 16) | (b[start - 2]! << 8) | b[start - 1]!) >>> 0;
  if (code !== TEXT && code !== ZTXT && code !== ITXT) return null;
  if (startsWith(b, start, end, CCV)) {
    return start + 4 < end && (b[start + 3] === 0x33 || b[start + 3] === 0x34) && b[start + 4] === 0 ? "card" : null;
  }
  if (!startsWith(b, start, end, CHARA)) return null;
  if (start + 5 < end && b[start + 5] === 0) return "card";
  if (!startsWith(b, start, end, ASSET_PREFIX)) return null;
  for (let i = start + ASSET_PREFIX.length; i < end && i - start <= maxKeyword; i++) if (b[i] === 0) return "asset";
  return null;
}

/** The chunks up to IEND, and how many bytes follow IEND (they belong to no chunk and are not carried). */
/** `badEndCrc`: the IEND chunk is empty but its checksum is wrong. Some card exports end with an IEND whose CRC is
 * 00000000; an empty chunk guards nothing, so the file is still read, with a note (packages/CHOICES.md, "PNG, damage";
 * fixtures/spec/containers/png-iend-bad-crc). The chunks are capped by `limits` (PngLimits), each counted before
 * anything is built for it; a PNG past a cap is ReadError("bad-png") with the reference's message. */
export function readPng(bytes: Uint8Array, limits: PngLimits = "reader"): { chunks: PngChunk[]; trailing: number; badEndCrc: boolean } {
  if (!isPng(bytes)) throw new ReadError("bad-png", "The file is not a PNG picture.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: PngChunk[] = [];
  let at = 8;
  let badEndCrc = false;
  let cards = 0;
  let assets = 0;
  while (at < bytes.length) {
    if (at + 12 > bytes.length) throw new ReadError("bad-png", "The PNG picture is cut short.");
    const length = view.getUint32(at);
    const end = at + 12 + length;
    if (end > bytes.length) throw new ReadError("bad-png", "The PNG picture is cut short.");
    const typeBytes = bytes.subarray(at + 4, at + 8);
    if (crc32(typeBytes, bytes.subarray(at + 8, at + 8 + length)) !== view.getUint32(at + 8 + length)) {
      if (length === 0 && fromLatin1(typeBytes) === "IEND") badEndCrc = true;
      else throw new ReadError("bad-crc", `The PNG chunk at byte ${at} is damaged (bad checksum).`);
    }
    if (limits === "picture") {
      if (chunks.length >= MAX_PICTURE_CHUNKS) throw new ReadError("bad-png", `bad PNG: more than ${MAX_PICTURE_CHUNKS} chunks`);
    } else {
      const kind = chunkKind(bytes, at + 8, at + 8 + length);
      if (kind === "asset" && assets++ >= MAX_ASSET_CHUNKS) throw new ReadError("bad-png", `bad PNG: more than ${MAX_ASSET_CHUNKS} asset chunks`);
      if (kind === "card" && cards++ >= MAX_CARD_CHUNKS) throw new ReadError("bad-png", `bad PNG: more than ${MAX_CARD_CHUNKS} card chunks`);
    }
    const data = bytes.slice(at + 8, at + 8 + length);
    const type = fromLatin1(typeBytes);
    chunks.push({ type, data });
    at = end;
    if (type === "IEND") break;
  }
  if (chunks.at(-1)?.type !== "IEND") throw new ReadError("bad-png", "The PNG picture has no end chunk.");
  return { chunks, trailing: bytes.length - at, badEndCrc };
}

/** A card or asset chunk a reader kept, and where the whole chunk (length to checksum) lies in the file. */
export interface PlacedChunk extends PngChunk { start: number; end: number }
export interface CardChunksRead {
  /** The card and asset chunks (chunkKind), in order; nothing is kept for any other chunk. */
  chunks: PlacedChunk[];
  /** Where IEND starts, and its end. */
  iend: { start: number; end: number };
  trailing: number;
  badEndCrc: boolean;
  /** Whether an acTL chunk came before IEND (an animated picture). */
  apng: boolean;
}

/** The CRC of `b[from..to)`, with no view or array made for it. */
function crcOfRange(b: Uint8Array, from: number, to: number): number {
  let c = 0xffffffff;
  for (let i = from; i < to; i++) c = CRC_TABLE[(c ^ b[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
const IEND = 0x49454e44;
const ACTL = 0x6163544c;

/**
 * readPng for a reader (packages/CHOICES.md, "PNG chunks"; the reference's readChunks with onlyCards): the same checks,
 * caps and refusals, but only the card and asset chunks are kept, each with its place in the file. No object, view or
 * copy is made for any other chunk, so a picture of many small chunks costs its bytes; pictureWithout gives the
 * picture back from the file's bytes.
 */
export function readCardChunks(bytes: Uint8Array): CardChunksRead {
  if (!isPng(bytes)) throw new ReadError("bad-png", "The file is not a PNG picture.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: PlacedChunk[] = [];
  let at = 8;
  let badEndCrc = false;
  let apng = false;
  let cards = 0;
  let assets = 0;
  while (at < bytes.length) {
    if (at + 12 > bytes.length) throw new ReadError("bad-png", "The PNG picture is cut short.");
    const length = view.getUint32(at);
    const end = at + 12 + length;
    if (end > bytes.length) throw new ReadError("bad-png", "The PNG picture is cut short.");
    const code = view.getUint32(at + 4);
    if (crcOfRange(bytes, at + 4, at + 8 + length) !== view.getUint32(at + 8 + length)) {
      if (length === 0 && code === IEND) badEndCrc = true;
      else throw new ReadError("bad-crc", `The PNG chunk at byte ${at} is damaged (bad checksum).`);
    }
    if (code === IEND) return { chunks, iend: { start: at, end }, trailing: bytes.length - end, badEndCrc, apng };
    if (code === ACTL) apng = true;
    const kind = chunkKind(bytes, at + 8, at + 8 + length);
    if (kind === "asset" && assets++ >= MAX_ASSET_CHUNKS) throw new ReadError("bad-png", `bad PNG: more than ${MAX_ASSET_CHUNKS} asset chunks`);
    if (kind === "card" && cards++ >= MAX_CARD_CHUNKS) throw new ReadError("bad-png", `bad PNG: more than ${MAX_CARD_CHUNKS} card chunks`);
    if (kind !== null) chunks.push({ type: fromLatin1(bytes.subarray(at + 4, at + 8)), data: bytes.slice(at + 8, at + 8 + length), start: at, end });
    at = end;
  }
  throw new ReadError("bad-png", "The PNG picture has no end chunk.");
}

/** The picture readCardChunks read, without the chunks `dropped` (some of its `chunks`, in order): the file's bytes up
 * to IEND copied in runs around them, then IEND. The same bytes as writeChunks of the chunks kept, which rewrites
 * each checksum: every chunk's is right but an empty IEND's, which is written again. */
export function pictureWithout(bytes: Uint8Array, read: CardChunksRead, dropped: readonly PlacedChunk[]): Uint8Array {
  const iend = read.badEndCrc ? writeChunks([{ type: "IEND", data: new Uint8Array() }]).subarray(8) : bytes.subarray(read.iend.start, read.iend.end);
  let size = read.iend.start + iend.length;
  for (const c of dropped) size -= c.end - c.start;
  const out = new Uint8Array(size);
  let from = 0;
  let to = 0;
  for (const c of dropped) {
    out.set(bytes.subarray(from, c.start), to);
    to += c.start - from;
    from = c.end;
  }
  out.set(bytes.subarray(from, read.iend.start), to);
  out.set(iend, to + read.iend.start - from);
  return out;
}

export function writeChunks(chunks: readonly PngChunk[]): Uint8Array {
  const size = 8 + chunks.reduce((n, c) => n + 12 + c.data.length, 0);
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  out.set(PNG_SIGNATURE, 0);
  let at = 8;
  for (const c of chunks) {
    const type = latin1(c.type);
    view.setUint32(at, c.data.length);
    out.set(type, at + 4);
    out.set(c.data, at + 8);
    view.setUint32(at + 8 + c.data.length, crc32(type, c.data));
    at += 12 + c.data.length;
  }
  return out;
}

export function textChunk(keyword: string, text: string): PngChunk {
  const k = latin1(keyword);
  const t = latin1(text);
  const data = new Uint8Array(k.length + 1 + t.length);
  data.set(k, 0);
  data.set(t, k.length + 1);
  return { type: "tEXt", data };
}

/** The keyword of a text chunk (tEXt, zTXt or iTXt: each starts with its keyword and a 0), else null. A keyword
 * longer than `maxKeyword` (the longest string, by default) is no keyword (packages/CHOICES.md, "PNG chunks"):
 * building it would throw. */
export function textKeyword(chunk: PngChunk, maxKeyword: number = MAX_PNG_TEXT): string | null {
  if (chunk.type !== "tEXt" && chunk.type !== "zTXt" && chunk.type !== "iTXt") return null;
  const zero = chunk.data.indexOf(0);
  return zero < 0 || zero > maxKeyword ? null : fromLatin1(chunk.data.subarray(0, zero));
}

/** The longest string V8 can hold. A text chunk longer than this is skipped, not read: building its text would throw
 * and lose every other chunk (packages/CHOICES.md, Known limits "Longest PNG text"). */
export const MAX_PNG_TEXT = 0x1fffffe8;

/** The text of a tEXt chunk; null for another chunk, one with no keyword, or one whose text is longer than `max`. */
export function readText(chunk: PngChunk): { keyword: string; text: string } | null {
  return readTextWithin(chunk, MAX_PNG_TEXT);
}

/** readText with the length guards given, so it can be tested without a text of half a gigabyte: `max` for the
 * text, `maxKeyword` for the keyword (as textKeyword). */
export function readTextWithin(chunk: PngChunk, max: number, maxKeyword: number = MAX_PNG_TEXT): { keyword: string; text: string } | null {
  if (chunk.type !== "tEXt") return null;
  const zero = chunk.data.indexOf(0);
  if (zero < 0 || zero > maxKeyword) return null;
  if (chunk.data.length - zero - 1 > max) return null;
  return { keyword: fromLatin1(chunk.data.subarray(0, zero)), text: fromLatin1(chunk.data.subarray(zero + 1)) };
}
