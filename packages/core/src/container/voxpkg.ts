import { isObject, own, type Json, type JsonObject } from "../json.ts";
import type { Binaries } from "../model.ts";
import { ReadError } from "../errors.ts";
import { safePath } from "../assets.ts";
import { isPng, readPng } from "./png.ts";
import type { ItemRef } from "./unpack.ts";
import { checkDepth, parseWithinDepth } from "./safe.ts";
import { NameMap, NameSet } from "../name-map.ts";

/** Voxta's packages (phase 7 §2.2, §5): a zip of Characters/<id>/character.json, Books/<id>/book.json (or
 * MemoryBooks/<id>/book.json), Scenarios/<id>/scenario.json, Collections/<id>/collection.json and an optional root
 * package.json. Built from public sources and unverified against real exports. */

const CHARACTER = /^Characters\/([^/]+)\/character\.json$/i;
const BOOK = /^(?:Books|MemoryBooks)\/([^/]+)\/book\.json$/i;
const SCENARIO = /^Scenarios\/[^/]+\/scenario\.json$/i;
const COLLECTION = /^Collections\/[^/]+\/collection\.json$/i;
const THUMBNAIL = /^thumbnail\.([^./]+)$/i;
const decoder = new TextDecoder("utf-8");

/** One item of a package: the JSON its lift step reads, the files that go with it, its id and name, and the
 * member it was read from. */
export interface VoxtaItem {
  json: JsonObject;
  binaries: Binaries;
  item: ItemRef;
  path: string;
}

/** .voxpak (Voxta's current container) and .vxz are refused by name (phase 7 §2.2). */
export function refuseVoxtaName(fileName: string): void {
  const ext = /\.(voxpak|vxz)$/i.exec(fileName)?.[1];
  if (ext) throw new ReadError("unsupported", `Voxta's .${ext.toLowerCase()} format isn't documented; export as .zip from Voxta instead`);
}

function parseMember(files: ReadonlyMap<string, Uint8Array>, path: string): JsonObject {
  let json: unknown;
  try {
    const text = decoder.decode(files.get(path)!);
    // The depth on the text first, as the reference measures it (json.ts textTooDeep).
    json = parseWithinDepth(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch (e) {
    if (e instanceof ReadError) throw e;
    throw new ReadError("bad-json", `The Voxta package's ${path} is not JSON.`);
  }
  if (!isObject(json)) throw new ReadError("bad-json", `The Voxta package's ${path} is not a JSON object.`);
  return checkDepth(json);
}

const files = (map: ReadonlyMap<string, Uint8Array>): string[] => [...map.keys()].filter((p) => !p.endsWith("/"));

/** A zip that holds a Voxta character, or a root package.json of $type "package". A CHARX (a root card.json or
 * card_v4.json) never is. */
export function isVoxtaPackage(members: ReadonlyMap<string, Uint8Array>): boolean {
  if (members.has("card.json") || members.has("card_v4.json")) return false;
  if (files(members).some((p) => CHARACTER.test(p))) return true;
  if (!members.has("package.json")) return false;
  try {
    return parseMember(members, "package.json").$type === "package";
  } catch {
    return false;
  }
}

/** The extension an asset records: the name's last one, lower case, when it is letters and digits; else "bin". */
function extOf(name: string): string {
  const m = /\.([^./]+)$/.exec(name);
  const ext = m ? m[1]!.toLowerCase() : "";
  return /^[a-z0-9]+$/.test(ext) ? ext : "bin";
}

/** Asset URIs given out for one item; a name that sanitises to one already used gets `-2`, `-3`, … (each built
 * from the name itself, with a counter per name, so the work stays linear). */
class Uris {
  /** The card files a CHARX export writes at its root are never an asset's URI. */
  #taken = new NameSet(["embeded://card.json", "embeded://card_v4.json"]);
  #last = new NameMap<number>();
  /** The URIs that came out different from the one their name made, with that wanted one. */
  readonly renamed: { wanted: string; uri: string }[] = [];
  take(path: string): string {
    const wanted = `embeded://${safePath(path) || "asset"}`;
    let uri = wanted;
    if (this.#taken.has(wanted)) {
      const slash = wanted.lastIndexOf("/");
      const dot = wanted.lastIndexOf(".");
      const cut = dot > slash + 1 ? dot : wanted.length;
      let n = this.#last.get(wanted) ?? 1;
      do uri = `${wanted.slice(0, cut)}-${++n}${wanted.slice(cut)}`;
      while (this.#taken.has(uri));
      this.#last.set(wanted, n);
      this.renamed.push({ wanted, uri });
    }
    this.#taken.add(uri);
    return uri;
  }
}

/** What the container hands the Voxta lift steps beside an item's JSON (phase 7 §5): the package, the linked books
 * (with their ids), the scenarios and collections, the card's asset list and the asset names that had to change.
 * It is kept in a WeakMap keyed by the JSON object, never in the JSON, so no file can supply it. A caller that lifts
 * a package member's JSON with `liftJson` directly (not through `voxtaItems`, or on a copy of what it returned) gets
 * no context: the member is then read as a bare character.json or book.json. */
const contexts = new WeakMap<JsonObject, JsonObject>();

/** The container's data for an item's JSON (empty for a bare character.json or book.json). */
export function voxtaContext(json: JsonObject): JsonObject {
  return contexts.get(json) ?? {};
}

/** Attaches container data to a JSON object (what `voxtaItems` does for its items; for tests and tools). */
export function setVoxtaContext(json: JsonObject, context: JsonObject): void {
  contexts.set(json, context);
}

interface Holder {
  extra: JsonObject;
  binaries: Binaries;
  assets: Json[];
  uris: Uris;
}

/** A file kept with an item as an asset: `name` is its path as the package has it, `rel` the path the URI is
 * made from. */
function addAsset(holder: Holder, name: string, rel: string, data: Uint8Array): void {
  const uri = holder.uris.take(rel);
  holder.binaries.assets[uri] = data;
  holder.assets.push({ type: "other", uri, name, ext: extOf(name) });
}

const readablePng = (data: Uint8Array): boolean => {
  if (!isPng(data)) return false;
  try {
    readPng(data);
    return true;
  } catch {
    return false;
  }
};

/**
 * The items of a Voxta package (phase 7 §2.2, §5): per character, json = its character.json and its
 * `voxtaContext` { package?, books (linked, in MemoryBooks order) and bookIds, scenarios, collections (both only on
 * the entry character), assets (the card's asset list: the main icon, then every other file it carries), renamed };
 * binaries = { image?: a PNG
 * thumbnail, assets: { "embeded://Assets/<path>": bytes, … } } (a thumbnail that isn't a PNG is the icon asset
 * "embeded://thumbnail.<ext>"). Per book, json = its book.json and its context { package? }. A member's own
 * "$ccedit_voxta" key is ordinary data. Item ids are the
 * Voxta GUIDs (the folder name when Id isn't text), labels are Name. The entry character (package.json's
 * EntryResource) comes first, then the other characters and then the books, each in archive order. Files that belong
 * to no character (a scenario's thumbnail, say) go with the entry character, or the first book when the package has
 * no character. Throws ReadError when a JSON member can't be read or the package holds no item.
 */
export function voxtaItems(members: ReadonlyMap<string, Uint8Array>): VoxtaItem[] {
  const paths = files(members);
  // Names from the file: kept in a NameSet or NameMap (name-map.ts), where a long one costs its length.
  const used = new NameSet();
  const pkg = members.has("package.json") ? parseMember(members, "package.json") : undefined;
  if (pkg) used.add("package.json");
  const books: { json: JsonObject; path: string; folder: string }[] = [];
  const characters: { json: JsonObject; path: string; folder: string }[] = [];
  const scenarios: Json[] = [];
  const collections: Json[] = [];
  for (const path of paths) {
    const c = CHARACTER.exec(path);
    const b = BOOK.exec(path);
    if (c) characters.push({ json: parseMember(members, path), path, folder: c[1]! });
    else if (b) books.push({ json: parseMember(members, path), path, folder: b[1]! });
    else if (SCENARIO.test(path)) scenarios.push(parseMember(members, path));
    else if (COLLECTION.test(path)) collections.push(parseMember(members, path));
    else continue;
    used.add(path);
  }
  const idOf = (json: JsonObject, folder: string) => (typeof json.Id === "string" && json.Id !== "" ? json.Id : folder);
  if (!characters.length && !books.length) throw new ReadError("no-card", "The Voxta package holds no character and no memory book.");

  /** A character's MemoryBooks name books by Id; when two books share one, the first is linked. */
  const byId = new NameMap<JsonObject>();
  for (const b of books) {
    const id = idOf(b.json, b.folder);
    if (!byId.has(id)) byId.set(id, b.json);
  }
  const entryId = isObject(pkg?.EntryResource) ? pkg.EntryResource.Id : undefined;
  const entryAt = characters.findIndex((c) => idOf(c.json, c.folder) === entryId);
  if (entryAt > 0) characters.unshift(...characters.splice(entryAt, 1));

  const out: (VoxtaItem & { holder: Holder })[] = [];
  const ids = new NameSet();
  /** Item ids are unique within the file: a repeated GUID gets `#2`, `#3`, … */
  const unique = (id: string): string => {
    let n = 1;
    let candidate = id;
    while (ids.has(candidate)) candidate = `${id}#${++n}`;
    ids.add(candidate);
    return candidate;
  };
  const labelOf = (json: JsonObject, id: string) => (typeof json.Name === "string" && json.Name.trim() !== "" ? json.Name : id);

  for (const [i, c] of characters.entries()) {
    const holder: Holder = { extra: {}, binaries: { assets: {} }, assets: [], uris: new Uris() };
    const prefix = c.path.slice(0, c.path.length - "character.json".length);
    const mine = paths.filter((p) => p !== c.path && p.startsWith(prefix) && !used.has(p));
    const thumbs = mine.filter((p) => THUMBNAIL.test(p.slice(prefix.length)));
    const thumb = thumbs.find((p) => readablePng(members.get(p)!)) ?? thumbs[0];
    if (thumb !== undefined) {
      used.add(thumb);
      const data = members.get(thumb)!;
      if (readablePng(data)) {
        holder.binaries.image = data;
        holder.assets.push({ type: "icon", uri: "ccdefault:", name: "main", ext: "png" });
      } else {
        const ext = extOf(thumb);
        const uri = holder.uris.take(`thumbnail.${ext}`);
        holder.binaries.assets[uri] = data;
        holder.assets.push({ type: "icon", uri, name: "main", ext });
      }
    }
    for (const p of mine) {
      if (used.has(p)) continue;
      used.add(p);
      addAsset(holder, p.slice(prefix.length), p.slice(prefix.length), members.get(p)!);
    }
    const linked = Array.isArray(c.json.MemoryBooks) ? c.json.MemoryBooks : [];
    const linkedBooks: JsonObject[] = [];
    const linkedIds: string[] = [];
    for (const id of linked) {
      const book = typeof id === "string" ? byId.get(id) : undefined;
      if (book) {
        linkedBooks.push(book);
        linkedIds.push(id as string);
      }
    }
    holder.extra.books = linkedBooks;
    holder.extra.bookIds = linkedIds;
    if (pkg) holder.extra.package = pkg;
    if (i === 0) {
      holder.extra.scenarios = scenarios;
      holder.extra.collections = collections;
    }
    const id = unique(idOf(c.json, c.folder));
    out.push({ json: c.json, binaries: holder.binaries, item: { id, label: labelOf(c.json, id) }, path: c.path, holder });
  }
  for (const b of books) {
    const holder: Holder = { extra: {}, binaries: { assets: {} }, assets: [], uris: new Uris() };
    if (pkg) holder.extra.package = pkg;
    if (!characters.length && out.length === 0) {
      holder.extra.scenarios = scenarios;
      holder.extra.collections = collections;
    }
    const id = unique(idOf(b.json, b.folder));
    out.push({ json: b.json, binaries: holder.binaries, item: { id, label: labelOf(b.json, id) }, path: b.path, holder });
  }

  // Everything else in the package travels with the first item.
  const first = out[0]!.holder;
  for (const p of paths) if (!used.has(p)) addAsset(first, p, p, members.get(p)!);

  return out.map(({ holder, json, ...rest }) => {
    if (holder.assets.length) holder.extra.assets = holder.assets;
    if (holder.uris.renamed.length) holder.extra.renamed = holder.uris.renamed;
    const copy: JsonObject = {};
    for (const [k, v] of Object.entries(json)) own(copy, k, v);
    contexts.set(copy, holder.extra);
    return { ...rest, json: copy };
  });
}
