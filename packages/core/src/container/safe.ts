import { Inflate } from "fflate";
import { ReadError } from "../errors.ts";

/** JSON nested deeper than this is refused when a file is read: the later steps recurse over it. */
export const MAX_JSON_DEPTH = 1000;

/** Whether `value` nests arrays and objects deeper than MAX_JSON_DEPTH levels (the value itself is level 1).
 * Iterative, so a very deep value can't overflow the stack here. */
export function nestedTooDeep(value: unknown): boolean {
  const stack: [unknown, number][] = [[value, 1]];
  while (stack.length) {
    const [v, depth] = stack.pop()!;
    if (typeof v !== "object" || v === null) continue;
    if (depth > MAX_JSON_DEPTH) return true;
    for (const child of Object.values(v)) if (typeof child === "object" && child !== null) stack.push([child, depth + 1]);
  }
  return false;
}

/** Throws ReadError("bad-json") when `value` is nested deeper than MAX_JSON_DEPTH levels. */
export function checkDepth<T>(value: T): T {
  if (nestedTooDeep(value)) throw new ReadError("bad-json", `The file's JSON is nested deeper than ${MAX_JSON_DEPTH} levels.`);
  return value;
}

/** The end of central directory record is at most this far from the end: 22 bytes and a comment of up to 65,535. */
export const END_RECORD_WINDOW = 22 + 0xffff;

/** The most entries a zip directory may declare; more is refused before any is read (packages/CHOICES.md, "CHARX, size limit"). */
export const MAX_ZIP_ENTRIES = 1_000_000;

/** The most lorebook entries a World Info file or an Agnai character's book may hold (packages/CHOICES.md, "App readers, entry limit"). */
export const MAX_LOREBOOK_ENTRIES = 50_000;
export const TOO_MANY_ENTRIES = `more than ${MAX_LOREBOOK_ENTRIES} lorebook entries`;

/** Refuses a lorebook of `count` entries that is over the limit, before any entry is read. */
export function checkEntryCount(count: number): void {
  if (count > MAX_LOREBOOK_ENTRIES) throw new ReadError("too-large", TOO_MANY_ENTRIES);
}

const u16 = (b: Uint8Array, i: number): number => b[i]! | (b[i + 1]! << 8);
const u32 = (b: Uint8Array, i: number): number => (b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16)) + b[i + 3]! * 0x1000000;
const u64 = (b: Uint8Array, i: number): number => u32(b, i) + u32(b, i + 4) * 0x100000000;
const END = 0x06054b50, END64 = 0x06064b50, LOCATOR64 = 0x07064b50, CENTRAL = 0x02014b50, LOCAL = 0x04034b50;
const MAX32 = 0xffffffff;
// ignoreBOM: a name that starts with U+FEFF keeps it, so "\uFEFFcard.json" is not card.json.
const utf8 = new TextDecoder("utf-8", { ignoreBOM: true });
const latin1 = (b: Uint8Array): string => {
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return s;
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
 * read too. ZIP64 records are read. Entries are held in a Map, so `__proto__` is an ordinary path. Directory entries
 * are left out. A path given twice keeps its first place and the last bytes, and `onRepeat` hears of it (by default
 * the archive is refused). An archive whose members expand beyond `maxExpanded` (§4.4) is ReadError("too-large"),
 * checked against the declared sizes before anything is inflated. Inflating stops as soon as a member passes its
 * declared size, which makes the archive unreadable (`onError`), as do central records whose local entries overlap
 * (each entry is read at most once) and a ZIP64 size or offset read from past the end of the file.
 */
export function unzipMembers(bytes: Uint8Array, maxExpanded: number, onError: () => ReadError = badZip, onRepeat: OnRepeat = refuseRepeat, cap?: MemberCap): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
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
    if (!(count <= MAX_ZIP_ENTRIES)) {
      const err = onError();
      throw err.code === "bad-zip" ? new ReadError("bad-zip", `bad ZIP: more than ${MAX_ZIP_ENTRIES} entries`) : err;
    }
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
      expanded += method === 0 ? packed : size;
      if (expanded > maxExpanded) throw new ReadError("too-large", "The archive expands to more than the limit.");
      records.push({ name, method, size, local, start, end: start + packed });
    }
    // Each local entry is read at most once: records whose entries overlap (several pointing at one stream, which
    // would be inflated again for each) make the archive unreadable.
    const byPlace = records.toSorted((a, b) => a.local - b.local);
    for (let i = 1; i < byPlace.length; i++) if (byPlace[i]!.local < byPlace[i - 1]!.end) throw onError();
    for (const { name, method, size, start, end } of records) {
      if (cap !== undefined && cap.names.has(name) && size > cap.max) {
        // Declared over the cap: never inflated (a stream that expands past its declared size is refused anyway).
        cap.over.set(name, size);
        continue;
      }
      const data = bytes.subarray(start, end);
      const content = method === 0 ? data.slice() : inflateBounded(data, size, onError);
      if (name.endsWith("/")) continue;
      const had = files.get(name);
      if (had !== undefined) onRepeat(name, sameBytes(had, content));
      files.set(name, content);
    }
  } catch (err) {
    if (err instanceof ReadError) throw err;
    throw onError();
  }
  return files;
}

/** A member cap for unzipMembers: each of `names` whose declared size passes `max` is not inflated and not returned;
 * its declared size is put in `over` instead. */
export interface MemberCap { names: ReadonlySet<string>; max: number; over: Map<string, number> }

/** A central record, read before anything is inflated: `local` is where its local header starts, `start` and `end`
 * where its data does. */
interface Member { name: string; method: number; size: number; local: number; start: number; end: number }

/** Input fed to the inflater at a time. Deflate expands at most about 1,032 times, so one push gives at most about
 * 16 MB past the declared size before the stream is stopped. */
const INFLATE_STEP = 16384;

/** A deflate stream inflated into at most `size` bytes: one that expands past its declared size is refused (onError)
 * as soon as it does, without decoding the rest. One that ends short gives the bytes it holds. */
function inflateBounded(data: Uint8Array, size: number, onError: () => ReadError): Uint8Array {
  const out = new Uint8Array(size);
  let written = 0;
  const inflater = new Inflate((chunk) => {
    if (written + chunk.length > size) throw onError();
    out.set(chunk, written);
    written += chunk.length;
  });
  if (data.length === 0) inflater.push(data, true);
  for (let at = 0; at < data.length; at += INFLATE_STEP) inflater.push(data.subarray(at, at + INFLATE_STEP), at + INFLATE_STEP >= data.length);
  return written === size ? out : out.slice(0, written);
}

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

const badZip = (): ReadError => new ReadError("bad-zip", "The file is not a readable CHARX (zip) archive.");
