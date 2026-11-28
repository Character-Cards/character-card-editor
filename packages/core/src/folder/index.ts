import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { isIdLike, isObject, MAX_DEPTH, own, textTooDeep, type Json, type JsonObject } from "../json.ts";
import type { Binaries } from "../model.ts";
import { pointer } from "../patch.ts";
import { assetPathKey, bytesView, FOLDER_CLASH, folderClashes, unsafeAssetPath, unsafeEmbeddedUri } from "../asset-path.ts";
import { assetEntries, NameMap, NameSet } from "../name-map.ts";

/** A card folder (phase 5 §2): relative POSIX paths (no leading "/", no "..") to file contents. Any map; unpackCard
 * gives a NameMap (name-map.ts), where a long path costs its length (phase 19). */
export type FolderFiles = ReadonlyMap<string, Uint8Array>;
export type FolderContainer = "json" | "png" | "charx";
export interface FolderMeta { container: FolderContainer; source?: { fileName: string; sha256: string } }
export type FolderProblemCode =
  | "bad-meta" | "stray-file" | "missing-file" | "bad-marker" | "not-json" | "not-utf8"
  | "entry-not-in-order" | "order-without-entry" | "duplicate-id" | "entry-id-mismatch";
/** `path` is the folder file at fault (pack) or a JSON Pointer / binary key into the card (unpack). */
export interface FolderProblem { path: string; code: FolderProblemCode; message: string }

/** Every problem of a folder (pack) or of a card that can't be written as one (unpack). */
export class FolderError extends Error {
  readonly problems: FolderProblem[];
  constructor(problems: FolderProblem[]) {
    super(problems.map((p) => `${p.path}: ${p.message}`).join("\n"));
    this.name = "FolderError";
    this.problems = problems;
  }
}

export const FOLDER_META = "ccedit-folder.json";
const FORMAT = 1;
const KINDS = ["card", "lorebook"] as const;
const CONTAINERS: readonly string[] = ["json", "png", "charx"];
const MARK = "$file";
const PROSE: readonly string[] = [
  "description", "personality", "scenario", "first_mes", "mes_example", "system_prompt",
  "post_history_instructions", "creator_notes", "appearance",
];
const GREETINGS: Record<string, string> = { alternate_greetings: "greetings/alternate", group_only_greetings: "greetings/group" };
const CARD_FILE = "card.json";
const CARD_BOOK = "lorebook/book.json";
const BOOK_FILE = "book.json";
const PICTURE = "picture.png";
const ASSETS = "assets/";
const EMBEDDED = "embeded://";
const LEGACY = "__asset:";
const LEGACY_DIR = "__asset/";

const encoder = new TextEncoder();
/** fatal: a text file that isn't UTF-8 is refused; ignoreBOM: a leading U+FEFF is part of the string. */
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const textFile = (s: string): Uint8Array => encoder.encode(`${s}\n`);
const jsonFile = (v: Json): Uint8Array => encoder.encode(`${JSON.stringify(v, null, 2)}\n`);
const marker = (path: string): JsonObject => ({ [MARK]: path });
/** A string a text file can hold exactly: well-formed UTF-16 (no lone surrogate). Others stay inside the JSON. */
const asText = (v: Json | undefined): v is string => typeof v === "string" && v.isWellFormed();
const isMarkerLike = (v: Json): boolean => isObject(v) && Object.hasOwn(v, MARK);

const PLAIN = /^[A-Za-z0-9_-]{1,64}$/;
/**
 * §2's folder names for the entries of one book: an entry's id when it is a plain name that no other id of the book
 * equals ignoring case, else `e-` and the first 16 hex digits of sha256(id) — so "A" and "a" don't share a folder on a
 * case-insensitive file system.
 */
function entryFolders(ids: Iterable<string | number>): (id: string | number) => string {
  const spellings = new Map<string, Set<string>>();
  for (const id of ids) {
    const text = String(id);
    if (!PLAIN.test(text)) continue;
    const lower = text.toLowerCase();
    spellings.set(lower, (spellings.get(lower) ?? new Set()).add(text));
  }
  return (id) => {
    const text = String(id);
    return PLAIN.test(text) && spellings.get(text.toLowerCase())?.size === 1 ? text : `e-${bytesToHex(sha256(encoder.encode(text))).slice(0, 16)}`;
  };
}

/** A path segment starting with "." (`.git`, `.DS_Store`, editor swap files): never written, never read. */
const hidden = (p: string): boolean => p.split("/").some((s) => s.startsWith("."));

const CONTROL = /[\u0000-\u001f\u007f]/;
/** A relative POSIX path with no empty segment, no segment starting with "." (so no "." or "..") and no backslash. */
const safeRelative = (p: string): boolean =>
  p !== "" && !p.includes("\\") && !CONTROL.test(p) && !hidden(p) && p.split("/").every((s) => s !== "");
/** The keys ccedit-folder.json and its source may have (phase 8 §4.1: any other is bad-meta). `assets` is the order
 * unpack wrote the binaries in (folder paths), so pack gives them back in that order and CHARX bytes are stable. */
const META_KEYS: readonly string[] = ["format", "kind", "container", "source", "assets"];
const SOURCE_KEYS: readonly string[] = ["fileName", "sha256"];
/** Files a text marker may not stand for: the folder's own files, the picture and the assets (phase 8 §4.1). */
const notText = (path: string): boolean => [PICTURE, CARD_FILE, BOOK_FILE, FOLDER_META].includes(path) || path.startsWith(ASSETS);

/** What a file system that ignores case and Unicode normalization (macOS, Windows) takes for the path's name. */
const sameName = (p: string): string => p.normalize("NFC").toLowerCase().normalize("NFC");

/** The paths whose name (sameName) is the name of a folder of another path: `a` of `A/b.png`. The names are sorted once
 * with `/` lowest, so the paths under a folder come right after it, and each is compared with the next: the cost is
 * a sort, not a string for each folder of each path, which a path of many segments made its length squared. */
function folderNames(paths: readonly string[]): NameSet {
  // `/` becomes "\u0000\u0001" and a NUL "\u0000\u0002": an injective form in which a folder's separator sorts lowest.
  const keys = paths.map((p) => sameName(p).replaceAll("\u0000", "\u0000\u0002").replaceAll("/", "\u0000\u0001"));
  const order = keys.map((_, i) => i).sort((x, y) => (keys[x]! < keys[y]! ? -1 : keys[x]! > keys[y]! ? 1 : 0));
  const out = new NameSet();
  for (let s = 0; s < order.length; ) {
    const k = keys[order[s]!]!;
    let e = s;
    while (e < order.length && keys[order[e]!] === k) e++;
    if (e < order.length && keys[order[e]!]!.startsWith(`${k}\u0000\u0001`)) for (let j = s; j < e; j++) out.add(paths[order[j]!]!);
    s = e;
  }
  return out;
}

/** `obj` with `key` renamed to `as` and given `value`, every other key in place (own(): `__proto__` safe). */
function replaceKey(obj: JsonObject, key: string, as: string, value: Json): JsonObject {
  const out: JsonObject = {};
  for (const [k, v] of Object.entries(obj)) own(out, k === key ? as : k, k === key ? value : v);
  return out;
}

/** Folder path of a binary key: `embeded://p` → `assets/p`, `__asset:p` → `assets/__asset/p`. A key that a card uri
 * names (`named`) is held to the uri's rule, which refuses a `%` and a `#` too, as every writer refuses that card; any
 * other key is a file name, held to the asset path rule only, as the CHARX writer holds it (packages/CHOICES.md,
 * "CHARX, asset paths"). */
function assetPath(key: string, named: NameSet): string | undefined {
  if (key.startsWith(EMBEDDED)) {
    const rel = key.slice(EMBEDDED.length);
    const safe = named.has(key) ? unsafeEmbeddedUri(key) === null : unsafeAssetPath(rel) === null;
    return safeRelative(rel) && safe && !rel.startsWith(LEGACY_DIR) ? ASSETS + rel : undefined;
  }
  if (key.startsWith(LEGACY)) {
    const rel = key.slice(LEGACY.length);
    return safeRelative(rel) && unsafeAssetPath(rel) === null ? ASSETS + LEGACY_DIR + rel : undefined;
  }
  return undefined;
}

/** Binary key of a file under assets/ (the inverse of assetPath). */
const assetKey = (path: string): string => {
  const rel = path.slice(ASSETS.length);
  return rel.startsWith(LEGACY_DIR) ? LEGACY + rel.slice(LEGACY_DIR.length) : EMBEDDED + rel;
};

/** Embedded asset URIs (`embeded://…`) of a card's `data.assets`, with their pointers. */
function embeddedUris(doc: JsonObject): { uri: string; at: string }[] {
  const data = doc.data;
  if (!isObject(data) || !Array.isArray(data.assets)) return [];
  return data.assets.flatMap((a, i) =>
    isObject(a) && typeof a.uri === "string" && a.uri.startsWith(EMBEDDED) ? [{ uri: a.uri, at: pointer("data", "assets", i, "uri") }] : []);
}

/**
 * A V4 card or lorebook and its binaries as a folder (§2). Throws FolderError when the document can't be written as
 * one exactly: an object with a "$file" key, a lorebook with its own "order" key, an entry without a string or
 * whole-number id, two entries in one folder, an asset key that isn't a safe path, an embedded asset with no file.
 */
export function unpackCard(doc: JsonObject, kind: "card" | "lorebook", binaries: Binaries, meta: FolderMeta): NameMap<Uint8Array> {
  const problems: FolderProblem[] = [];
  const files = new NameMap<Uint8Array>();
  const problem = (path: string, code: FolderProblemCode, message: string): void => void problems.push({ path, code, message });

  const findMarkers = (v: Json, at: string): void => {
    if (Array.isArray(v)) v.forEach((x, i) => findMarkers(x, at + pointer(i)));
    else if (isObject(v)) {
      if (Object.hasOwn(v, MARK)) problem(at, "bad-marker", `An object with a "${MARK}" key would read as a file marker in a folder.`);
      for (const [k, x] of Object.entries(v)) findMarkers(x, at + pointer(k));
    }
  };
  findMarkers(doc, "");

  /** The book with "entries" replaced in place by "order", each entry written to `<dir>entries/<folder>/`. */
  const splitBook = (book: JsonObject, dir: string, at: string): JsonObject => {
    const entries = book.entries as Json[];
    const ids: Json[] = [];
    const seenIds = new Set<string>();
    const seenFolders = new Set<string>();
    const entryFolder = entryFolders(entries.flatMap((e) => (isObject(e) && isIdLike(e.id) ? [e.id] : [])));
    entries.forEach((entry, i) => {
      const where = at + pointer("entries", i);
      if (!isObject(entry) || !isIdLike(entry.id)) {
        problem(where, "entry-id-mismatch", "The entry has no string or whole-number id, so it has no folder name.");
        return;
      }
      const id = entry.id;
      const folder = entryFolder(id);
      if (seenIds.has(JSON.stringify(id)) || seenFolders.has(folder.toLowerCase())) {
        problem(where, "duplicate-id", `Another entry already has the id ${JSON.stringify(id)} or the folder entries/${folder}/.`);
        return;
      }
      seenIds.add(JSON.stringify(id));
      seenFolders.add(folder.toLowerCase());
      ids.push(id);
      const base = `${dir}entries/${folder}/`;
      let out = entry;
      if (asText(entry.content)) {
        files.set(`${base}content.md`, textFile(entry.content));
        out = replaceKey(entry, "content", "content", marker("content.md"));
      }
      files.set(`${base}entry.json`, jsonFile(out));
    });
    return replaceKey(book, "entries", "order", ids);
  };
  const splittable = (book: Json | undefined): book is JsonObject => isObject(book) && Array.isArray(book.entries);
  /** A folder uses a book's "order" key for the entry order, split or not, so a book can't have its own. */
  const checkOrder = (book: Json | undefined, at: string): void => {
    if (isObject(book) && Object.hasOwn(book, "order")) problem(at + pointer("order"), "bad-marker", 'The lorebook has its own "order" key; a folder uses that key for the entry order.');
  };

  const metaJson: JsonObject = { format: FORMAT, kind, container: meta.container };
  if (meta.source) metaJson.source = { fileName: meta.source.fileName, sha256: meta.source.sha256 };
  // The binary keys a card uri names.
  // Names from the card are kept in NameSets and NameMaps (name-map.ts), where a long one costs its length, and so
  // are the folder's files (a NameMap, phase 19).
  const named = new NameSet(kind === "card" ? embeddedUris(doc).map((u) => u.uri) : []);
  // The binaries, read once in order (assetEntries); a key that is no string is refused below.
  const binaryList = assetEntries(binaries.assets);
  const fileKeys = new NameSet(binaryList.flatMap(([key]) => (typeof key === "string" ? [key] : [])));
  const order = binaryList.flatMap(([key]) => (typeof key === "string" ? assetPath(key, named) ?? [] : []));
  if (order.length) metaJson.assets = order;
  files.set(FOLDER_META, jsonFile(metaJson));

  if (kind === "lorebook") {
    const data = doc.data;
    checkOrder(data, "/data");
    files.set(BOOK_FILE, jsonFile(splittable(data) ? replaceKey(doc, "data", "data", splitBook(data, "", "/data")) : doc));
  } else {
    let card = doc;
    const data = doc.data;
    if (isObject(data)) {
      const out: JsonObject = {};
      for (const [k, v] of Object.entries(data)) {
        if (k === "character_book") checkOrder(v, "/data/character_book");
        if (PROSE.includes(k) && asText(v)) {
          const path = `text/${k}.md`;
          files.set(path, textFile(v));
          own(out, k, marker(path));
        } else if (Object.hasOwn(GREETINGS, k) && Array.isArray(v)) {
          own(out, k, v.map((g, i) => {
            if (!asText(g)) return g;
            const path = `${GREETINGS[k]}/${String(i + 1).padStart(3, "0")}.md`;
            files.set(path, textFile(g));
            return marker(path);
          }));
        } else if (k === "character_book" && splittable(v)) {
          files.set(CARD_BOOK, jsonFile(splitBook(v, "lorebook/", "/data/character_book")));
          own(out, k, marker(CARD_BOOK));
        } else own(out, k, v);
      }
      card = replaceKey(doc, "data", "data", out);
    }
    files.set(CARD_FILE, jsonFile(card));
    for (const { uri, at } of embeddedUris(doc)) {
      if (!fileKeys.has(uri)) problem(at, "missing-file", `The card has no file for its asset ${uri}, so a folder can't hold it.`);
    }
  }

  if (binaries.image && kind === "lorebook") problem("image", "bad-marker", "A lorebook has no picture, so a lorebook folder can't hold one (pack would not accept it).");
  else if (binaries.image) {
    const picture = bytesView(binaries.image);
    if (picture === undefined) problem("image", "bad-marker", "The picture is not bytes, and a folder holds only bytes.");
    else files.set(PICTURE, picture);
  }
  const assetKeys = new NameMap<string>();
  const cardFiles = ["card_v4.json", "card.json"];
  const asked: { key: string; path: string }[] = [];
  for (const [key, given] of binaryList) {
    if (typeof key !== "string") {
      problem(typeof key, "bad-marker", `A binary's key is ${key === null ? "null" : `a ${typeof key}`}, not a URI (embeded://… or __asset:…).`);
      continue;
    }
    // Bytes in every form the readers take (packages/CHOICES.md, "Byte inputs"), as the bytes they cover.
    const bytes = bytesView(given);
    if (bytes === undefined) {
      problem(key, "bad-marker", `The binary ${key} is not a typed array, DataView or ArrayBuffer, and a folder holds only bytes (an asset is {path, bytes}).`);
      continue;
    }
    const path = assetPath(key, named);
    if (path === undefined) problem(key, "bad-marker", `The binary ${key} has no safe path under assets/ (embeded://… or __asset:…, no empty segment, none starting with ".", and one the asset path rule accepts).`);
    else {
      const same = assetKeys.get(assetPathKey(path));
      // The generic check below already reports a pair that differs only in case or normalization (sameName).
      if (same !== undefined && sameName(assetPath(same, named) ?? "") !== sameName(path)) problem(key, "bad-marker", `The binaries ${same} and ${key} are one file once case and Unicode normalization are ignored.`);
      else {
        assetKeys.set(assetPathKey(path), key);
        asked.push({ key, path: path.slice(ASSETS.length) });
      }
      files.set(path, bytes);
    }
  }
  // Case-insensitive file systems: no two paths, and no file and folder, may be equal ignoring case.
  const lower = sameName;
  const dirs = folderNames([...files.keys()]);
  const seenPaths = new NameMap<string>();
  for (const path of files.keys()) {
    const earlier = seenPaths.get(lower(path));
    if (earlier !== undefined) problem(path, "bad-marker", `${path} and ${earlier} are one file on a file system that ignores case or Unicode normalization.`);
    else seenPaths.set(lower(path), path);
    if (dirs.has(path)) problem(path, "bad-marker", `${path} would be both a file and a folder.`);
  }
  // The check above sees a file that is a folder when plain case folding does; the asset path key (full Unicode
  // mappings) sees more. Each clash it finds is named, once: not when that same path is already reported.
  const marks = folderClashes([...cardFiles, ...asked.map((a) => a.path)]);
  const reported = new NameSet(problems.map((p) => p.path));
  asked.forEach(({ key, path }, i) => {
    if (!marks[cardFiles.length + i] || reported.has(key) || reported.has(ASSETS + path)) return;
    problem(key, "bad-marker", `The binary ${key} ${FOLDER_CLASH} (an asset path and one of its folders), so the card can't be written as a CHARX.`);
  });

  if (problems.length) throw new FolderError(problems);
  return files;
}

type Place = "text" | "book";
/** Where card.json may hold a marker: the prose fields, each greeting, and the lorebook (§2). */
const cardPlace = (at: string): Place | undefined => {
  const m = /^\/data\/([^/]+)(?:\/(\d+))?$/.exec(at);
  if (!m) return undefined;
  const [, key = "", index] = m;
  if (index === undefined) return PROSE.includes(key) ? "text" : key === "character_book" ? "book" : undefined;
  return Object.hasOwn(GREETINGS, key) ? "text" : undefined;
};
const entryPlace = (at: string): Place | undefined => (at === "/content" ? "text" : undefined);
const nowhere = (): Place | undefined => undefined;

/** The marker's path when it is exactly {"$file": "<safe relative path>"}. */
function markerTarget(v: JsonObject): string | undefined {
  const keys = Object.keys(v);
  const target = v[MARK];
  return keys.length === 1 && typeof target === "string" && safeRelative(target) ? target : undefined;
}

/**
 * The card or lorebook a folder holds (§2). Checks the whole folder first and throws one FolderError listing every
 * problem; nothing is returned when any exists.
 */
export function packFolder(input: FolderFiles): { doc: JsonObject; kind: "card" | "lorebook"; binaries: Binaries; meta: FolderMeta } {
  const problems: FolderProblem[] = [];
  // Paths are kept in NameSets and NameMaps (name-map.ts), where a long one costs its length.
  const used = new NameSet();
  const problem = (path: string, code: FolderProblemCode, message: string): void => void problems.push({ path, code, message });
  /** Dot entries (`.git/`, `.DS_Store`, swap files) are not part of the card: ignored, not read. */
  const files = new NameMap<Uint8Array>([...input].filter(([path]) => !hidden(path)));
  // A name no folder path may have (a file system allows it): reported, and the file is not read.
  for (const path of [...files.keys()].sort()) {
    if (!CONTROL.test(path)) continue;
    problem(path, "bad-marker", `${JSON.stringify(path)} has a control character in its name; a folder path may not.`);
    files.delete(path);
  }
  const byLowerCase = new NameMap<string>();
  for (const path of [...files.keys()].sort()) {
    const earlier = byLowerCase.get(sameName(path));
    if (earlier === undefined) byLowerCase.set(sameName(path), path);
    else {
      const entryFile = /(?:^|\/)entries\/[^/]+\//.test(path);
      problem(path, entryFile ? "duplicate-id" : "stray-file", `${path} and ${earlier} are one file on a file system that ignores case or Unicode normalization.`);
    }
  }

  const decode = (path: string, bytes: Uint8Array, code: FolderProblemCode = "not-utf8"): string | undefined => {
    try {
      return decoder.decode(bytes);
    } catch {
      problem(path, code, `${path} is not UTF-8 text.`);
      return undefined;
    }
  };
  const readText = (path: string, from: string): string | undefined => {
    used.add(path);
    const bytes = files.get(path);
    if (!bytes) return void problem(from, "missing-file", `${from} points to ${path}, which is missing.`);
    const text = decode(path, bytes);
    return text?.endsWith("\n") ? text.slice(0, -1) : text;
  };
  /** A JSON file's value; every failure is reported with `code` when given (ccedit-folder.json: bad-meta). */
  const readJson = (path: string, from: string, code?: FolderProblemCode): Json | undefined => {
    used.add(path);
    const bytes = files.get(path);
    if (!bytes) return void problem(code ? path : from, code ?? "missing-file", from === path ? `${path} is missing.` : `${from} points to ${path}, which is missing.`);
    const text = decode(path, bytes, code);
    if (text === undefined) return undefined;
    // The depth on the text, before it is parsed, as a card file's (json.ts textTooDeep).
    if (textTooDeep(text)) return void problem(path, code ?? "not-json", `${path} is nested deeper than ${MAX_DEPTH} levels.`);
    try {
      return JSON.parse(text) as Json;
    } catch {
      return void problem(path, code ?? "not-json", `${path} is not valid JSON.`);
    }
  };

  /** `v` with each marker at a place `place` allows replaced by its file; markers elsewhere are problems. */
  const resolve = (v: Json, at: string, file: string, dir: string, place: (at: string) => Place | undefined): Json => {
    if (Array.isArray(v)) return v.map((x, i) => resolve(x, at + pointer(i), file, dir, place));
    if (!isObject(v)) return v;
    if (Object.hasOwn(v, MARK)) {
      const kind = place(at);
      if (!kind) {
        problem(file, "bad-marker", `${at}: a {"${MARK}"} marker can stand only for a prose field, a greeting, an entry's content or the card's lorebook.`);
        return v;
      }
      const target = markerTarget(v);
      if (target === undefined) {
        problem(file, "bad-marker", `${at}: a marker is {"${MARK}": "<relative path>"} with no other key and no empty, "." or ".." segment.`);
        return v;
      }
      if (kind === "text" && notText(dir + target)) {
        problem(file, "bad-marker", `${at}: a text marker may not point at ${dir + target} (the picture, an asset or one of the folder's own files).`);
        return v;
      }
      return kind === "text" ? (readText(dir + target, file) ?? "") : (readBook(dir + target, "card", file) ?? {});
    }
    const out: JsonObject = {};
    for (const [k, x] of Object.entries(v)) own(out, k, resolve(x, at + pointer(k), file, dir, place));
    return out;
  };

  /** The entries `order` lists, read from `<entriesDir><folder>/entry.json`. */
  const readEntries = (entriesDir: string, order: Json | undefined, bookPath: string): Json[] => {
    const read: { entry: JsonObject & { id: string | number }; path: string; folder: string }[] = [];
    for (const path of [...files.keys()].sort()) {
      const m = path.startsWith(entriesDir) ? /^([^/]+)\/entry\.json$/.exec(path.slice(entriesDir.length)) : null;
      if (!m) continue;
      const folder = m[1]!;
      const value = readJson(path, path);
      if (value === undefined) continue;
      const entry = resolve(value, "", path, `${entriesDir}${folder}/`, entryPlace);
      if (!isObject(entry) || !isIdLike(entry.id)) {
        problem(path, "entry-id-mismatch", 'entry.json needs an "id" that is a string or a whole number.');
        continue;
      }
      read.push({ entry: entry as JsonObject & { id: string | number }, path, folder });
    }
    const entryFolder = entryFolders(read.map((r) => r.entry.id));
    const found = new NameMap<{ entry: JsonObject; path: string }>();
    for (const { entry, path, folder } of read) {
      const want = entryFolder(entry.id);
      if (want !== folder) problem(path, "entry-id-mismatch", `The id ${JSON.stringify(entry.id)} belongs in the folder ${want}, not ${folder}.`);
      const key = JSON.stringify(entry.id);
      const earlier = found.get(key);
      if (earlier) problem(path, "duplicate-id", `${earlier.path} already has the id ${key}.`);
      else found.set(key, { entry, path });
    }
    if (!Array.isArray(order)) {
      problem(bookPath, "bad-marker", '"order" must be an array of entry ids.');
      return [];
    }
    const listed = new NameSet();
    const entries: Json[] = [];
    for (const id of order) {
      const key = JSON.stringify(id);
      if (listed.has(key)) {
        problem(bookPath, "duplicate-id", `"order" lists ${key} more than once.`);
        continue;
      }
      listed.add(key);
      const hit = isIdLike(id) ? found.get(key) : undefined;
      if (hit) entries.push(hit.entry);
      else problem(bookPath, "order-without-entry", `"order" lists ${key}, but no entry folder has that id.`);
    }
    for (const [key, { path }] of found) {
      if (!listed.has(key)) problem(path, "entry-not-in-order", `The entry ${key} is not listed in ${bookPath}'s "order".`);
    }
    return entries;
  };

  /** A lorebook file: the book (card) or the lorebook document (standalone), entries rebuilt when it has "order". */
  function readBook(path: string, kind: "card" | "lorebook", from: string): Json | undefined {
    const value = readJson(path, from);
    if (value === undefined) return undefined;
    const doc = resolve(value, "", path, "", nowhere);
    const book = kind === "card" ? doc : isObject(doc) ? doc.data : undefined;
    if (!isObject(book) || !Object.hasOwn(book, "order")) return doc;
    if (Object.hasOwn(book, "entries")) problem(path, "bad-marker", 'The book has both "order" and "entries"; a folder holds its entries as folders.');
    const dir = path.slice(0, path.lastIndexOf("/") + 1);
    const rebuilt = replaceKey(book, "order", "entries", readEntries(`${dir}entries/`, book.order, path));
    return kind === "card" ? rebuilt : replaceKey(doc as JsonObject, "data", "data", rebuilt);
  }

  // ccedit-folder.json
  let kind: "card" | "lorebook" = files.has(CARD_FILE) ? "card" : "lorebook";
  let meta: FolderMeta = { container: "json" };
  let assetOrder: readonly string[] = [];
  const rawMeta = readJson(FOLDER_META, FOLDER_META, "bad-meta");
  if (rawMeta !== undefined) {
    const m = isObject(rawMeta) ? rawMeta : {};
    const source = m.source;
    const sourceOk = source === undefined
      || (isObject(source) && typeof source.fileName === "string" && typeof source.sha256 === "string" && Object.keys(source).every((k) => SOURCE_KEYS.includes(k)));
    const assetsOk = m.assets === undefined || (Array.isArray(m.assets) && m.assets.every((p) => typeof p === "string"));
    if (m.format !== FORMAT || !KINDS.includes(m.kind as never) || !CONTAINERS.includes(m.container as never) || !sourceOk || !assetsOk
      || !Object.keys(m).every((k) => META_KEYS.includes(k))) {
      problem(FOLDER_META, "bad-meta", `${FOLDER_META} must be {"format": 1, "kind": "card"|"lorebook", "container": "json"|"png"|"charx"} with an optional "source": {"fileName", "sha256"} and "assets" (a list of paths), and no other key.`);
    } else {
      kind = m.kind as "card" | "lorebook";
      meta = { container: m.container as FolderContainer };
      if (isObject(source)) meta.source = { fileName: source.fileName as string, sha256: source.sha256 as string };
      if (Array.isArray(m.assets)) assetOrder = m.assets as string[];
    }
  }

  // The document
  const root = kind === "card" ? resolveCard() : readBook(BOOK_FILE, "lorebook", BOOK_FILE);
  function resolveCard(): Json | undefined {
    const value = readJson(CARD_FILE, CARD_FILE);
    return value === undefined ? undefined : resolve(value, "", CARD_FILE, "", cardPlace);
  }
  const file = kind === "card" ? CARD_FILE : BOOK_FILE;
  if (root !== undefined && !isObject(root)) problem(file, "not-json", `${file} must hold a JSON object.`);
  const doc: JsonObject = isObject(root) ? root : {};

  // Binaries: picture.png and everything under assets/, the assets in the order ccedit-folder.json lists (the order
  // unpack wrote them), then any others in path order.
  const assets = new NameMap<Uint8Array>();
  const binaries: Binaries = { assets };
  const sorted = [...files.keys()].sort();
  const seenListed = new NameSet();
  for (const p of assetOrder) {
    // A listed path with no file (deleted or renamed in the folder) is only left out of the order.
    if (!p.startsWith(ASSETS)) problem(FOLDER_META, "bad-meta", `${FOLDER_META} lists ${JSON.stringify(p)} in "assets", which is not under ${ASSETS}.`);
    else if (seenListed.has(p)) problem(FOLDER_META, "bad-meta", `${FOLDER_META} lists ${JSON.stringify(p)} in "assets" more than once.`);
    seenListed.add(p);
  }
  const listedFirst = new NameSet(assetOrder.filter((p) => p.startsWith(ASSETS) && files.has(p)));
  for (const path of [...listedFirst, ...sorted.filter((p) => !listedFirst.has(p))]) {
    if (path === PICTURE && kind === "card") binaries.image = files.get(path)!; // a lorebook has no picture: stray
    else if (path.startsWith(ASSETS)) assets.set(assetKey(path), files.get(path)!);
    else continue;
    used.add(path);
  }
  if (kind === "card") {
    for (const { uri, at } of embeddedUris(doc)) {
      if (!assets.has(uri)) problem(CARD_FILE, "missing-file", `${at}: the asset ${uri} has no file ${ASSETS}${uri.slice(EMBEDDED.length)}.`);
    }
  }

  for (const path of [...files.keys()].sort()) {
    if (!used.has(path)) problem(path, "stray-file", `Nothing in the folder refers to ${path}.`);
  }
  if (problems.length) throw new FolderError(problems);
  return { doc, kind, binaries, meta };
}

/**
 * sha256 (hex) over the folder: for each path in sorted order (JS string order), its UTF-8 bytes, a 0 byte, its
 * content's length as 8 bytes big-endian, then the content; dot paths are left out, as pack ignores them. Pack's
 * provenance sha256 (§4).
 */
export async function folderDigest(files: FolderFiles): Promise<string> {
  const hash = sha256.create();
  for (const path of [...files.keys()].filter((p) => !hidden(p)).sort()) {
    const bytes = files.get(path)!;
    const length = new Uint8Array(8);
    new DataView(length.buffer).setBigUint64(0, BigInt(bytes.length));
    hash.update(encoder.encode(path)).update(new Uint8Array([0])).update(length).update(bytes);
  }
  return bytesToHex(hash.digest());
}
