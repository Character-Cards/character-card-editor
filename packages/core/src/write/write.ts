import { zipSync } from "fflate";
import { clone, isObject, type JsonObject } from "../json.ts";
import type { Binaries, Change, SourceForm } from "../model.ts";
import { Recorder, ownNamespace } from "../recorder.ts";
import { WriteError } from "../errors.ts";
import { isPng, readChunks, readText, textChunk, writeChunks } from "../container/png.ts";
import { mediaType } from "../assets.ts";

export type OutputFormat = "json" | "png" | "charx";

export interface Provenance {
  sha256: string;
  fileName: string;
  form: SourceForm;
  converter: string;
}

export interface WriteOptions {
  provenance?: Provenance;
}

export interface Written {
  bytes: Uint8Array;
  /** The document as written (after provenance and asset rewrites). */
  doc: JsonObject;
  changes: Change[];
}

const encoder = new TextEncoder();
const CARD_CHUNKS = new Set(["ccv4", "ccv3", "chara"]);
const ICON_PATH = "assets/icon/images/main.png";
const EMBEDDED = "embeded://";
/** Archive entries that belong to the writer, not to assets (a V3-only reader would load card.json). */
const RESERVED = new Set(["card.json", "card_v4.json"]);

/** The object assets with their index in the raw `data.assets` array (change paths point at that index). */
const assetsOf = (doc: JsonObject): { asset: JsonObject; index: number }[] => {
  const data = doc.data;
  if (!isObject(data) || !Array.isArray(data.assets)) return [];
  const out: { asset: JsonObject; index: number }[] = [];
  data.assets.forEach((asset, index) => {
    if (isObject(asset)) out.push({ asset, index });
  });
  return out;
};

const missingFile = (name: unknown, uri: string, path: string): Omit<Change, "id"> => ({
  step: "write.assets", kind: "loss", path, before: uri, after: uri, specRef: "§7.2",
  message: `The file for asset ${JSON.stringify(name)} is missing, so its URI was left as it was.`,
});

function withProvenance(doc: JsonObject, provenance: Provenance): void {
  if (!isObject(doc.data)) doc.data = {};
  ownNamespace(doc.data as JsonObject).source = { ...provenance };
}

/** Binary keys the output carries: asset URIs, and IMAGE for the source picture. */
type Carried = Set<string>;
const IMAGE = "image";

/** A loss for every binary the chosen format has no place for (spec: nothing lost silently). The path names the
 * binary: its asset URI as `Binaries.assets` keys it, or "image" for the source picture. */
function leftOut(binaries: Binaries, carried: Carried, format: OutputFormat, rec: Recorder): void {
  const all: [string, Uint8Array][] = [...(binaries.image ? [[IMAGE, binaries.image] as [string, Uint8Array]] : []), ...Object.entries(binaries.assets)];
  for (const [key, file] of all) {
    if (carried.has(key)) continue;
    rec.add({ step: "write.binaries", kind: "loss", path: key, before: key, after: undefined, specRef: "§4.2, §7.2",
      message: key === IMAGE
        ? `The source picture (${file.length} bytes) has no place in ${format} output and was left out; the original file still has it.`
        : `The file ${key} (${file.length} bytes) has no place in ${format} output${key.startsWith(EMBEDDED) ? " (no asset refers to it)" : ""} and was left out; the original file still has it.` });
  }
}

/** JSON and PNG can't hold files, so embedded assets travel as data: URIs (§4.2, §7.2). */
function inlineAssets(doc: JsonObject, binaries: Binaries, rec: Recorder, carried: Carried): void {
  assetsOf(doc).forEach(({ asset, index: i }) => {
    if (typeof asset.uri !== "string" || !asset.uri.startsWith(EMBEDDED)) return;
    const file = binaries.assets[asset.uri];
    const path = `/data/assets/${i}/uri`;
    if (!file) {
      rec.add(missingFile(asset.name, asset.uri, path));
      return;
    }
    carried.add(asset.uri);
    const uri = `data:${mediaType(asset.ext)};base64,${file.toBase64()}`;
    rec.add({ step: "write.assets", kind: "info", path, before: asset.uri, after: "data:…", specRef: "§7.2",
      message: `Asset ${JSON.stringify(asset.name)} is written as a data: URI, since this format can't hold files.` });
    asset.uri = uri;
  });
}

function pngImage(doc: JsonObject, binaries: Binaries, rec: Recorder, carried: Carried): Uint8Array {
  if (binaries.image) {
    carried.add(IMAGE);
    return binaries.image;
  }
  const icon = assetsOf(doc).find(({ asset: a }) => a.type === "icon" && a.name === "main" && typeof a.uri === "string" && a.uri.startsWith(EMBEDDED))?.asset;
  const file = icon ? binaries.assets[icon.uri as string] : undefined;
  if (!icon || !file || !isPng(file)) {
    throw new WriteError("no-image", "PNG output needs a picture: the card has none, and its main icon isn't an embedded PNG.");
  }
  rec.add({ step: "write.image", kind: "info", path: "/data/assets", before: icon.uri as string, after: "ccdefault:", specRef: "§4.2, §7.2",
    message: "The card's main icon became the picture, and its asset now points at it (ccdefault:)." });
  carried.add(icon.uri as string);
  icon.uri = "ccdefault:";
  return file;
}

/** Asset URIs from a lifted card are untrusted: refuse any name a zip extractor could take outside its folder. */
function archivePath(uri: string): string {
  const path = uri.slice(EMBEDDED.length);
  const segments = path.split("/");
  if (path.includes("\\") || RESERVED.has(path.toLowerCase()) || segments.some((s) => s === "" || s === "." || s === "..")) {
    throw new WriteError("bad-path", `The asset ${JSON.stringify(uri)} has a path that is absolute or leaves the archive, so the CHARX can't hold it.`);
  }
  return path;
}

/** Bytes of a V4 card (json, png, charx) or a V4 lorebook (json). The document passed in is not changed. */
export function writeV4(source: JsonObject, binaries: Binaries, format: OutputFormat, options: WriteOptions = {}): Written {
  const doc = clone(source);
  const rec = new Recorder();
  if (doc.spec === "lorebook_v4" && format !== "json") throw new WriteError("bad-format", "A lorebook is written as JSON only.");
  if (options.provenance) withProvenance(doc, options.provenance);
  const carried: Carried = new Set();

  if (format === "json") {
    inlineAssets(doc, binaries, rec, carried);
    leftOut(binaries, carried, format, rec);
    return { bytes: encoder.encode(`${JSON.stringify(doc, null, 2)}\n`), doc, changes: rec.changes };
  }

  if (format === "png") {
    const image = pngImage(doc, binaries, rec, carried);
    inlineAssets(doc, binaries, rec, carried);
    leftOut(binaries, carried, format, rec);
    const chunks = readChunks(image).filter((c) => !CARD_CHUNKS.has(readText(c)?.keyword ?? ""));
    const card = textChunk("ccv4", encoder.encode(JSON.stringify(doc)).toBase64());
    const end = chunks.findIndex((c) => c.type === "IEND");
    chunks.splice(end < 0 ? chunks.length : end, 0, card);
    return { bytes: writeChunks(chunks), doc, changes: rec.changes };
  }

  const files: Record<string, Uint8Array> = {};
  for (const [uri, file] of Object.entries(binaries.assets)) {
    if (!uri.startsWith(EMBEDDED)) continue;
    files[archivePath(uri)] = file;
    carried.add(uri);
  }
  for (const { asset, index } of assetsOf(doc)) {
    if (typeof asset.uri === "string" && asset.uri.startsWith(EMBEDDED) && !binaries.assets[asset.uri]) {
      rec.add(missingFile(asset.name, asset.uri, `/data/assets/${index}/uri`));
    }
  }
  const found = assetsOf(doc).find(({ asset }) => asset.uri === "ccdefault:");
  const icon = found?.asset;
  if (found && !binaries.image) {
    rec.add({ step: "write.image", kind: "loss", path: `/data/assets/${found.index}/uri`, before: "ccdefault:", after: "ccdefault:", specRef: "§4.3",
      message: "The default icon has no picture to take from, so its URI points at nothing." });
  }
  if (icon && binaries.image && !files[ICON_PATH]) {
    files[ICON_PATH] = binaries.image;
    carried.add(IMAGE);
    icon.uri = `${EMBEDDED}${ICON_PATH}`;
    rec.add({ step: "write.image", kind: "info", path: "/data/assets", before: "ccdefault:", after: icon.uri, specRef: "§4.3",
      message: "CHARX has no picture of its own, so the default icon was written as a file of the archive." });
  }
  leftOut(binaries, carried, format, rec);
  files["card_v4.json"] = encoder.encode(`${JSON.stringify(doc, null, 2)}\n`);
  return { bytes: zipSync(files), doc, changes: rec.changes };
}
