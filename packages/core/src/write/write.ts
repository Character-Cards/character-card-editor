import { zipSync } from "fflate";
import { clone, isObject, type JsonObject } from "../json.ts";
import type { Binaries, Change, SourceForm } from "../model.ts";
import { Recorder, ownNamespace } from "../recorder.ts";
import { WriteError } from "../errors.ts";
import { isPng, readChunks, textChunk, textKeyword, writeChunks } from "../container/png.ts";
import { mediaType } from "../assets.ts";
import { v4AsV3 } from "../down/down.ts";
import { CORE_VERSION } from "../version.ts";
import { tidyDocMacros } from "../macro-tidy.ts";

export type OutputFormat = "json" | "png" | "charx";

/** What an export records in `extensions.ccedit.source`: the file a card was read from, or (phase 4 §2.5) the origin
 * of a document made in the editor, which has no source file. A reader that matches outputs to inputs by `fileName`
 * (the CLI's --force rule) treats a provenance without one as matching no input. */
export type Provenance =
  /** `item`: for an item of a multi-item file (phase 7 §2.4), its id; the CLI's --force matches it too. */
  | { sha256: string; fileName: string; item?: string; form: SourceForm; converter: string }
  | { origin: "new" | "extracted"; form: SourceForm; converter: string };

/** The provenance an export records for a card read from `source`: the converter is the running core (CORE_VERSION),
 * the one that wrote the file, whichever core imported the card. The CLI and the workspace both use it. */
export function provenanceOf(source: { sha256: string; fileName: string; form: SourceForm; item?: string | undefined }): Provenance {
  return { sha256: source.sha256, fileName: source.fileName, ...(source.item !== undefined ? { item: source.item } : {}), form: source.form, converter: CORE_VERSION };
}

/** The provenance an export records for a document made in the editor (a blank one, or a lorebook extracted from a
 * card): its origin and form, and the running core as the converter; no sha256 and no fileName. */
export function authoredProvenance(origin: "new" | "extracted", form: SourceForm): Provenance {
  return { origin, form, converter: CORE_VERSION };
}

export interface WriteOptions {
  provenance?: Provenance;
  /** Write {{User}}, {{ CHAR }} and the like as {{user}} and {{char}} (case fixes only; phase 9 §2.4). Default off. */
  tidyMacros?: boolean;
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

export type Target = "v4" | "v4+v31" | "v31";

export interface WriteCardOptions extends WriteOptions {
  /** v4: the V4 card; v4+v31: the V4 card and a V3.1 companion (PNG, CHARX); v31: V3.1 only. */
  target: Target;
  /** For v4+v31 and v31: what V3.1 has no place for is kept under extensions.ccedit.v4 (default) or dropped. */
  v4Only?: "keep" | "drop";
}

/** The target an output format gets when none is chosen (phase 3 §3): PNG and CHARX carry the V3.1 companion. */
export function defaultTarget(format: OutputFormat): Target {
  return format === "json" ? "v4" : "v4+v31";
}

/** Throws WriteError "bad-format" when `kind` can't be written as `format` with `target`: a lorebook is JSON only,
 * and JSON has no companion form. */
export function checkTarget(kind: "card" | "lorebook", format: OutputFormat, target: Target): void {
  if (kind === "lorebook" && format !== "json") throw new WriteError("bad-format", "A lorebook is written as JSON only.");
  if (format === "json" && target === "v4+v31") {
    throw new WriteError("bad-format", "JSON has no companion form: write the target v4 or v31 instead of v4+v31.");
  }
}

/** The V4 document with provenance and its assets laid out for the format, and the files the container holds. */
function layout(source: JsonObject, binaries: Binaries, format: OutputFormat, options: WriteOptions, rec: Recorder): { doc: JsonObject; image?: Uint8Array; files?: Record<string, Uint8Array> } {
  const doc = clone(source);
  if (options.provenance) withProvenance(doc, options.provenance);
  if (options.tidyMacros) tidyDocMacros(doc, doc.spec === "lorebook_v4" ? "lorebook" : "card", rec, "write");
  const carried: Carried = new Set();

  if (format === "json") {
    inlineAssets(doc, binaries, rec, carried);
    leftOut(binaries, carried, format, rec);
    return { doc };
  }

  if (format === "png") {
    const image = pngImage(doc, binaries, rec, carried);
    inlineAssets(doc, binaries, rec, carried);
    leftOut(binaries, carried, format, rec);
    return { doc, image };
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
  return { doc, files };
}

const pretty = (doc: JsonObject): Uint8Array => encoder.encode(`${JSON.stringify(doc, null, 2)}\n`);

export interface CardPlan {
  doc: JsonObject;
  /** The V3.1 document and its changes, for the targets that have one. */
  down?: ReturnType<typeof v4AsV3>;
  image?: Uint8Array;
  files?: Record<string, Uint8Array>;
  /** Everything the write records: layout (provenance, assets, binaries) then down-conversion. */
  changes: Change[];
}

/** writeCard without encoding: the laid-out document, the V3.1 document and every change it would record. The same
 * code path writeCard takes, so a preview built on it can't differ from the export. Throws what writeCard throws. */
export function planCard(source: JsonObject, binaries: Binaries, format: OutputFormat, options: WriteCardOptions): CardPlan {
  const kind = source.spec === "lorebook_v4" ? "lorebook" : "card";
  checkTarget(kind, format, options.target);
  const rec = new Recorder();
  const { doc, image, files } = layout(source, binaries, format, options, rec);
  const down = options.target === "v4" ? undefined : v4AsV3(doc, kind, { v4Only: options.v4Only ?? "keep" });
  return { doc, ...(down ? { down } : {}), ...(image ? { image } : {}), ...(files ? { files } : {}), changes: [...rec.changes, ...(down?.changes ?? [])] };
}

/**
 * Bytes of a card (json, png, charx) or a lorebook (json) for a target (phase 3 §3). The V3.1 document is made
 * from the V4 one as written (provenance, asset rewrites) by v4AsV3 on every call, never copied from a source file;
 * its changes are part of `changes`. No `chara` chunk is ever written. `doc` is the V4 document as written, for
 * every target. The document passed in is not changed.
 */
export function writeCard(source: JsonObject, binaries: Binaries, format: OutputFormat, options: WriteCardOptions): Written {
  const { doc, down, image, files, changes } = planCard(source, binaries, format, options);
  const v4 = options.target !== "v31";

  if (format === "json") return { bytes: pretty(down && !v4 ? down.doc : doc), doc, changes };

  if (format === "png") {
    // Card chunks in any text form (tEXt, zTXt, iTXt): §4.2, a V4 writer adds no chara chunk.
    const chunks = readChunks(image!).filter((c) => !CARD_CHUNKS.has(textKeyword(c) ?? ""));
    const cards = [
      ...(v4 ? [textChunk("ccv4", encoder.encode(JSON.stringify(doc)).toBase64())] : []),
      ...(down ? [textChunk("ccv3", encoder.encode(JSON.stringify(down.doc)).toBase64())] : []),
    ];
    const end = chunks.findIndex((c) => c.type === "IEND");
    chunks.splice(end < 0 ? chunks.length : end, 0, ...cards);
    return { bytes: writeChunks(chunks), doc, changes };
  }

  const archive = { ...files! };
  if (v4) archive["card_v4.json"] = pretty(doc);
  if (down) archive["card.json"] = pretty(down.doc);
  return { bytes: zipSync(archive), doc, changes };
}

/** Bytes of a V4 card (json, png, charx) or a V4 lorebook (json): writeCard with the target v4. */
export function writeV4(source: JsonObject, binaries: Binaries, format: OutputFormat, options: WriteOptions = {}): Written {
  return writeCard(source, binaries, format, { ...options, target: "v4" });
}
