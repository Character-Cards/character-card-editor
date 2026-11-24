import { unzipSync } from "fflate";
import { ReadError } from "../errors.ts";
import type { Binaries } from "../model.ts";
import { isPng, readPng, readText, writeChunks, type PngChunk } from "./png.ts";
import { moduleMember, parseRisum, readRisum } from "./risum.ts";
import { isVoxtaPackage, voxtaItems } from "./voxpkg.ts";

export type PayloadLocation =
  | { kind: "json-file" }
  | { kind: "png-chunk"; keyword: "ccv4" | "ccv3" | "chara" }
  | { kind: "charx-file"; path: "card_v4.json" | "card.json" }
  /** A RisuAI module: the `.risum` file itself, or (with `path`) a module CHARX's member. */
  | { kind: "risum"; path?: string }
  | { kind: "voxpkg-file"; path: string };

export interface Payload {
  location: PayloadLocation;
  /** The parsed JSON, or undefined when it couldn't be parsed (then `error` says why). */
  json: unknown;
  error?: string;
}

/** Something the container held that the lift won't carry (loss), or a harmless repeat (info). */
export interface UnpackNote {
  kind: "loss" | "info";
  message: string;
}

export interface Unpacked {
  container: "json" | "png" | "apng" | "charx" | "risum";
  payloads: Payload[];
  chosen: Payload;
  binaries: Binaries;
  notes: UnpackNote[];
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

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

function unpackPng(bytes: Uint8Array): Unpacked {
  const { chunks, trailing } = readPng(bytes);
  const found = new Map<string, string>();
  const assets: Record<string, Uint8Array> = {};
  const image: PngChunk[] = [];
  const notes: UnpackNote[] = [];
  if (trailing > 0) {
    notes.push({ kind: "loss", message: `The picture has ${trailing} bytes after its end chunk (IEND); they belong to no chunk and are not carried.` });
  }
  for (const chunk of chunks) {
    const t = readText(chunk);
    if (t && (CARD_KEYWORDS as readonly string[]).includes(t.keyword)) {
      const first = found.get(t.keyword);
      if (first === undefined) found.set(t.keyword, t.text); // §4.2: a reader that finds several uses the first
      else if (first === t.text) notes.push({ kind: "info", message: `The picture repeats its ${t.keyword} card chunk exactly; the copy was ignored.` });
      else notes.push({ kind: "loss", message: `The picture holds a second, different ${t.keyword} card chunk; a reader uses the first, so the second was left out.` });
      continue;
    }
    if (t && t.keyword.startsWith(ASSET_PREFIX)) {
      const key = `__asset:${t.keyword.slice(ASSET_PREFIX.length)}`;
      let data: Uint8Array;
      try {
        data = Uint8Array.fromBase64(t.text.trim());
      } catch {
        notes.push({ kind: "loss", message: `The legacy asset chunk ${JSON.stringify(t.keyword)} is damaged (not base64) and was left out.` });
        continue;
      }
      const had = assets[key];
      if (had) {
        notes.push(sameBytes(had, data)
          ? { kind: "info", message: `The legacy asset chunk ${JSON.stringify(t.keyword)} appears more than once with the same file; one copy is kept.` }
          : { kind: "loss", message: `The legacy asset chunk ${JSON.stringify(t.keyword)} appears more than once with different files; the later one replaced the earlier, which was left out.` });
      }
      assets[key] = data;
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
    notes,
  };
}

const isZip = (bytes: Uint8Array): boolean => bytes[0] === 0x50 && bytes[1] === 0x4b;

const DEFAULT_MAX_EXPANDED = 512 * 1024 * 1024;

/** A zip's members by path, in archive order, refusing an archive that expands beyond `maxExpanded` (§4.4). */
export function unzipMembers(bytes: Uint8Array, maxExpanded: number): Map<string, Uint8Array> {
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
  return new Map(Object.entries(files));
}

function unpackCharx(bytes: Uint8Array, maxExpanded: number): Unpacked {
  return charxOf(unzipMembers(bytes, maxExpanded));
}

function charxOf(members: ReadonlyMap<string, Uint8Array>): Unpacked {
  const files = Object.fromEntries(members);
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
  const member = moduleMember(files);
  if (!payloads.length && member !== undefined) {
    // A module CHARX (§2.2): its module.risum is the file; a lorebook has no place for the archive's other files.
    const payload: Payload = { location: { kind: "risum", path: member }, json: parseRisum(files[member]!) };
    const others = Object.keys(files).filter((p) => p !== member && !p.endsWith("/"));
    const notes: UnpackNote[] = others.length
      ? [{ kind: "loss", message: `The module CHARX also holds ${others.join(", ")}; a lorebook has no place for files, so ${others.length === 1 ? "it was" : "they were"} left out.` }]
      : [];
    return { container: "charx", payloads: [payload], chosen: payload, binaries: { assets: {} }, notes };
  }
  if (!payloads.length) throw new ReadError("no-card", "The CHARX archive has no card_v4.json or card.json.");
  const notes: UnpackNote[] = member === undefined ? []
    : [{ kind: "info", message: "This card carries a RisuAI module; import the .risum on its own to edit its lorebook." }];
  const assets: Record<string, Uint8Array> = {};
  for (const [path, data] of Object.entries(files)) {
    if (path === "card_v4.json" || path === "card.json" || path.endsWith("/")) continue;
    assets[`embeded://${path}`] = data;
  }
  return { container: "charx", payloads, chosen: choose(payloads), binaries: { assets }, notes };
}

export function unpack(bytes: Uint8Array, options: UnpackOptions = {}): Unpacked {
  if (isPng(bytes)) return unpackPng(bytes);
  if (isZip(bytes)) return unpackCharx(bytes, options.maxExpanded ?? DEFAULT_MAX_EXPANDED);
  // A .risum starts 111, 0; JSON never starts with 111 ("o"), so any other version is a damaged module.
  if (bytes[0] === 111) {
    const payload: Payload = { location: { kind: "risum" }, json: readRisum(bytes) };
    return { container: "risum", payloads: [payload], chosen: payload, binaries: { assets: {} }, notes: [] };
  }
  let json: unknown;
  try {
    json = parseJsonText(decoder.decode(bytes));
  } catch {
    throw new ReadError("bad-json", "The file is not JSON, a PNG picture or a CHARX archive.");
  }
  const payload: Payload = { location: { kind: "json-file" }, json };
  return { container: "json", payloads: [payload], chosen: payload, binaries: { assets: {} }, notes: [] };
}

/** One item of a file (phase 7 §2.4): a character's or book's id and name inside a file that holds several. */
export interface ItemRef {
  id: string;
  label: string;
}

/** An unpacked item: null for a single-item file. */
export interface UnpackedItem extends Unpacked {
  item: ItemRef | null;
}

/** One entry per item; single-item containers return [{ ...unpack(bytes), item: null }]. */
export function unpackItems(bytes: Uint8Array, options: UnpackOptions = {}): UnpackedItem[] {
  if (isZip(bytes)) {
    const members = unzipMembers(bytes, options.maxExpanded ?? DEFAULT_MAX_EXPANDED);
    if (isVoxtaPackage(members)) return voxtaUnpacked(members);
    return [{ ...charxOf(members), item: null }];
  }
  return [{ ...unpack(bytes, options), item: null }];
}

/** A Voxta package's items (phase 7 §2.2), each with its one payload. The container reads as "charx": a zip of
 * files, written back as CHARX by default, so no consumer needs a new container value. */
function voxtaUnpacked(members: ReadonlyMap<string, Uint8Array>): UnpackedItem[] {
  return voxtaItems(members).map(({ json, binaries, item, path }) => {
    const payload: Payload = { location: { kind: "voxpkg-file", path }, json };
    return { container: "charx", payloads: [payload], chosen: payload, binaries, notes: [], item };
  });
}
