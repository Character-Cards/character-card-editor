import { ReadError } from "../errors.ts";
import { isInstance } from "../caught.ts";
import { detect } from "../detect.ts";
import type { SourceForm } from "../model.ts";
import { inflateAtMost, InflateError } from "./inflate.ts";
import { MAX_DEPTH, textTooDeep, tooDeep } from "../json.ts";
import { NameMap, type NameSet } from "../name-map.ts";
import type { JsonObject } from "../json.ts";
import { voxtaContext } from "./voxta-context.ts";

/** JSON nested deeper than this is refused when a file is read: the later steps recurse over it. */
export const MAX_JSON_DEPTH = MAX_DEPTH;

/** Whether `value` nests arrays and objects deeper than MAX_JSON_DEPTH levels (the value itself is level 1).
 * Iterative, so a very deep value can't overflow the stack here, with one frame for each level (json.ts tooDeep). */
export const nestedTooDeep = (value: unknown): boolean => tooDeep(value, MAX_JSON_DEPTH);

/** The refusal of JSON nested too deeply, a value's or a text's. */
export const TOO_DEEP_TEXT = `The file's JSON is nested deeper than ${MAX_JSON_DEPTH} levels.`;

/** Throws ReadError("bad-json") when `value` is nested deeper than MAX_JSON_DEPTH levels. */
export function checkDepth<T>(value: T): T {
  if (nestedTooDeep(value)) throw new ReadError("bad-json", TOO_DEEP_TEXT);
  return value;
}

/** JSON text → its value; text that nests deeper than MAX_JSON_DEPTH (measured on the text, before anything is
 * parsed, as the reference does: json.ts textTooDeep) is ReadError("bad-json"). Throws what JSON.parse throws. */
export function parseWithinDepth(text: string): unknown {
  if (textTooDeep(text, MAX_JSON_DEPTH)) throw new ReadError("bad-json", TOO_DEEP_TEXT);
  return JSON.parse(text);
}

/** The end of central directory record is at most this far from the end: 22 bytes and a comment of up to 65,535. */
export const END_RECORD_WINDOW = 22 + 0xffff;

/** The most entries a zip directory may declare; more is refused before any is read (packages/CHOICES.md, "CHARX, size
 * limit"). The reference's MAX_ENTRIES: each entry costs its reader about 1.4 KB (character-card-specs 70658ea). */
export const MAX_ZIP_ENTRIES = 100_000;

/** The most bytes a deflated entry of the declared size `size` may be packed into; one with more is refused before
 * anything is inflated (packages/CHOICES.md, "CHARX, size limit"; the reference's maxPacked): without it, an entry
 * declaring 0 bytes could hold megabytes of empty blocks to decode. */
export const maxPacked = (size: number): number => size + Math.floor(size / 4) + 1024;

/** The most lorebook entries a World Info file or an Agnai character's book may hold (packages/CHOICES.md, "App readers, entry limit"). */
export const MAX_LOREBOOK_ENTRIES = 50_000;
export const TOO_MANY_ENTRIES = `more than ${MAX_LOREBOOK_ENTRIES} lorebook entries`;

/** The most assets of a card a converter converts (packages/CHOICES.md, "Conversion, item limits"). */
export const MAX_ASSETS = 50_000;
export const TOO_MANY_ASSETS = `more than ${MAX_ASSETS} assets`;

/** Refuses a lorebook of `count` entries that is over the limit, before any entry is read. */
export function checkEntryCount(count: number): void {
  if (count > MAX_LOREBOOK_ENTRIES) throw new ReadError("too-large", TOO_MANY_ENTRIES);
}

const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const listOf = (v: unknown): readonly unknown[] => (Array.isArray(v) ? v : []);
const longer = (v: unknown, max: number): boolean => Array.isArray(v) && v.length > max;

/** The item-limit error of a card's data (its lorebook, then its assets), or null. */
function cardItems(data: unknown): string | null {
  if (!isPlain(data)) return null;
  const book = data.character_book;
  if (isPlain(book) && longer(book.entries, MAX_LOREBOOK_ENTRIES)) return TOO_MANY_ENTRIES;
  return longer(data.assets, MAX_ASSETS) ? TOO_MANY_ASSETS : null;
}

/** The form ccedit's detect reads `json` as, a `spec` that is a number that isn't finite read as absent (as the converter
 * reads it, after the non-finite numbers are nulls); undefined when it is no card or lorebook. */
function formOf(json: Record<string, unknown>): SourceForm | undefined {
  // Every read inside the `try`: a getter on `spec`, or one the spread reads, may throw (a revoked Proxy among them).
  try {
    const spec = json.spec;
    const read = typeof spec === "number" && !Number.isFinite(spec) ? { ...json, spec: null } : json;
    return detect(read).form;
  } catch {
    return undefined;
  }
}

/** The form a converter reads `json` as before it reads the numbers that aren't finite (the reference's versionAsRead,
 * as tooManyItems reads it): a `spec` that is such a number is absent, so a card with `name` is V1. Undefined for what
 * is no card. */
export const formAsRead = (json: unknown): SourceForm | undefined => (isPlain(json) ? formOf(json) : undefined);

/** The item-limit error of `json` read as `form`, or null. */
function itemsOf(json: Record<string, unknown>, form: SourceForm | undefined): string | null {
  const data = json.data;
  switch (form) {
    // A V1 file with data is detected as v2: its data is read.
    case "v2": case "v2-labelled+3.1": case "v3": case "v3+3.1":
      return cardItems(data);
    case "lorebook-v3":
      return isPlain(data) && longer(data.entries, MAX_LOREBOOK_ENTRIES) ? TOO_MANY_ENTRIES : null;
    // Beyond the reference, which converts neither: a bare V2 lorebook's list, an Agnai memory book's.
    case "lorebook-v2": case "agnai-memory":
      return longer(json.entries, MAX_LOREBOOK_ENTRIES) ? TOO_MANY_ENTRIES : null;
    // The reference's app readers ("App readers, entry limit").
    case "st-world-info":
      return isPlain(json.entries) && Object.keys(json.entries).length > MAX_LOREBOOK_ENTRIES ? TOO_MANY_ENTRIES : null;
    case "agnai-character": {
      const book = json.characterBook;
      return isPlain(book) && longer(book.entries, MAX_LOREBOOK_ENTRIES) ? TOO_MANY_ENTRIES : null;
    }
    // Beyond the reference, which reads none of these: each other import is held to the entry limit wherever it carries
    // entries, as World Info is, before the first step builds anything for an entry.
    case "risu-lorebook":
      return longer(json.data, MAX_LOREBOOK_ENTRIES) ? TOO_MANY_ENTRIES : null;
    case "risu-module": {
      const module = isPlain(json.module) ? json.module : json;
      return longer(module.lorebook, MAX_LOREBOOK_ENTRIES) ? TOO_MANY_ENTRIES : null;
    }
    case "voxta-book":
      return longer(json.Items, MAX_LOREBOOK_ENTRIES) ? TOO_MANY_ENTRIES : null;
    case "voxta-character": {
      // The books the package links are merged into the character's one book (lift/voxta.ts linkedBook).
      let total = 0;
      for (const book of listOf(voxtaContext(json as JsonObject).books)) if (isPlain(book) && Array.isArray(book.Items)) total += book.Items.length;
      return total > MAX_LOREBOOK_ENTRIES ? TOO_MANY_ENTRIES : null;
    }
    case "aicc-card": {
      // An embedded V2 or V3 original is lifted as itself (lift/aicc.ts); AICC's own worldbook is read beside it.
      const from = json.imported_from;
      const original = isPlain(from) ? from.original : undefined;
      if (isPlain(original)) {
        const own = formOf(original);
        const many = own === "v2" || own === "v2-labelled+3.1" || own === "v3" || own === "v3+3.1" ? cardItems(original.data) : null;
        if (many !== null) return many;
      }
      const world = isPlain(data) ? data.world : undefined;
      return isPlain(world) && longer(world.worldbook_entries, MAX_LOREBOOK_ENTRIES) ? TOO_MANY_ENTRIES : null;
    }
    // A V1 card without data has no list to count (toV4 reads its other keys as dropped); a V4 card or lorebook is read
    // as it is, as toV4 returns one. An Agnai text-generation card carries no entries.
    default:
      return null;
  }
}

/** World Info and an Agnai character are read by the reference's app readers, which measure the depth before they
 * count the entries; the converters count first. */
const readByAppReader = (form: SourceForm | undefined): boolean => form === "st-world-info" || form === "agnai-character";

/**
 * The error for an input ccedit converts whose lorebook holds more than MAX_LOREBOOK_ENTRIES entries or whose assets more
 * than MAX_ASSETS, or null (packages/CHOICES.md, "Conversion, item limits"; the reference's tooManyItems, and for World
 * Info and Agnai its "App readers, entry limit"). `null` items count, and the entries are looked at first. The input's
 * form is detect's, so a card is counted as the converter that reads it counts it (a V1 card with a `characterBook` key
 * is no Agnai character). It reads the form and a few lengths, so a caller asks before the numbers that aren't finite.
 */
export function tooManyItems(json: unknown): string | null {
  return isPlain(json) ? itemsOf(json, formOf(json)) : null;
}

/** The V3 export's item limits (packages/CHOICES.md, "Conversion, item limits"; the reference's export.ts
 * tooManyItems): for a V4 card (its `spec`), the lorebook's entries, then the assets; null otherwise. */
export function exportItems(json: unknown): string | null {
  return isPlain(json) && json.spec === "chara_card_v4" ? cardItems(json.data) : null;
}

/** Throws ReadError("too-large") with the reference's text when `json` is past an item limit (tooManyItems). */
export function checkItems<T>(json: T): T {
  const many = tooManyItems(json);
  if (many !== null) throw new ReadError("too-large", many);
  return json;
}

/** A parsed JSON value held to the depth limit and the item limits, in the reference's order for its form: the item
 * limits first for what a converter reads, the depth first for what an app reader reads (World Info, Agnai). */
export function checkParsed<T>(json: T): T {
  const form = isPlain(json) ? formOf(json) : undefined;
  const items = () => {
    const many = isPlain(json) ? itemsOf(json, form) : null;
    if (many !== null) throw new ReadError("too-large", many);
  };
  if (readByAppReader(form)) {
    checkDepth(json);
    items();
  } else {
    items();
    checkDepth(json);
  }
  return json;
}

const u16 = (b: Uint8Array, i: number): number => b[i]! | (b[i + 1]! << 8);
const u32 = (b: Uint8Array, i: number): number => (b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16)) + b[i + 3]! * 0x1000000;
const u64 = (b: Uint8Array, i: number): number => u32(b, i) + u32(b, i + 4) * 0x100000000;
const END = 0x06054b50, END64 = 0x06064b50, LOCATOR64 = 0x07064b50, CENTRAL = 0x02014b50, LOCAL = 0x04034b50;
const MAX32 = 0xffffffff;
// ignoreBOM: a name that starts with U+FEFF keeps it, so "\uFEFFcard.json" is not card.json.
const utf8 = new TextDecoder("utf-8", { ignoreBOM: true });
/** Each byte as the character of that code (ISO 8859-1; TextDecoder's "latin1" is windows-1252): each byte widened to a
 * UTF-16 unit and decoded at once, since a string grown a character at a time cost a name of 16,400 bytes 1 ms. */
const utf16 = new TextDecoder("utf-16le", { ignoreBOM: true });
const latin1 = (b: Uint8Array): string => {
  const units = new Uint8Array(b.length * 2); // little-endian, whatever the machine's order
  for (let i = 0; i < b.length; i++) units[2 * i] = b[i]!;
  return utf16.decode(units);
};

/** Where the end of central directory record starts, searched for backwards over at most the last
 * END_RECORD_WINDOW bytes; -1 when there is none. */
export function endRecordOffset(bytes: Uint8Array): number {
  for (let e = bytes.length - 22; e >= 0 && bytes.length - e <= END_RECORD_WINDOW; e--) if (u32(bytes, e) === END) return e;
  return -1;
}

/** Called for a path the archive gives more than once; `same` when its bytes equal the earlier ones. */
export type OnRepeat = (name: string, same: boolean) => void;

const refuseRepeat: OnRepeat = (name) => {
  throw new ReadError("bad-zip", `The archive has more than one member named "${name}", which can't be read without losing a file.`);
};

/**
 * A zip's members by path, in archive order (packages/CHOICES.md, "CHARX, locating" and "CHARX, entries"). The
 * archive is found from its end of central directory record, so it may follow other bytes (a JPEG): the bytes before
 * it are its size less where the central directory says it starts, so offsets adjusted for the prefix (`zip -A`)
 * read too. ZIP64 records are read. Entries are held in a NameMap (name-map.ts: a long name costs its length, not the
 * number of names of its length), so `__proto__` is an ordinary path. Directory entries
 * are left out. A path given twice keeps its first place and the last bytes, and `onRepeat` hears of it (by default
 * the archive is refused). An archive whose members expand beyond `maxExpanded` (§4.4) is ReadError("too-large"),
 * checked against the declared sizes before anything is inflated. Inflating stops as soon as a member passes its
 * declared size, which makes the archive unreadable (`onError`), as do a deflate stream zlib refuses (inflate.ts),
 * central records whose local entries overlap (each entry is read at most once) and a ZIP64 size or offset read from
 * past the end of the file. A CHARX's refusal for these gives the reference's `bad ZIP: …` message.
 */
export function unzipMembers(bytes: Uint8Array, maxExpanded: number, onError: () => ReadError = badZip, onRepeat: OnRepeat = refuseRepeat, cap?: MemberCap): NameMap<Uint8Array> {
  const files = new NameMap<Uint8Array>();
  try {
    const e = endRecordOffset(bytes);
    if (e < 0) throw onError();
    let count = u16(bytes, e + 10);
    let cdSize = u32(bytes, e + 12);
    let cdOffset = u32(bytes, e + 16);
    let cdEnd = e;
    let zip64 = false;
    const z = e - 20 - 56;
    if (e >= 20 && u32(bytes, e - 20) === LOCATOR64 && z >= 0 && u32(bytes, z) === END64) {
      zip64 = true;
      count = u64(bytes, z + 32);
      cdSize = u64(bytes, z + 40);
      cdOffset = u64(bytes, z + 48);
      cdEnd = z;
    }
    const prefix = cdEnd - cdSize - cdOffset;
    if (prefix < 0) throw onError();
    if (![count, cdSize, cdOffset].every(Number.isFinite)) throw onError();
    // Each entry costs an object, so the count is capped, before any record is read.
    // The caller's own error (a .risum is "damaged") is thrown as it is; the CHARX one gets the reference's message.
    if (!(count <= MAX_ZIP_ENTRIES)) throw refusal(onError, `more than ${MAX_ZIP_ENTRIES} entries`);
    let expanded = 0;
    let p = prefix + cdOffset;
    const records: Member[] = [];
    // Each central record takes at least 46 bytes, so the count read can't make this loop run past the file.
    for (let i = 0; i < count; i++) {
      if (p + 46 > bytes.length || u32(bytes, p) !== CENTRAL) throw onError();
      const flags = u16(bytes, p + 8);
      const method = u16(bytes, p + 10);
      let packed = u32(bytes, p + 20);
      let size = u32(bytes, p + 24);
      let offset = u32(bytes, p + 42);
      const nameLength = u16(bytes, p + 28);
      const extraLength = u16(bytes, p + 30);
      const commentLength = u16(bytes, p + 32);
      if (p + 46 + nameLength + extraLength > bytes.length) throw onError();
      const nameBytes = bytes.subarray(p + 46, p + 46 + nameLength);
      const name = flags & 0x800 ? utf8.decode(nameBytes) : latin1(nameBytes);
      if (zip64 && (packed === MAX32 || size === MAX32 || offset === MAX32)) {
        // The ZIP64 extra field (id 1) holds, in this order, each of these three that is 0xFFFFFFFF above.
        const need = 8 * [size, packed, offset].filter((v) => v === MAX32).length;
        for (let x = p + 46 + nameLength, end = x + extraLength; x + 4 <= end; x += 4 + u16(bytes, x + 2)) {
          if (u16(bytes, x) !== 1) continue;
          // The field must lie inside the extra field and the file and hold every size the record defers to it.
          if (end > bytes.length || x + 4 + u16(bytes, x + 2) > end || u16(bytes, x + 2) < need) throw onError();
          let at = x + 4;
          if (size === MAX32) (size = u64(bytes, at), (at += 8));
          if (packed === MAX32) (packed = u64(bytes, at), (at += 8));
          if (offset === MAX32) offset = u64(bytes, at);
          break;
        }
      }
      // A value read from past the end of the file is NaN, which would pass every comparison below.
      if (![size, packed, offset].every(Number.isFinite)) throw onError();
      // A value still 0xFFFFFFFF in a ZIP64 archive had no ZIP64 field to give it.
      if (zip64 && [size, packed, offset].includes(MAX32)) throw onError();
      p += 46 + nameLength + extraLength + commentLength;
      const local = prefix + offset;
      if (local + 30 > bytes.length || u32(bytes, local) !== LOCAL) throw onError();
      const start = local + 30 + u16(bytes, local + 26) + u16(bytes, local + 28);
      if (start + packed > bytes.length) throw onError();
      if (method !== 0 && method !== 8) throw onError();
      if (method === 8 && packed > maxPacked(size)) throw refusal(onError, `${name} has more compressed data than its declared size allows`);
      // A directory entry is never inflated, so its declared size doesn't count (the reference's charx.ts total).
      if (!name.endsWith("/")) expanded += method === 0 ? packed : size;
      records.push({ name, method, size, local, start, end: start + packed });
    }
    // Each local entry is read at most once: records whose entries overlap (several pointing at one stream, which
    // would be inflated again for each) make the archive unreadable.
    const byPlace = records.toSorted((a, b) => a.local - b.local);
    for (let i = 1; i < byPlace.length; i++) if (byPlace[i]!.local < byPlace[i - 1]!.end) throw onError();
    // The declared total, after every entry's own checks and the overlap check, as the reference's charx.ts checks it.
    if (!(expanded <= maxExpanded)) throw new ReadError("too-large", "The archive expands to more than the limit.");
    for (const { name, method, size, start, end } of records) {
      if (cap !== undefined && cap.names.has(name) && size > cap.max) {
        // Declared over the cap: never inflated (a stream that expands past its declared size is refused anyway).
        cap.over.set(name, size);
        continue;
      }
      // A directory entry is not inflated, as the reference inflates none.
      if (name.endsWith("/")) continue;
      const data = bytes.subarray(start, end);
      const content = method === 0 ? data.slice() : inflateAtMost(data, size);
      if (content === null) throw refusal(onError, `${name} is larger than its declared size`);
      const had = files.get(name);
      if (had !== undefined) onRepeat(name, sameBytes(had, content));
      files.set(name, content);
    }
  } catch (err) {
    if (isInstance(err, ReadError)) throw err;
    // A damaged deflate stream (packages/CHOICES.md, "CHARX, damaged archives"): zlib's message, as the reference gives it.
    if (isInstance(err, InflateError)) throw refusal(onError, err.message);
    throw onError();
  }
  return files;
}

/** The caller's own error (a .risum is "damaged") as it is; the CHARX one with the reference's `bad ZIP: …` message. */
function refusal(onError: () => ReadError, why: string): ReadError {
  const err = onError();
  return err.code === "bad-zip" ? new ReadError("bad-zip", `bad ZIP: ${why}`) : err;
}

/** A member cap for unzipMembers: each of `names` whose declared size passes `max` is not inflated and not returned;
 * its declared size is put in `over` instead. */
export interface MemberCap { names: NameSet; max: number; over: Map<string, number> }

/** A central record, read before anything is inflated: `local` is where its local header starts, `start` and `end`
 * where its data does. */
interface Member { name: string; method: number; size: number; local: number; start: number; end: number }

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

const badZip = (): ReadError => new ReadError("bad-zip", "The file is not a readable CHARX (zip) archive.");
