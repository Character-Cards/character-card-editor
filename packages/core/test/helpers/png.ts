import { zlibSync } from "fflate";
import { textChunk, writeChunks, type PngChunk } from "../../src/container/png.ts";

const u32 = (n: number) => new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);

/** A valid 1×1 RGBA PNG with `extra` chunks inserted before IEND. */
export function makePng(extra: PngChunk[] = [], opts: { apng?: boolean } = {}): Uint8Array {
  const ihdr = new Uint8Array([...u32(1), ...u32(1), 8, 6, 0, 0, 0]);
  const idat = zlibSync(new Uint8Array([0, 255, 0, 0, 255]));
  const actl = new Uint8Array([...u32(1), ...u32(0)]);
  return writeChunks([
    { type: "IHDR", data: ihdr },
    ...(opts.apng ? [{ type: "acTL", data: actl }] : []),
    { type: "IDAT", data: idat },
    ...extra,
    { type: "IEND", data: new Uint8Array() },
  ]);
}

/** A tEXt chunk whose text is `json` as base64 UTF-8, the way cards are stored. */
export const cardChunk = (keyword: string, json: unknown): PngChunk =>
  textChunk(keyword, new TextEncoder().encode(JSON.stringify(json)).toBase64());
