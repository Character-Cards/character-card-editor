import { ReadError } from "../errors.ts";
import { isInstance } from "../caught.ts";
import { assetPathKey, FOLDER_CLASH, folderClashes, unsafeAssetPath } from "../asset-path.ts";
import type { Binaries } from "../model.ts";
import { decodeBase64, isPng, MAX_PNG_TEXT, pictureWithout, readCardChunks, readTextWithin, textKeyword, type PlacedChunk } from "./png.ts";
import { moduleMember, parseRisum, readRisum } from "./risum.ts";
import { isVoxtaPackage, voxtaItems } from "./voxpkg.ts";
import { checkParsed, endRecordOffset, MAX_JSON_DEPTH, MAX_ZIP_ENTRIES, parseWithinDepth, TOO_DEEP_TEXT, unzipMembers, type MemberCap, type OnRepeat } from "./safe.ts";
import { NameMap, NameSet } from "../name-map.ts";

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
  /** Its text had invalid UTF-8, each maximal invalid sequence replaced with U+FFFD (packages/CHOICES.md, "JSON
   * bytes"). */
  replaced?: true;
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
  /** The longest PNG text chunk read; a longer one is skipped. It can only lower the limit (MAX_PNG_TEXT, the default and the ceiling); given so a test needs no huge chunk. */
  maxPngText?: number;
}

const CARD_KEYWORDS = ["ccv4", "ccv3", "chara"] as const;
const ASSET_PREFIX = "chara-ext-asset_";
/** Both keep a byte order mark, so that parseJsonText removes exactly one and a second stays text (packages/CHOICES.md,
 * "Byte order mark"). */
const strict = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const lenient = new TextDecoder("utf-8", { ignoreBOM: true });

/** UTF-8 bytes → text. Invalid UTF-8 is not refused: each maximal invalid sequence becomes one U+FFFD, and `replaced`
 * says so (packages/CHOICES.md, "JSON bytes"). */
function decodeUtf8(bytes: Uint8Array): { text: string; replaced: boolean } {
  try {
    return { text: strict.decode(bytes), replaced: false };
  } catch {
    return { text: lenient.decode(bytes), replaced: true };
  }
}

/** JSON text → value, after exactly one byte order mark is removed; text nested past the depth limit, measured on the
 * text as the reference measures it (json.ts textTooDeep), is ReadError("bad-json", TOO_DEEP_TEXT). The item limits
 * and the depth of the value are checked only on the payload that is read (chosenWithNote), as the reference's read
 * runs them only on the card it chose. */
function parseJsonText(text: string): unknown {
  return parseWithinDepth(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
}

/** A payload's `error` when its text nests too deeply: such a payload is read as one that doesn't parse, so another
 * can be used, as the reference's detect reads it; when none can, the file is refused as too deep. */
const TOO_DEEP_PAYLOAD = `nested deeper than ${MAX_JSON_DEPTH} levels`;
const isTooDeep = (e: unknown): boolean => isInstance(e, ReadError) && e.code === "bad-json" && e.message === TOO_DEEP_TEXT;

/** The most bytes one card's JSON text may hold; a larger one is not parsed (character-card-specs CHOICES "Card size
 * limit"): JSON.parse of 16 MiB of `{},` took 1.2 GB. A JSON input and a CHARX card file count their UTF-8 bytes, a
 * PNG card chunk its base64 text (4 characters to 3 bytes). */
export const MAX_CARD_BYTES = 8 * 1024 * 1024;
const overCap = (bytes: number): string => `${bytes} bytes, more than the ${MAX_CARD_BYTES / 1024 / 1024} MiB a card may hold`;

/** JSON bytes → the value, and whether invalid UTF-8 was replaced. Throws what JSON.parse throws, and
 * ReadError("too-large") over MAX_CARD_BYTES. */
function parseJsonBytes(bytes: Uint8Array): { json: unknown; replaced?: true } {
  if (bytes.length > MAX_CARD_BYTES) throw new ReadError("too-large", `The card's JSON is ${overCap(bytes.length)}, so it was not read.`);
  const { text, replaced } = decodeUtf8(bytes);
  const json = parseJsonText(text);
  return replaced ? { json, replaced } : { json };
}

/** The note for a chosen payload whose text had invalid UTF-8; `source` as the reference names it ("json", a chunk
 * keyword, "card.json" or "card_v4.json"). */
const replacedNote = (source: string): UnpackNote => ({ kind: "info",
  message: `Some bytes were not valid UTF-8 and were replaced with U+FFFD (invalid UTF-8 replaced in ${source}).` });

function decodeChunkPayload(text: string): { json: unknown; error?: string; replaced?: true } {
  // Measured before decoding: an over-limit chunk is read as one that doesn't parse, so another keyword can be used.
  const size = Math.floor((text.length * 3) / 4);
  if (size > MAX_CARD_BYTES) return { json: undefined, error: `the chunk holds ${overCap(size)}` };
  const bytes = decodeBase64(text);
  try {
    if (bytes) return parseJsonBytes(bytes);
  } catch (e) {
    if (isTooDeep(e)) return { json: undefined, error: `the chunk is ${TOO_DEEP_PAYLOAD}` };
    if (isInstance(e, ReadError)) throw e;
  }
  try {
    if (text.trimStart().startsWith("{")) return { json: parseJsonText(text) };
  } catch (e2) {
    if (isTooDeep(e2)) return { json: undefined, error: `the chunk is ${TOO_DEEP_PAYLOAD}` };
    if (isInstance(e2, ReadError)) throw e2;
  }
  return { json: undefined, error: "not base64 JSON" };
}

function choose(payloads: Payload[], skipped: readonly string[] = []): Payload {
  const chosen = payloads.find((p) => p.json !== undefined);
  if (!chosen) {
    // None parses, and one is too deep: the file is refused as too deep, as a lone JSON file is.
    if (payloads.some((p) => p.error?.endsWith(TOO_DEEP_PAYLOAD) === true)) throw new ReadError("bad-json", TOO_DEEP_TEXT);
    const why = [...(payloads.length ? payloads.map((p) => p.error) : ["no card data found"]), ...skipped].join("; ");
    throw new ReadError(payloads.length ? "bad-json" : "no-card", `The file holds no readable card (${why}).`);
  }
  return chosen;
}

const checkChosen = (chosen: Payload): Payload => {
  checkParsed(chosen.json);
  return chosen;
};

/** The chosen payload's location as the reference names its source. */
const sourceName = (location: PayloadLocation): string =>
  location.kind === "json-file" ? "json" : location.kind === "png-chunk" ? location.keyword : location.kind === "charx-file" ? location.path : "";

/** An asset whose path the writers refuse is kept; the note names it for a caller that extracts files. */
const unsafeNote = (path: string, why: string): UnpackNote => ({ kind: "info",
  message: `The asset ${JSON.stringify(path)} ${why}; it is kept, but writing the card as a CHARX will refuse it until the asset is renamed or removed.` });

/** The chosen payload, and the note when its text had invalid UTF-8 replaced (only the chunk or file used counts). The
 * chosen payload alone is held to the item limits and the depth of its value (safe.ts checkParsed), in the reference's
 * order for its form; a companion that isn't read is never counted. */
function chosenWithNote(payloads: Payload[], notes: UnpackNote[], skipped: readonly string[] = []): Payload {
  const chosen = checkChosen(choose(payloads, skipped));
  if (chosen.replaced) notes.push(replacedNote(sourceName(chosen.location)));
  return chosen;
}

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** A note for each asset path used as a file and as a folder (the later of the pair), unless it has a note already; the
 * archive's card files count as files. One sort for all the paths (folderClashes). */
function noteClashes(checked: { path: string; noted: boolean }[], cardFiles: string[], notes: UnpackNote[]): void {
  const marks = folderClashes([...cardFiles, ...checked.map((c) => c.path)]);
  const done = new NameSet();
  checked.forEach((c, i) => {
    if (!marks[cardFiles.length + i] || c.noted || done.has(c.path)) return;
    done.add(c.path);
    notes.push(unsafeNote(c.path, FOLDER_CLASH));
  });
}

function unpackPng(bytes: Uint8Array, maxText: number = MAX_PNG_TEXT): Unpacked {
  // Only the card and asset chunks are kept (the reference's onlyCards); the picture is copied from the bytes.
  const read = readCardChunks(bytes);
  const { chunks, trailing, badEndCrc } = read;
  const found = new Map<string, string>();
  const assets = new NameMap<Uint8Array>();
  /** The chunks read as a card or an asset, left out of the picture. */
  const taken: PlacedChunk[] = [];
  const notes: UnpackNote[] = [];
  const pathKeys = new NameMap<string>();
  const checked: { path: string; noted: boolean }[] = [];
  if (badEndCrc) {
    notes.push({ kind: "info", message: "The picture's end chunk (IEND) has a wrong checksum. It holds no data, so the card was read anyway." });
  }
  if (trailing > 0) {
    notes.push({ kind: "loss", message: `The picture has ${trailing} bytes after its end chunk (IEND); they belong to no chunk and are not carried.` });
  }
  /** Card chunks in a text form other than tEXt: never read (packages/CHOICES.md, "PNG chunks"), but named. */
  const skipped: { type: string; keyword: string; tooLong?: true }[] = [];
  for (const chunk of chunks) {
    const keyword = chunk.type === "tEXt" ? null : textKeyword(chunk);
    if (keyword !== null && (CARD_KEYWORDS as readonly string[]).includes(keyword)) skipped.push({ type: chunk.type, keyword });
    const t = readTextWithin(chunk, maxText);
    if (t === null && chunk.type === "tEXt" && chunk.data.length > maxText) {
      const kw = textKeyword(chunk);
      if (kw !== null && (CARD_KEYWORDS as readonly string[]).includes(kw)) skipped.push({ type: chunk.type, keyword: kw, tooLong: true });
      else if (kw !== null && kw.startsWith(ASSET_PREFIX)) {
        notes.push({ kind: "info", message: `The legacy asset chunk ${JSON.stringify(kw)} is longer than ${maxText} bytes, so it was not read as an asset; it stays in the picture.` });
      }
    }
    if (t && (CARD_KEYWORDS as readonly string[]).includes(t.keyword)) {
      const first = found.get(t.keyword);
      if (first === undefined) found.set(t.keyword, t.text); // §4.2: a reader that finds several uses the first
      else if (first === t.text) notes.push({ kind: "info", message: `The picture repeats its ${t.keyword} card chunk exactly; the copy was ignored.` });
      else notes.push({ kind: "loss", message: `The picture holds a second, different ${t.keyword} card chunk; a reader uses the first, so the second was left out.` });
      taken.push(chunk);
      continue;
    }
    if (t && t.keyword.startsWith(ASSET_PREFIX)) {
      taken.push(chunk);
      // `chara-ext-asset_:{path}` and `chara-ext-asset_{path}` both give `{path}` (packages/CHOICES.md, "Assets in PNG").
      const suffix = t.keyword.slice(ASSET_PREFIX.length);
      const key = `__asset:${suffix.startsWith(":") ? suffix.slice(1) : suffix}`;
      const data = decodeBase64(t.text);
      if (data === null) {
        notes.push({ kind: "loss", message: `The legacy asset chunk ${JSON.stringify(t.keyword)} is damaged (not base64) and was left out.` });
        continue;
      }
      const had = assets.get(key);
      if (had) {
        notes.push(sameBytes(had, data)
          ? { kind: "info", message: `The legacy asset chunk ${JSON.stringify(t.keyword)} appears more than once with the same file; one copy is kept.` }
          : { kind: "loss", message: `The legacy asset chunk ${JSON.stringify(t.keyword)} appears more than once with different files; the later one replaced the earlier, which was left out.` });
      }
      assets.set(key, data);
      const assetPath = key.slice("__asset:".length);
      const pathKey = assetPathKey(assetPath);
      const why = unsafeAssetPath(assetPath) ?? (pathKeys.has(pathKey) && pathKeys.get(pathKey) !== assetPath ? "is the same file as an earlier asset up to case and form" : null);
      if (why !== null) notes.push(unsafeNote(assetPath, why));
      checked.push({ path: assetPath, noted: why !== null });
      if (!pathKeys.has(pathKey)) pathKeys.set(pathKey, assetPath);
      continue;
    }
  }
  noteClashes(checked, [], notes);
  const payloads: Payload[] = CARD_KEYWORDS.filter((k) => found.has(k)).map((keyword) => ({
    location: { kind: "png-chunk", keyword },
    ...decodeChunkPayload(found.get(keyword)!),
  }));
  const named = skipped.map((s) => `${s.type === "iTXt" ? "an" : "a"} ${s.type} ${s.keyword} chunk was skipped${s.tooLong ? " for its length" : ""}`);
  if (!payloads.length) {
    const wrongForm = skipped.some((s) => !s.tooLong);
    throw new ReadError("no-card", `The picture holds no card${named.length ? ` (${named.join("; ")}${wrongForm ? ": a reader reads a card only from a tEXt chunk, §4.2" : ""})` : ""}.`,
      { plainPicture: named.length === 0 });
  }
  const chosen = chosenWithNote(payloads, notes, named);
  // The chunk stays in the picture, but writing a PNG removes every card chunk (§4.2), so it is lost on export.
  for (const s of skipped) {
    const why = s.tooLong ? `its text is longer than ${maxText} bytes` : "a reader reads a card only from a tEXt chunk (§4.2)";
    notes.push({ kind: "loss", message: `${s.type === "iTXt" ? "An" : "A"} ${s.type} ${s.keyword} chunk was skipped${s.tooLong ? " for its length" : ""}: ${why}. It isn't kept when the card is written as PNG.` });
  }
  return {
    container: read.apng ? "apng" : "png",
    payloads,
    chosen,
    binaries: { image: pictureWithout(bytes, read, taken), assets },
    notes,
  };
}

const isZip = (bytes: Uint8Array): boolean => bytes[0] === 0x50 && bytes[1] === 0x4b;

/** The first byte after an optional UTF-8 byte order mark and spaces, tabs or line ends; -1 when there is none. */
function firstNonSpace(bytes: Uint8Array): number {
  let i = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  while (i < bytes.length && (bytes[i] === 32 || bytes[i] === 9 || bytes[i] === 10 || bytes[i] === 13)) i++;
  return bytes[i] ?? -1;
}

/** Whether the file is read as a zip archive (packages/CHOICES.md, "CHARX, locating"): it starts with a zip
 * signature, or it is no PNG, no .risum and no JSON (bytes whose first character is `{`) and an end of central
 * directory record is found in its last bytes, so the archive may follow other bytes (a JPEG). The search is bounded
 * (END_RECORD_WINDOW in safe.ts), and the zip limits in safe.ts apply to what is found. */
function isArchive(bytes: Uint8Array): boolean {
  if (isZip(bytes)) return true;
  if (isPng(bytes) || bytes[0] === 111 || firstNonSpace(bytes) === 0x7b) return false;
  return endRecordOffset(bytes) >= 0;
}

const DEFAULT_MAX_EXPANDED = 512 * 1024 * 1024;

export { MAX_ZIP_ENTRIES, unzipMembers };

/** A CHARX's members, a path given twice keeping its first place and the last bytes (packages/CHOICES.md, "CHARX,
 * entries"); each repeat is reported in `notes`. */
function charxMembers(bytes: Uint8Array, maxExpanded: number): { members: NameMap<Uint8Array>; repeats: { name: string; same: boolean }[]; over: Map<string, number> } {
  const repeats: { name: string; same: boolean }[] = [];
  const onRepeat: OnRepeat = (name, same) => {
    repeats.push({ name, same });
  };
  // A card file whose declared size is over the cap is never inflated (packages/CHOICES.md, "CHARX, size limit").
  const cap: MemberCap = { names: new NameSet(["card_v4.json", "card.json"]), max: MAX_CARD_BYTES, over: new Map() };
  return { members: unzipMembers(bytes, maxExpanded, undefined, onRepeat, cap), repeats, over: cap.over };
}

const repeatNote = ({ name, same }: { name: string; same: boolean }): UnpackNote => same
  ? { kind: "info", message: `The archive holds the file ${JSON.stringify(name)} more than once with the same bytes; one copy is kept.` }
  : { kind: "loss", message: `The archive holds more than one file named ${JSON.stringify(name)}; a reader uses the last, so the earlier one was left out.` };

function unpackCharx(bytes: Uint8Array, maxExpanded: number): Unpacked {
  const { members, repeats, over } = charxMembers(bytes, maxExpanded);
  return charxOf(members, repeats.map(repeatNote), over);
}

function charxOf(members: ReadonlyMap<string, Uint8Array>, notes: UnpackNote[] = [], over: ReadonlyMap<string, number> = new Map()): Unpacked {
  const payloads: Payload[] = [];
  for (const path of ["card_v4.json", "card.json"] as const) {
    const big = over.get(path);
    if (big !== undefined) {
      payloads.push({ location: { kind: "charx-file", path }, json: undefined, error: `${path} holds ${overCap(big)}` });
      continue;
    }
    const data = members.get(path);
    if (!data) continue;
    try {
      payloads.push({ location: { kind: "charx-file", path }, ...parseJsonBytes(data) });
    } catch (e) {
      if (isTooDeep(e)) {
        payloads.push({ location: { kind: "charx-file", path }, json: undefined, error: `${path} is ${TOO_DEEP_PAYLOAD}` });
        continue;
      }
      if (isInstance(e, ReadError)) throw e;
      payloads.push({ location: { kind: "charx-file", path }, json: undefined, error: `${path} is not JSON` });
    }
  }
  const member = moduleMember(members.keys());
  if (!payloads.length && member !== undefined) {
    // A module CHARX (§2.2): its module.risum is the file; a lorebook has no place for the archive's other files.
    const payload: Payload = { location: { kind: "risum", path: member }, json: parseRisum(members.get(member)!) };
    const others = [...members.keys()].filter((p) => p !== member && !p.endsWith("/"));
    if (others.length) {
      notes.push({ kind: "loss", message: `The module CHARX also holds ${others.join(", ")}; a lorebook has no place for files, so ${others.length === 1 ? "it was" : "they were"} left out.` });
    }
    return { container: "charx", payloads: [payload], chosen: payload, binaries: { assets: new NameMap<Uint8Array>() }, notes };
  }
  if (!payloads.length) throw new ReadError("no-card", "The CHARX archive has no card_v4.json or card.json.");
  if (member !== undefined) notes.push({ kind: "info", message: "This card carries a RisuAI module; import the .risum on its own to edit its lorebook." });
  const assets = new NameMap<Uint8Array>();
  const pathKeys = new NameSet();
  const checked: { path: string; noted: boolean }[] = [];
  for (const [path, data] of members) {
    if (path === "card_v4.json" || path === "card.json" || path.endsWith("/")) continue;
    assets.set(`embeded://${path}`, data);
    const key = assetPathKey(path);
    const why = unsafeAssetPath(path) ?? (pathKeys.has(key) ? "is the same file as an earlier asset up to case and form" : null);
    if (why !== null) notes.push(unsafeNote(path, why));
    checked.push({ path, noted: why !== null });
    pathKeys.add(key);
  }
  // A card file past MAX_CARD_BYTES is never inflated, but it is still a file of the archive: an asset under it is
  // noted, as the reference marks it (packages/CHOICES.md, "Card size limit").
  noteClashes(checked, ["card_v4.json", "card.json"].filter((c) => members.has(c) || over.has(c)), notes);
  const chosen = chosenWithNote(payloads, notes);
  return { container: "charx", payloads, chosen, binaries: { assets }, notes };
}

/** The PNG text limit in force: the option, never above MAX_PNG_TEXT. */
export const pngTextLimit = (option: number | undefined): number =>
  option !== undefined && Number.isFinite(option) && option >= 0 ? Math.min(option, MAX_PNG_TEXT) : MAX_PNG_TEXT;

export function unpack(bytes: Uint8Array, options: UnpackOptions | null = {}): Unpacked {
  options ??= {};
  if (isPng(bytes)) return unpackPng(bytes, pngTextLimit(options.maxPngText));
  if (isArchive(bytes)) return unpackCharx(bytes, options.maxExpanded ?? DEFAULT_MAX_EXPANDED);
  // A .risum starts 111, 0; JSON never starts with 111 ("o"), so any other version is a damaged module.
  if (bytes[0] === 111) {
    const payload: Payload = { location: { kind: "risum" }, json: readRisum(bytes) };
    return { container: "risum", payloads: [payload], chosen: payload, binaries: { assets: new NameMap<Uint8Array>() }, notes: [] };
  }
  let read: { json: unknown; replaced?: true };
  try {
    read = parseJsonBytes(bytes);
  } catch (e) {
    if (isInstance(e, ReadError)) throw e;
    throw new ReadError("bad-json", "The file is not JSON, a PNG picture or a CHARX archive.");
  }
  const payload: Payload = { location: { kind: "json-file" }, ...read };
  const notes: UnpackNote[] = [];
  return { container: "json", payloads: [payload], chosen: chosenWithNote([payload], notes), binaries: { assets: new NameMap<Uint8Array>() }, notes };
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
export function unpackItems(bytes: Uint8Array, options: UnpackOptions | null = {}): UnpackedItem[] {
  options ??= {};
  if (isArchive(bytes)) {
    const { members, repeats, over } = charxMembers(bytes, options.maxExpanded ?? DEFAULT_MAX_EXPANDED);
    if (isVoxtaPackage(members)) {
      // A Voxta package is ccedit's own reading, not a CHARX: a repeated member name is refused there, as before.
      const repeat = repeats[0];
      if (repeat) throw new ReadError("bad-zip", `The archive has more than one member named "${repeat.name}", which can't be read without losing a file.`);
      return voxtaUnpacked(members);
    }
    return [{ ...charxOf(members, repeats.map(repeatNote), over), item: null }];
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
