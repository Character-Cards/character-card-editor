import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { isObject, type Json, type JsonObject } from "../json.ts";
import type { Binaries, UpgradeReport } from "../model.ts";
import { applyPatch, pointer } from "../patch.ts";
import { Recorder } from "../recorder.ts";
import { unpackItems, type ItemRef, type Payload, type UnpackOptions, type Unpacked } from "../container/unpack.ts";
import { ReadError } from "../errors.ts";
import { refuseVoxtaName } from "../container/voxpkg.ts";
import { assetFolder, safePath } from "../assets.ts";
import { liftJson, type LiftOptions, type LiftResult } from "./lift.ts";
import { embedDataAvatar } from "./agnai.ts";
import { NameMap } from "../name-map.ts";

export interface PayloadSummary {
  location: string;
  chosen: boolean;
  readable: boolean;
}

export interface SourceInfo {
  fileName: string;
  sha256: string;
  container: Unpacked["container"];
  payloads: PayloadSummary[];
}

export interface LiftedFile extends LiftResult {
  binaries: Binaries;
  source: SourceInfo;
}

/** A LiftedFile for one item of a file; `item` is null for a single-item file. */
export interface LiftedItem extends LiftedFile {
  item: ItemRef | null;
}

const describe = (p: Payload): string =>
  p.location.kind === "json-file" ? "json-file"
  : p.location.kind === "png-chunk" ? `png-chunk:${p.location.keyword}`
  : p.location.kind === "risum" ? (p.location.path === undefined ? "risum" : `risum:${p.location.path}`)
  : p.location.kind === "voxpkg-file" ? `voxpkg-file:${p.location.path}`
  : `charx-file:${p.location.path}`;

/** Bytes of a card file → V4 document, report and binaries. Throws ReadError; a file holding several items is
 * ReadError("multiple"). */
export function liftFile(bytes: Uint8Array, fileName: string, options: (LiftOptions & UnpackOptions) | null = {}): LiftedFile {
  options ??= {};
  refuseVoxtaName(fileName);
  const items = unpackItems(bytes, options);
  if (items.length !== 1) throw new ReadError("multiple", `This file holds ${items.length} items; import it with liftFileItems`);
  return liftUnpacked(items[0]!, bytes, fileName, options);
}

/** Bytes of a file → one lifted item per character or book it holds (phase 7 §2.4). Each item's source describes
 * the whole file. Throws ReadError. */
export function liftFileItems(bytes: Uint8Array, fileName: string, options: (LiftOptions & UnpackOptions) | null = {}): LiftedItem[] {
  options ??= {};
  refuseVoxtaName(fileName);
  return unpackItems(bytes, options).map((unpacked) => ({ ...liftUnpacked(unpacked, bytes, fileName, options), item: unpacked.item }));
}

/** One unpacked card or lorebook → V4 document, report and binaries. `bytes` is the whole file (its sha256). */
function liftUnpacked(unpacked: Unpacked, bytes: Uint8Array, fileName: string, options: LiftOptions): LiftedFile {
  const lifted = liftJson(unpacked.chosen.json, { ...options, fileName });
  const extra = new Recorder();
  for (const p of unpacked.payloads) {
    if (p === unpacked.chosen) continue;
    extra.add({ step: "container", kind: "info", path: "", before: undefined, after: undefined, specRef: "§4.2, §4.3",
      message: p.json === undefined
        ? `The file's ${describe(p)} card couldn't be read (${p.error ?? "unknown"}) and was ignored.`
        : `The file also holds a ${describe(p)} card; it was ignored, as a reader of the chosen card does.` });
  }
  for (const note of unpacked.notes) {
    extra.add({ step: "container", kind: note.kind, path: "", before: undefined, after: undefined, specRef: "§4.2", message: note.message });
  }
  // A copy of the read files: the PNG chunk assets below are moved to new URIs, and the reader's map stays as it is.
  const files = new NameMap<Uint8Array>(unpacked.binaries.assets);
  const binaries: Binaries = { ...unpacked.binaries, assets: files };
  /** The last number tried for each wanted URI, so that each search resumes where the one before stopped: without it,
   * k assets whose names sanitise to one tried 2, 3, … each time, k²/2 tries (the final review's I3). Keyed on the URI's
   * text, which the file supplies, so a NameMap (no hash of a long name by its length alone). */
  const lastTried = new NameMap<number>();
  /** A URI no earlier asset holds: `name-2.ext`, `name-3.ext`, … when two raw names sanitise to one. */
  const unused = (uri: string): string => {
    if (!files.has(uri)) return uri;
    const slash = uri.lastIndexOf("/");
    const dot = uri.lastIndexOf(".");
    const cut = dot > slash + 1 ? dot : uri.length;
    let n = lastTried.get(uri) ?? 1;
    let candidate: string;
    do candidate = `${uri.slice(0, cut)}-${++n}${uri.slice(cut)}`;
    while (files.has(candidate));
    lastTried.set(uri, n);
    return candidate;
  };
  let doc = lifted.doc;
  const data = doc.data;
  if (lifted.kind === "card" && isObject(data) && Array.isArray(data.assets)) {
    const assets: Json[] = data.assets.map((asset, i) => {
      if (!isObject(asset) || typeof asset.uri !== "string" || !asset.uri.startsWith("__asset:")) return asset;
      const at = pointer("data", "assets", i, "uri");
      const file = files.get(asset.uri);
      if (!file) {
        extra.add({ step: "assets", kind: "info", path: at, before: asset.uri, after: undefined, specRef: "§4.2, §13.2 step 5",
          message: `No PNG chunk holds the file for ${asset.uri} (missing, or already used by an earlier asset); the asset keeps its URI.` });
        return asset;
      }
      const rawType = typeof asset.type === "string" ? safePath(asset.type) : "";
      const rawName = safePath(asset.uri.slice("__asset:".length));
      const type = rawType || "other";
      const name = rawName || "asset";
      const wanted = `embeded://assets/${type}/${assetFolder(asset.ext)}/${name}`;
      files.delete(asset.uri);
      const uri = unused(wanted);
      files.set(uri, file);
      extra.add({ step: "assets", kind: "mechanical", path: at, before: asset.uri, after: uri,
        specRef: "§4.2, §13.2 step 5", message: "An asset stored in a PNG chunk is now an embedded file." });
      if (!rawName || (typeof asset.type === "string" && asset.type !== "" && !rawType)) {
        extra.add({ step: "assets", kind: "info", path: at, before: asset.uri, after: uri, specRef: "§4.3",
          message: "An asset's name or type had no usable path segments; a fallback name was used." });
      }
      if (uri !== wanted) {
        extra.add({ step: "assets", kind: "info", path: at, before: wanted, after: uri, specRef: "§4.3",
          message: `An earlier asset's name already came out as ${wanted} once made safe, so this one is ${uri}.` });
      }
      return { ...asset, uri };
    });
    doc = { ...doc, data: { ...data, assets } };
  }
  if (lifted.report.form === "agnai-character") embedDataAvatar(doc, files, extra);
  const report: UpgradeReport = { ...lifted.report, changes: [...lifted.report.changes, ...extra.changes] };
  return {
    ...lifted,
    doc,
    report,
    binaries,
    source: {
      fileName,
      sha256: bytesToHex(sha256(bytes)),
      container: unpacked.container,
      payloads: unpacked.payloads.map((p) => ({ location: describe(p), chosen: p === unpacked.chosen, readable: p.json !== undefined })),
    },
  };
}

/** The CLI's --guesses: keep the provisional judgements, or apply each one's default alternative. Judgements in
 * `decided` (replayed from a decisions file) are left alone. */
export function applyGuesses(doc: JsonObject, report: UpgradeReport, mode: "accept" | "reject", decided: ReadonlySet<string> = new Set()): JsonObject {
  if (mode === "accept") return doc;
  return report.changes
    .filter((c) => c.kind === "judgement" && !decided.has(c.id))
    .reduce((d, c) => {
      const alt = c.alternatives?.[0];
      if (!alt) throw new Error(`Judgement ${c.id} has no alternatives; the lift should always give one.`);
      return applyPatch(d, alt.apply);
    }, doc);
}
