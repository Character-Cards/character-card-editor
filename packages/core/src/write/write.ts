import { clone, isObject, type JsonObject } from "../json.ts";
import { isInstance } from "../caught.ts";
import type { Binaries, Change, SourceForm, SpecLoss } from "../model.ts";
import { Recorder, ownNamespace } from "../recorder.ts";
import { ReadError, WriteError } from "../errors.ts";
import { assetPathKey, bytesView, FOLDER_CLASH, folderClashes, unsafeAssetPath, unsafeEmbeddedUri } from "../asset-path.ts";
import { isPng, readChunks, textChunk, textKeyword, writeChunks, type PngChunk } from "../container/png.ts";
import { storedZip } from "../container/zip-write.ts";
import { mediaType } from "../assets.ts";
import { v4AsV3 } from "../down/down.ts";
import { CORE_VERSION } from "../version.ts";
import { BIGINT_WRITE, NOT_FINITE_WRITE, unwritable } from "../finite.ts";
import { tidyDocMacros } from "../macro-tidy.ts";
import { assetEntries, NameMap, NameSet } from "../name-map.ts";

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
  /** The spec loss report of the V3.1 document (what export drops, keeps or changes), empty for the target v4. */
  specLosses: SpecLoss[];
}

const encoder = new TextEncoder();
const CARD_CHUNKS = new Set(["ccv4", "ccv3", "chara"]);
/** Keyword prefix of a V3 asset chunk (`chara-ext-asset_:{path}`, and the reference also removes `chara-ext-asset_{x}`). */
const ASSET_PREFIX = "chara-ext-asset_";
const ICON_PATH = "assets/icon/images/main.png";
const EMBEDDED = "embeded://";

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

/** Binary keys the output carries: asset URIs, and IMAGE for the source picture. A NameSet (name-map.ts): a URI is the
 * file's, and a long one costs its length, not the number of URIs of its length. */
type Carried = NameSet;
/** The binaries as the writer read them (readAssets): each asset's bytes once, by URI, in `Binaries.assets`' order. */
interface ReadBinaries { image?: Uint8Array; assets: NameMap<Uint8Array> }
const IMAGE = "image";

/** A loss for every binary the chosen format has no place for (spec: nothing lost silently). The path names the
 * binary: its asset URI as `Binaries.assets` keys it, or "image" for the source picture. */
function leftOut(binaries: ReadBinaries, carried: Carried, format: OutputFormat, rec: Recorder): void {
  const all: [string, Uint8Array][] = [...(binaries.image ? [[IMAGE, binaries.image] as [string, Uint8Array]] : []), ...binaries.assets];
  for (const [key, file] of all) {
    if (carried.has(key)) continue;
    rec.add({ step: "write.binaries", kind: "loss", path: key, before: key, after: undefined, specRef: "§4.2, §7.2",
      message: key === IMAGE
        ? `The source picture (${file.length} bytes) has no place in ${format} output and was left out; the original file still has it.`
        : `The file ${key} (${file.length} bytes) has no place in ${format} output${key.startsWith(EMBEDDED) ? " (no asset refers to it)" : ""} and was left out; the original file still has it.` });
  }
}

/** An asset written as a data: URI: its index in `data.assets`, the embedded URI it had and the file. */
interface Inlined { index: number; uri: string; file: Uint8Array }

/** JSON and PNG can't hold files, so embedded assets travel as data: URIs (§4.2, §7.2). Returns the assets inlined. */
function inlineAssets(doc: JsonObject, binaries: ReadBinaries, rec: Recorder, carried: Carried): Inlined[] {
  const inlined: Inlined[] = [];
  assetsOf(doc).forEach(({ asset, index: i }) => {
    if (typeof asset.uri !== "string" || !asset.uri.startsWith(EMBEDDED)) return;
    const file = binaries.assets.get(asset.uri);
    const path = `/data/assets/${i}/uri`;
    if (!file) {
      rec.add(missingFile(asset.name, asset.uri, path));
      return;
    }
    carried.add(asset.uri);
    inlined.push({ index: i, uri: asset.uri, file });
    const uri = `data:${mediaType(asset.ext)};base64,${file.toBase64()}`;
    rec.add({ step: "write.assets", kind: "info", path, before: asset.uri, after: "data:…", specRef: "§7.2",
      message: `Asset ${JSON.stringify(asset.name)} is written as a data: URI, since this format can't hold files.` });
    asset.uri = uri;
  });
  return inlined;
}

function pngImage(doc: JsonObject, binaries: ReadBinaries, rec: Recorder, carried: Carried): Uint8Array {
  if (binaries.image) {
    carried.add(IMAGE);
    return binaries.image;
  }
  const icon = assetsOf(doc).find(({ asset: a }) => a.type === "icon" && a.name === "main" && typeof a.uri === "string" && a.uri.startsWith(EMBEDDED))?.asset;
  const file = icon ? binaries.assets.get(icon.uri as string) : undefined;
  if (!icon || !file || !isPng(file)) {
    throw new WriteError("no-image", "PNG output needs a picture: the card has none, and its main icon isn't an embedded PNG.");
  }
  rec.add({ step: "write.image", kind: "info", path: "/data/assets", before: icon.uri as string, after: "ccdefault:", specRef: "§4.2, §7.2",
    message: "The card's main icon became the picture, and its asset now points at it (ccdefault:)." });
  carried.add(icon.uri as string);
  icon.uri = "ccdefault:";
  return file;
}

/** Assets from a lifted card are untrusted: refuse a uri or a file name a zip extractor could take outside its folder,
 * or that names a file differently on another system (packages/CHOICES.md, "CHARX, asset paths"). */
function checkAssetUris(doc: JsonObject): void {
  for (const { asset } of assetsOf(doc)) {
    const why = unsafeEmbeddedUri(asset.uri);
    if (why !== null) throw new WriteError("bad-path", `The asset ${JSON.stringify(asset.uri)} ${why}, so it can't be written.`);
  }
}

/** packages/CHOICES.md, "Writing, numbers": JSON.stringify would write `null` for a number that is not finite (boxed
 * too), a file that no longer says what the card said, and throws a TypeError for a BigInt; every writer refuses
 * both, for every target, and nothing is written. */
function checkNumbers(doc: JsonObject): void {
  const why = unwritable(doc);
  if (why === "not-finite") throw new WriteError("not-finite", NOT_FINITE_WRITE);
  if (why === "bigint") throw new WriteError("bigint", BIGINT_WRITE);
}

function archivePath(uri: string, keys: NameMap<string>): string {
  const path = uri.slice(EMBEDDED.length);
  const why = unsafeAssetPath(path);
  if (why !== null) throw new WriteError("bad-path", `The asset ${JSON.stringify(uri)} ${why}, so the CHARX can't hold it.`);
  const key = assetPathKey(path);
  const other = keys.get(key);
  if (other !== undefined) {
    throw new WriteError("bad-path", `The assets ${JSON.stringify(other)} and ${JSON.stringify(uri)} are the same file up to case and form, so the CHARX can't hold both.`);
  }
  keys.set(key, uri);
  return path;
}

export type Target = "v4" | "v4+v31" | "v31";

export interface WriteCardOptions extends WriteOptions {
  /** v4: the V4 card; v4+v31: the V4 card and a V3.1 companion (PNG, CHARX); v31: V3.1 only. */
  target: Target;
  /** For v4+v31 and v31: what V3.1 has no place for is kept under extensions.ccedit.v4 (default) or dropped. */
  v4Only?: "keep" | "drop";
  /** For v4+v31 and v31: ccedit's extras (default on): scripts and variables written in the V3.1 card as
   * `extensions.regex_scripts` and `extensions.risuai.defaultVariables`; off, they are dropped as the reference does. */
  extras?: boolean;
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


/**
 * Each asset's bytes read once, as the reference's checkedAssets reads them (a getter can't pass with one value and be
 * written with another), and refused when they aren't bytes. Bytes are taken in every form the readers take
 * (packages/CHOICES.md, "Byte inputs": bytesView), as the bytes they cover. The map is read once, in order
 * (assetEntries: an object of the old type too, its own keys, `__proto__` an ordinary one); a key that is no string
 * is refused. For a CHARX, each `embeded://` key's archive path is checked right after its bytes, asset by asset (an unsafe
 * path, a path that is another's up to case and form), then a path used as a file and as a folder, as checkedAssets
 * does: the first problem reported is the reference's. The card files of the archive are files too: no asset may use
 * one as a folder (`card.json/x.png`). `taken` is the CHARX's asset files, by uri and archive path.
 */
function readAssets(binaries: Binaries, format: OutputFormat): { binaries: ReadBinaries; taken: [string, string, Uint8Array][] } {
  const assets = new NameMap<Uint8Array>();
  const keys = new NameMap<string>();
  const taken: [string, string, Uint8Array][] = [];
  for (const [uri, bytes] of assetEntries(binaries.assets)) {
    if (typeof uri !== "string") throw new WriteError("bad-path", `An asset's key is ${uri === null ? "null" : typeof uri}, not a URI (Binaries.assets maps URIs to bytes)`);
    const view = bytesView(bytes);
    if (view === undefined) throw new WriteError("bad-path", `${uri}: its bytes are not a typed array, DataView or ArrayBuffer (an asset is {path, bytes})`);
    assets.set(uri, view);
    if (format === "charx" && uri.startsWith(EMBEDDED)) taken.push([uri, archivePath(uri, keys), view]);
  }
  if (format === "charx") {
    const cardFiles = ["card_v4.json", "card.json"];
    const marks = folderClashes([...cardFiles, ...taken.map((t) => t[1])]);
    const clashing = marks.findIndex(Boolean);
    if (clashing >= 0) {
      throw new WriteError("bad-path", `The asset ${JSON.stringify(taken[clashing - cardFiles.length]![0])} ${FOLDER_CLASH}, so the CHARX can't hold it.`);
    }
  }
  return { binaries: { ...(binaries.image === undefined ? {} : { image: binaries.image as Uint8Array }), assets }, taken };
}

/** The picture as bytes (bytesView), for the formats that hold it (PNG, and CHARX as its icon file); JSON never reads
 * it. Checked after the card's URIs, as the reference's PNG writers check it: "the picture is not a PNG". */
function readPicture(binaries: ReadBinaries, format: OutputFormat): ReadBinaries {
  const given: unknown = binaries.image;
  if (given === undefined || format === "json") return binaries;
  const image = bytesView(given);
  if (image === undefined) throw new WriteError("bad-png", "the picture is not a PNG");
  return { ...binaries, image };
}

/** The V4 document with provenance and its assets laid out for the format, and the files the container holds. The
 * checks come in the reference's order: the assets (bytes, then a CHARX's paths), the card's URIs, then, when
 * `numbersFirst` (a V3 PNG writer, which builds both card texts before it reads the picture), the card's numbers, then
 * the picture's bytes (its chunks, and the card's numbers otherwise, are the caller's, after these). */
function layout(source: JsonObject, given: Binaries, format: OutputFormat, options: WriteOptions, rec: Recorder, numbersFirst = false): { doc: JsonObject; image?: Uint8Array; files?: NameMap<Uint8Array>; inlined?: Inlined[] } {
  const read = readAssets(given, format);
  const taken = read.taken;
  const doc = clone(source);
  checkAssetUris(doc);
  if (numbersFirst) checkNumbers(source);
  const binaries = readPicture(read.binaries, format);
  if (options.provenance) withProvenance(doc, options.provenance);
  if (options.tidyMacros) tidyDocMacros(doc, doc.spec === "lorebook_v4" ? "lorebook" : "card", rec, "write");
  const carried: Carried = new NameSet();

  if (format === "json") {
    inlineAssets(doc, binaries, rec, carried);
    leftOut(binaries, carried, format, rec);
    return { doc };
  }

  if (format === "png") {
    const image = pngImage(doc, binaries, rec, carried);
    const inlined = inlineAssets(doc, binaries, rec, carried);
    leftOut(binaries, carried, format, rec);
    return { doc, image, inlined };
  }

  // Spec §7.1: no assets list reads as one main icon at ccdefault:, the picture the card came in. A CHARX has no picture
  // of its own, so the list is written out and the picture becomes the archive's icon file below. An empty list
  // stays empty: it says the card has no icon.
  const data = doc.data;
  if (binaries.image && isObject(data) && !Object.hasOwn(data, "assets")) {
    data.assets = [{ type: "icon", uri: "ccdefault:", name: "main", ext: "png" }];
    rec.add({ step: "write.image", kind: "info", path: "/data/assets", before: undefined, after: clone(data.assets), specRef: "§7.1",
      message: "The card has no assets list, which means its picture is the main icon; the list was written out so the CHARX carries it." });
  }
  // A NameMap (name-map.ts), so a path such as `__proto__` is an ordinary key, an integer-like path keeps its place,
  // and a long path costs its length.
  const files = new NameMap<Uint8Array>();
  const held = new NameSet();
  for (const [uri, path, file] of taken) {
    files.set(path, file);
    carried.add(uri);
    held.add(uri);
  }
  for (const { asset, index } of assetsOf(doc)) {
    if (typeof asset.uri === "string" && asset.uri.startsWith(EMBEDDED) && !held.has(asset.uri)) {
      rec.add(missingFile(asset.name, asset.uri, `/data/assets/${index}/uri`));
    }
  }
  const found = assetsOf(doc).find(({ asset }) => asset.uri === "ccdefault:");
  const icon = found?.asset;
  if (found && !binaries.image) {
    rec.add({ step: "write.image", kind: "loss", path: `/data/assets/${found.index}/uri`, before: "ccdefault:", after: "ccdefault:", specRef: "§4.3",
      message: "The default icon has no picture to take from, so its URI points at nothing." });
  }
  if (icon && binaries.image && !files.has(ICON_PATH)) {
    files.set(ICON_PATH, binaries.image);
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
  /** The CHARX's files other than the card's, by archive path, in the order they are written. */
  files?: ReadonlyMap<string, Uint8Array>;
  /** A V3.1-only PNG (target v31): the `chara-ext-asset_:{path}` chunks its `__asset:{path}` URIs name. */
  assetChunks?: PngChunk[];
  /** Everything the write records: layout (provenance, assets, binaries) then down-conversion. */
  changes: Change[];
  /** The export's spec losses (pointers into the V4 document as written), empty for the target v4. */
  specLosses: SpecLoss[];
}

const ASSET_CHUNK = "chara-ext-asset_:";
/** A tEXt keyword a PNG can hold (PNG §11.3.4.2): 1 to 79 printable Latin-1 characters, no space at either end and
 * no two spaces in a row. */
const isKeyword = (k: string): boolean =>
  k.length >= 1 && k.length <= 79 && /^[\x20-\x7e\xa1-\xff]+$/.test(k) && !/^ | $|  /.test(k);

/**
 * packages/CHOICES.md, "PNG chunk": `chara-ext-asset_` chunks belong to a V2 or V3 card, whose `__asset:` URIs point
 * at them; a V4 file never has them (§4.2), so a PNG that holds a ccv4 card has none, and its V3.1 companion uses the
 * V4 card's data: URIs. In a V3.1-only PNG (the target v31), each embedded asset is `__asset:{path}`, its file a
 * `chara-ext-asset_:{path}` chunk (`{path}` the asset's name as lift read it from such a chunk when no other file
 * takes it, else the part of the URI after `embeded://`). An asset whose keyword a PNG can't hold keeps its data: URI.
 */
function companionAssetChunks(doc: JsonObject, down: JsonObject, inlined: readonly Inlined[], rec: Recorder): PngChunk[] {
  const v4Assets = isObject(doc.data) && Array.isArray(doc.data.assets) ? doc.data.assets : [];
  const v3Assets = isObject(down.data) && Array.isArray(down.data.assets) ? down.data.assets : [];
  const chunks = new Map<string, { uri: string; chunk: PngChunk }>();
  for (const { index, uri, file } of inlined) {
    const v4 = v4Assets[index];
    const v3 = v3Assets[index];
    if (!isObject(v4) || !isObject(v3) || v3.uri !== v4.uri) continue;
    const full = uri.slice(EMBEDDED.length);
    // The name a chunk read into ccedit had (lift puts it at assets/{type}/{folder}/{name}), when no other file takes it.
    const short = /^assets\/[^/]+\/[^/]+\/(.+)$/.exec(full)?.[1];
    const free = (path: string) => isKeyword(`${ASSET_CHUNK}${path}`) && (chunks.get(`${ASSET_CHUNK}${path}`)?.uri ?? uri) === uri;
    const path = short !== undefined && free(short) ? short : free(full) ? full : undefined;
    if (path === undefined) continue;
    const keyword = `${ASSET_CHUNK}${path}`;
    if (!chunks.has(keyword)) chunks.set(keyword, { uri, chunk: textChunk(keyword, file.toBase64()) });
    v3.uri = `__asset:${path}`;
    rec.add({ step: "write.assets", kind: "info", path: `/data/assets/${index}/uri`, before: uri, after: v3.uri, specRef: "§4.2",
      message: `In the V3.1 card, asset ${JSON.stringify(v3.name)} points at a ${keyword} chunk, as V3 cards in a PNG do.` });
  }
  return [...chunks.values()].map((c) => c.chunk);
}

/** Whether a writer removes a picture's text chunk of this keyword: a card chunk (`chara`, `ccv3`, `ccv4`) or an
 * asset chunk (`chara-ext-asset_…`), in any letter case (A to Z; packages/CHOICES.md, "PNG chunks"). */
function removedChunk(keyword: string): "card" | "asset" | null {
  const k = keyword.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));
  return CARD_CHUNKS.has(k) ? "card" : k.startsWith(ASSET_PREFIX) ? "asset" : null;
}

/** The picture's chunks, or WriteError("bad-png") with the reference's message: a picture of more than
 * MAX_PICTURE_CHUNKS chunks, or whose first chunk is not a 13-byte IHDR, as in every PNG (without it, the file
 * written would be no PNG, though readers read it). */
function pictureChunks(image: Uint8Array): PngChunk[] {
  let chunks: PngChunk[];
  try {
    chunks = readChunks(image, "picture");
  } catch (e) {
    if (isInstance(e, ReadError)) throw new WriteError("bad-png", e.message);
    throw e;
  }
  const first = chunks[0];
  if (first === undefined || first.type !== "IHDR" || first.data.length !== 13) {
    throw new WriteError("bad-png", "bad PNG: its first chunk is not a 13-byte IHDR");
  }
  return chunks;
}

/** writeCard without encoding: the laid-out document, the V3.1 document and every change it would record. The same
 * code path writeCard takes, so a preview built on it can't differ from the export. Throws what writeCard throws. */
export function planCard(source: JsonObject, binaries: Binaries, format: OutputFormat, options: WriteCardOptions): CardPlan {
  // packages/CHOICES.md, "JSON": a card, or a lorebook file, is a JSON object; anything else is no card to write.
  if (!isObject(source)) throw new WriteError("not-object", "a card is a JSON object");
  const kind = source.spec === "lorebook_v4" ? "lorebook" : "card";
  checkTarget(kind, format, options.target);
  const rec = new Recorder();
  // The reference's order: the V3 export's writers export the card first, then check the assets (bytes, a CHARX's
  // paths), the card's URIs and the picture (layout); a number JSON can't hold is found as the card is written. The V3
  // PNG writer builds both card texts before it takes the picture at all (character-card-specs 70658ea, "Seventh
  // audit" X5); the V4 one (the core's writePng) after it takes the picture's bytes and before it reads its chunks.
  const v3 = options.target !== "v4";
  const exported = (d: JsonObject) => v4AsV3(d, kind, { v4Only: options.v4Only ?? "keep", extras: options.extras ?? true });
  const numbersFirst = format === "png" && v3;
  let laid: ReturnType<typeof layout>;
  let picture: PngChunk[] | undefined;
  try {
    laid = layout(source, binaries, format, options, rec, numbersFirst);
    const image = laid.image;
    if (!numbersFirst) checkNumbers(source);
    picture = format === "png" && image ? pictureChunks(image) : undefined;
  } catch (e) {
    // ccedit's export reads the laid-out card, so it runs after these checks. When one refuses a card, the card as
    // given is exported: a refusal of the export (Step 1, or a loss report past its budget) is the first problem the
    // reference reports, whatever else is wrong with the card.
    if (v3 && kind === "card" && isInstance(e, WriteError)) {
      try {
        exported(source);
      } catch (refused) {
        if (isInstance(refused, WriteError)) throw refused;
      }
    }
    throw e;
  }
  const { doc, image, files, inlined } = laid;
  const down = v3 ? exported(doc) : undefined;
  if (picture) {
    for (const c of picture) {
      const keyword = textKeyword(c);
      const removed = keyword === null ? null : removedChunk(keyword);
      // A card chunk (`ccv3`) is replaced by the card written, and the reader already noted one it skipped. Every
      // removed asset chunk is reported: one in the picture was not read as an asset (compressed, longer than the text
      // limit, or a `chara-ext-asset_x` an --image picture kept), so it is lost here.
      if (keyword === null || removed === null || CARD_CHUNKS.has(keyword)) continue;
      rec.add({ step: "write.png", kind: "loss", path: "image", before: keyword, after: undefined, specRef: "§4.2",
        message: removed === "card"
          ? `The chunk ${keyword} in the picture was removed: a card chunk in any letter case is replaced by the card written, as SillyTavern matches keywords so.`
          : `The ${c.type} asset chunk ${keyword} in the picture was removed: a PNG is written without its picture's asset chunks.` });
    }
  }
  // §4.2: "A V4 file never has them", so only a PNG that holds no ccv4 card (the target v31) gets asset chunks.
  const assetChunks = down && options.target === "v31" && inlined?.length ? companionAssetChunks(doc, down.doc, inlined, rec) : [];
  return {
    doc, ...(down ? { down } : {}), ...(image ? { image } : {}), ...(files ? { files } : {}), ...(assetChunks.length ? { assetChunks } : {}),
    changes: [...rec.changes, ...(down?.changes ?? [])],
    specLosses: down?.specLosses ?? [],
  };
}

/**
 * Bytes of a card (json, png, charx) or a lorebook (json) for a target (phase 3 §3). The V3.1 document is made
 * from the V4 one as written (provenance, asset rewrites) by v4AsV3 on every call, never copied from a source file;
 * its changes are part of `changes`. No `chara` chunk is ever written. `doc` is the V4 document as written, for
 * every target. The document passed in is not changed.
 */
export function writeCard(source: JsonObject, binaries: Binaries, format: OutputFormat, options: WriteCardOptions): Written {
  const { doc, down, image, files, assetChunks, changes, specLosses } = planCard(source, binaries, format, options);
  const v4 = options.target !== "v31";

  if (format === "json") return { bytes: pretty(down && !v4 ? down.doc : doc), doc, changes, specLosses };

  if (format === "png") {
    // Card and asset chunks in any text form (tEXt, zTXt, iTXt) go: §4.2, a V4 writer adds no chara chunk, and the
    // assets travel as data: URIs (or the chunks companionAssetChunks writes), so an old chunk would be stale (R13).
    // In any letter case (A to Z), as the reference removes them: SillyTavern matches keywords so, and takes the first
    // `ccv3` it finds, so a picture's `CCV3` chunk kept ahead of the new one would be the card it reads.
    const chunks = readChunks(image!, "picture").filter((c) => {
      const keyword = textKeyword(c);
      return keyword === null || removedChunk(keyword) === null;
    });
    const cards = [
      ...(v4 ? [textChunk("ccv4", encoder.encode(JSON.stringify(doc)).toBase64())] : []),
      ...(down ? [textChunk("ccv3", encoder.encode(JSON.stringify(down.doc)).toBase64())] : []),
      ...(assetChunks ?? []),
    ];
    const end = chunks.findIndex((c) => c.type === "IEND");
    chunks.splice(end < 0 ? chunks.length : end, 0, ...cards);
    return { bytes: writeChunks(chunks), doc, changes, specLosses };
  }

  // packages/CHOICES.md, "CHARX": the card files first, then the assets in their order, stored and dated 1980-01-01.
  const archive: [string, Uint8Array][] = [
    ...(v4 ? [["card_v4.json", pretty(doc)] as [string, Uint8Array]] : []),
    ...(down ? [["card.json", pretty(down.doc)] as [string, Uint8Array]] : []),
    ...files!,
  ];
  return { bytes: storedZip(archive), doc, changes, specLosses };
}

/** Bytes of a V4 card (json, png, charx) or a V4 lorebook (json): writeCard with the target v4. */
export function writeV4(source: JsonObject, binaries: Binaries, format: OutputFormat, options: WriteOptions | null = {}): Written {
  options ??= {};
  return writeCard(source, binaries, format, { ...options, target: "v4" });
}
