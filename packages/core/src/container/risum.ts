/**
 * RisuAI modules (phase 7 §2.2): a `.risum` file, or a module CHARX (a zip holding a `module.risum` at any depth and
 * no card). A `.risum` is byte 111, version 0, a 32-bit little-endian length and that many RPack-encoded bytes of
 * JSON `{type: "risuModule", module}`; then each asset, marked 1, with a 32-bit little-endian length and its
 * RPack-encoded bytes; then 0, the end. The assets pair by position with `module.assets` rows `[name, uri, ext]`.
 * RisuAI writes the JSON with `module` before `type`: it is read as JSON, never by key order.
 */
import { ReadError } from "../errors.ts";
import { isInstance } from "../caught.ts";
import { isObject, type Json, type JsonObject } from "../json.ts";
import { mediaType } from "../assets.ts";
import { rpackDecode } from "./rpack.ts";
import { checkDepth, parseWithinDepth, unzipMembers } from "./safe.ts";

export const RISUM_DAMAGED = "That RisuAI module is damaged.";
/** The file a module CHARX holds its module in, found at any depth (compared without case). */
export const MODULE_MEMBER = "module.risum";
const CARD_MEMBERS = ["card_v4.json", "card.json"];
const DEFAULT_MAX_EXPANDED = 512 * 1024 * 1024;

const damaged = (): ReadError => new ReadError("damaged", RISUM_DAMAGED);
const strictUtf8 = new TextDecoder("utf-8", { fatal: true });

/** A `.risum` by its first bytes: 111 (the mark) and 0 (the version). */
export function isRisum(bytes: Uint8Array): boolean {
  return bytes[0] === 111 && bytes[1] === 0;
}

/** The path of a zip member map's `module.risum` (the first in archive order whose last segment is
 * `module.risum` in any case), or undefined. */
export function moduleMember(names: Iterable<string>): string | undefined {
  for (const p of names) if ((p.split("/").pop() ?? "").toLowerCase() === MODULE_MEMBER) return p;
  return undefined;
}

/** One `module.assets` row with its file inlined as a data URI: `[name, "data:<type>;base64,…", ext, …rest]`. */
function inlined(row: Json | undefined, file: Uint8Array): Json[] {
  if (!Array.isArray(row)) throw damaged();
  const ext = typeof row[2] === "string" ? row[2] : "";
  return [row[0] ?? "", `data:${mediaType(ext)};base64,${file.toBase64()}`, ...row.slice(2)];
}

/** The module a `.risum` file's bytes hold, its listed assets inlined. */
export function parseRisum(bytes: Uint8Array): JsonObject {
  if (bytes.length < 6 || !isRisum(bytes)) throw damaged();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const length = view.getUint32(2, true);
  if (6 + length > bytes.length) throw damaged();
  let text: string;
  try {
    text = strictUtf8.decode(rpackDecode(bytes.subarray(6, 6 + length)));
  } catch {
    throw damaged();
  }
  let parsed: unknown;
  try {
    // The depth on the text first, as the reference measures it (json.ts textTooDeep).
    parsed = parseWithinDepth(text);
  } catch (e) {
    if (isInstance(e, ReadError)) throw e;
    throw damaged();
  }
  checkDepth(parsed);
  if (!isObject(parsed) || parsed.type !== "risuModule" || !isObject(parsed.module)) throw damaged();
  const module = parsed.module;
  const listed: Json[] = Array.isArray(module.assets) ? module.assets : [];
  const rows = [...listed];
  let at = 6 + length;
  let n = 0;
  for (;;) {
    if (at >= bytes.length) throw damaged(); // no end mark
    const mark = bytes[at];
    if (mark === 0) {
      if (at + 1 !== bytes.length) throw damaged(); // bytes after the end mark
      break;
    }
    if (mark !== 1 || at + 5 > bytes.length) throw damaged(); // an unknown mark, or a cut length
    const count = view.getUint32(at + 1, true);
    if (at + 5 + count > bytes.length) throw damaged(); // a cut asset
    if (n >= listed.length) throw damaged(); // a file no listed asset names
    rows[n] = inlined(listed[n], rpackDecode(bytes.subarray(at + 5, at + 5 + count)));
    n++;
    at += 5 + count;
  }
  return Array.isArray(module.assets) ? { ...parsed, module: { ...module, assets: rows } } : parsed;
}

/** A `.risum` or a module CHARX → RisuAI's JSON module `{type: "risuModule", module}`, every listed asset's file
 * inlined as `module.assets[i] = [name, "data:<type>;base64,…", ext]`. ReadError("damaged") on any failed step;
 * a module CHARX past the CHARX expansion limit is ReadError("too-large"), as a CHARX card is. */
export function readRisum(bytes: Uint8Array, options: { maxExpanded?: number } | null = {}): JsonObject {
  options ??= {};
  if (!(bytes[0] === 0x50 && bytes[1] === 0x4b)) return parseRisum(bytes);
  const max = options.maxExpanded ?? DEFAULT_MAX_EXPANDED;
  const files = unzipMembers(bytes, max, damaged);
  const member = moduleMember(files.keys());
  if (member === undefined || CARD_MEMBERS.some((p) => files.has(p))) throw damaged();
  return parseRisum(files.get(member)!);
}
