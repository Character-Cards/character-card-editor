import { unzipSync } from "fflate";
import { ReadError } from "../errors.ts";
import type { Binaries } from "../model.ts";
import { isPng, readChunks, readText, writeChunks, type PngChunk } from "./png.ts";

export type PayloadLocation =
  | { kind: "json-file" }
  | { kind: "png-chunk"; keyword: "ccv4" | "ccv3" | "chara" }
  | { kind: "charx-file"; path: "card_v4.json" | "card.json" };

export interface Payload {
  location: PayloadLocation;
  /** The parsed JSON, or undefined when it couldn't be parsed (then `error` says why). */
  json: unknown;
  error?: string;
}

export interface Unpacked {
  container: "json" | "png" | "apng" | "charx";
  payloads: Payload[];
  chosen: Payload;
  binaries: Binaries;
}

export interface UnpackOptions {
  /** §4.4: refuse an archive that expands beyond this many bytes. Default 512 MiB. */
  maxExpanded?: number;
}

const CARD_KEYWORDS = ["ccv4", "ccv3", "chara"] as const;
const ASSET_PREFIX = "chara-ext-asset_:";
const decoder = new TextDecoder("utf-8");

function parseJsonText(text: string): unknown {
  return JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
}

function decodeChunkPayload(text: string): { json: unknown; error?: string } {
  try {
    return { json: parseJsonText(decoder.decode(Uint8Array.fromBase64(text.trim()))) };
  } catch {
    try {
      if (text.trimStart().startsWith("{")) return { json: parseJsonText(text) };
    } catch {
      /* fall through */
    }
    return { json: undefined, error: "not base64 JSON" };
  }
}

function choose(payloads: Payload[]): Payload {
  const chosen = payloads.find((p) => p.json !== undefined);
  if (!chosen) {
    const why = payloads.length ? payloads.map((p) => p.error).join("; ") : "no card data found";
    throw new ReadError(payloads.length ? "bad-json" : "no-card", `The file holds no readable card (${why}).`);
  }
  return chosen;
}

function unpackPng(bytes: Uint8Array): Unpacked {
  const chunks = readChunks(bytes);
  const found = new Map<string, string>();
  const assets: Record<string, Uint8Array> = {};
  const image: PngChunk[] = [];
  for (const chunk of chunks) {
    const t = readText(chunk);
    if (t && (CARD_KEYWORDS as readonly string[]).includes(t.keyword)) {
      if (!found.has(t.keyword)) found.set(t.keyword, t.text); // §4.2: a reader that finds several uses the first
      continue;
    }
    if (t && t.keyword.startsWith(ASSET_PREFIX)) {
      try {
        assets[`__asset:${t.keyword.slice(ASSET_PREFIX.length)}`] = Uint8Array.fromBase64(t.text.trim());
      } catch {
        /* a damaged legacy asset is left out; the original file still has it */
      }
      continue;
    }
    image.push(chunk);
  }
  const payloads: Payload[] = CARD_KEYWORDS.filter((k) => found.has(k)).map((keyword) => ({
    location: { kind: "png-chunk", keyword },
    ...decodeChunkPayload(found.get(keyword)!),
  }));
  if (!payloads.length) throw new ReadError("no-card", "The picture holds no card.");
  return {
    container: chunks.some((c) => c.type === "acTL") ? "apng" : "png",
    payloads,
    chosen: choose(payloads),
    binaries: { image: writeChunks(image), assets },
  };
}

function unpackCharx(bytes: Uint8Array, maxExpanded: number): Unpacked {
  let files: Record<string, Uint8Array>;
  let expanded = 0;
  try {
    files = unzipSync(bytes, {
      filter: (f) => {
        expanded += f.originalSize;
        if (expanded > maxExpanded) throw new ReadError("too-large", "The CHARX archive expands to more than the limit.");
        return true;
      },
    });
  } catch (e) {
    if (e instanceof ReadError) throw e;
    throw new ReadError("bad-zip", "The file is not a readable CHARX (zip) archive.");
  }
  const payloads: Payload[] = [];
  for (const path of ["card_v4.json", "card.json"] as const) {
    const data = files[path];
    if (!data) continue;
    try {
      payloads.push({ location: { kind: "charx-file", path }, json: parseJsonText(decoder.decode(data)) });
    } catch {
      payloads.push({ location: { kind: "charx-file", path }, json: undefined, error: `${path} is not JSON` });
    }
  }
  if (!payloads.length) throw new ReadError("no-card", "The CHARX archive has no card_v4.json or card.json.");
  const assets: Record<string, Uint8Array> = {};
  for (const [path, data] of Object.entries(files)) {
    if (path === "card_v4.json" || path === "card.json" || path.endsWith("/")) continue;
    assets[`embeded://${path}`] = data;
  }
  return { container: "charx", payloads, chosen: choose(payloads), binaries: { assets } };
}

export function unpack(bytes: Uint8Array, options: UnpackOptions = {}): Unpacked {
  if (isPng(bytes)) return unpackPng(bytes);
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return unpackCharx(bytes, options.maxExpanded ?? 512 * 1024 * 1024);
  let json: unknown;
  try {
    json = parseJsonText(decoder.decode(bytes));
  } catch {
    throw new ReadError("bad-json", "The file is not JSON, a PNG picture or a CHARX archive.");
  }
  const payload: Payload = { location: { kind: "json-file" }, json };
  return { container: "json", payloads: [payload], chosen: payload, binaries: { assets: {} } };
}
