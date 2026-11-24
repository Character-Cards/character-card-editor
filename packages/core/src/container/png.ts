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

export function isPng(bytes: Uint8Array): boolean {
  return bytes.length >= 8 && PNG_SIGNATURE.every((b, i) => bytes[i] === b);
}

export function readChunks(bytes: Uint8Array): PngChunk[] {
  return readPng(bytes).chunks;
}

/** The chunks up to IEND, and how many bytes follow IEND (they belong to no chunk and are not carried). */
export function readPng(bytes: Uint8Array): { chunks: PngChunk[]; trailing: number } {
  if (!isPng(bytes)) throw new ReadError("bad-png", "The file is not a PNG picture.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: PngChunk[] = [];
  let at = 8;
  while (at < bytes.length) {
    if (at + 12 > bytes.length) throw new ReadError("bad-png", "The PNG picture is cut short.");
    const length = view.getUint32(at);
    const end = at + 12 + length;
    if (end > bytes.length) throw new ReadError("bad-png", "The PNG picture is cut short.");
    const typeBytes = bytes.subarray(at + 4, at + 8);
    const data = bytes.slice(at + 8, at + 8 + length);
    if (crc32(typeBytes, data) !== view.getUint32(at + 8 + length)) {
      throw new ReadError("bad-crc", `The PNG chunk at byte ${at} is damaged (bad checksum).`);
    }
    const type = fromLatin1(typeBytes);
    chunks.push({ type, data });
    at = end;
    if (type === "IEND") break;
  }
  if (chunks.at(-1)?.type !== "IEND") throw new ReadError("bad-png", "The PNG picture has no end chunk.");
  return { chunks, trailing: bytes.length - at };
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

/** The keyword of a text chunk (tEXt, zTXt or iTXt: each starts with its keyword and a 0), else null. */
export function textKeyword(chunk: PngChunk): string | null {
  if (chunk.type !== "tEXt" && chunk.type !== "zTXt" && chunk.type !== "iTXt") return null;
  const zero = chunk.data.indexOf(0);
  return zero < 0 ? null : fromLatin1(chunk.data.subarray(0, zero));
}

export function readText(chunk: PngChunk): { keyword: string; text: string } | null {
  if (chunk.type !== "tEXt") return null;
  const zero = chunk.data.indexOf(0);
  if (zero < 0) return null;
  return { keyword: fromLatin1(chunk.data.subarray(0, zero)), text: fromLatin1(chunk.data.subarray(zero + 1)) };
}
