import { clone, deepEqual, isObject, own, type Json, type JsonObject } from "../json.ts";
import type { Binaries } from "../model.ts";
import { pointer } from "../patch.ts";
import { keepOriginal, type Recorder } from "../recorder.ts";
import { languageTag } from "../text.ts";
import { assetFolder } from "../assets.ts";
import { tidyHolder } from "./namespace.ts";
import { truthy } from "./world-info.ts";
import { checkEntryCount } from "../container/safe.ts";

/**
 * Agnai's own files (phase 7 §3). A native character is read as the reference's app reader reads it
 * (character-card-specs references/app-readers.md, "Agnai character", AGNAI steps 1–12): the V3 card Agnai's Tavern
 * export makes, by agnai common/characters.ts exportCharacter and formatCharacter and common/memory.ts
 * nativeToCharacterBook. A value the steps drop is kept in extensions.ccedit.original (keyed by its pointer in the
 * Agnai file; a book's and an entry's relative to the book or entry) with a loss change. With ccedit's extras on, the
 * card also takes Agnai's appearance, culture and data: avatar where V4 has a field for them.
 */

const NOT_LOADED = "[Character not fully loaded]";
/** AGNAI step 12: the character fields the steps read, and the bookkeeping ones that are not reported. */
const READ = new Set([
  "kind", "name", "persona", "greeting", "scenario", "sampleChat", "description", "systemPrompt",
  "postHistoryInstructions", "creator", "characterVersion", "alternateGreetings", "tags", "characterBook",
  "extensions", "insert", "voice", "appearance", "json", "sprite",
]);
const BOOKKEEPING = new Set(["_id", "userId", "createdAt", "updatedAt", "deletedAt", "avatar", "folder", "favorite"]);
/** AGNAI step 7: the memory book's fields read, and its bookkeeping ones. */
const BOOK_READ = new Set(["name", "description", "entries", "extensions", "scanDepth", "tokenBudget", "recursiveScanning"]);
const BOOK_BOOKKEEPING = new Set(["kind", "_id", "userId"]);
/** AGNAI step 8: the memory entry fields read. */
const ENTRY_READ = new Set([
  "keywords", "entry", "weight", "enabled", "name", "comment", "priority", "id", "selective", "constant", "secondaryKeys", "position",
]);

const TEXTGEN_FIELDS: Readonly<Record<string, string>> = {
  char_name: "name", char_greeting: "first_mes", world_scenario: "scenario", char_persona: "description", example_dialogue: "mes_example",
};

const PICTURE_EXTS = new Set(["png", "jpg", "webp", "avif", "gif"]);
const DATA_URI = /^data:([^;,]*)((?:;[^;,]*)*);base64,(.*)$/is;

const present = (v: Json | undefined): v is Json => v !== undefined && v !== null;
const REF = (n: number) => `references/app-readers.md, AGNAI step ${n}`;

/** Drops values from one holder (the card's data, a book or an entry, at V4 pointer `at` and at `src` in the Agnai
 * file): each kept in its extensions.ccedit.original under `key`, and reported there. Each is also one of the
 * reference's losses, at its pointer into the file, counted under the loss budget as the reference's app reader counts
 * it (the report of an app's file lists no spec losses, so it only counts). */
function dropper(holder: JsonObject, at: string, src: string, rec: Recorder, step: string, what: string) {
  return (n: number, key: string, v: Json, why: string) => {
    rec.specLoss(`${src}${key}`, "dropped", `AGNAI step ${n}`);
    keepOriginal(holder, key, clone(v));
    rec.add({ step, kind: "loss", path: `${at}${pointer("extensions", "ccedit", "original", key)}`, before: v, after: undefined, specRef: REF(n),
      message: `${what} ${why} is left out, as Agnai's export does; it is kept in extensions.ccedit.original.` }, { paired: true });
  };
}

/** AGNAI step 3: the persona as text, following Agnai's formatCharacter. */
export function personaText(name: string, persona: Json | undefined): string {
  if (!isObject(persona) || !truthy(persona.kind)) return NOT_LOADED;
  const attrs = isObject(persona.attributes) ? persona.attributes : {};
  const pairs = Object.entries(attrs).map(([k, v]) => [k, Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []] as const);
  const quote = (s: string) => `"${s}"`;
  switch (persona.kind) {
    case "wpp":
      return [`[character(${quote(name)}) {`, pairs.map(([k, vs]) => `${k}(${vs.map(quote).join(" + ")})`).join("\n"), "}]"].join("\n");
    case "sbf":
      return `[ character: ${quote(name)}; ${pairs.map(([k, vs]) => `${k}: ${vs.map(quote).join(", ")}`).join("; ")} ]`;
    case "boostyle":
      return [name, ...pairs.flatMap(([, vs]) => vs)].join(" + ");
    case "attributes":
      return `Name: ${name}\n${pairs.map(([k, vs]) => `${k}: ${vs.join(", ")}`).join("\n")}`;
    case "text": {
      const t = attrs.text;
      return Array.isArray(t) && typeof t[0] === "string" ? t[0] : "";
    }
    default:
      return "";
  }
}

/** AGNAI step 7: a memory book as nativeToCharacterBook writes it. `at` is the book's V4 pointer. */
function memoryBook(m: JsonObject, rec: Recorder, at: string, step: string, extras: boolean): JsonObject {
  const holder: JsonObject = tidyHolder({ extensions: isObject(m.extensions) ? clone(m.extensions) : {} }, at, "", rec, false, false);
  const src = "/characterBook";
  const drop = dropper(holder, at, src, rec, step, "The memory book's");
  const book: JsonObject = {};
  const typed = (field: string, type: "string" | "number" | "boolean", to: string) => {
    const v = m[field];
    if (typeof v === type) book[to] = v!;
    else if (present(v)) drop(7, pointer(field), v, `${field} (wrong type)`);
  };
  typed("name", "string", "name");
  typed("description", "string", "description");
  if (Array.isArray(m.entries)) {
    const entries: JsonObject[] = [];
    m.entries.forEach((e, i) => {
      if (e === null) return;
      if (!isObject(e)) drop(8, pointer("entries", i), e, `entry ${i} (not an object)`);
      else entries.push(memoryEntry(e, rec, `${at}/entries/${entries.length}`, `${src}/entries/${i}`, step, extras));
    });
    book.entries = entries;
  } else {
    book.entries = [];
    if (present(m.entries)) drop(7, "/entries", m.entries, "entries (not a list)");
  }
  if (!isObject(m.extensions) && present(m.extensions)) drop(7, "/extensions", m.extensions, "extensions (not an object)");
  book.extensions = holder.extensions!;
  typed("scanDepth", "number", "scan_depth");
  typed("tokenBudget", "number", "token_budget");
  typed("recursiveScanning", "boolean", "recursive_scanning");
  for (const k of Object.keys(m)) {
    if (BOOK_READ.has(k) || !present(m[k])) continue;
    if (BOOK_BOOKKEEPING.has(k)) keepOriginal(book, pointer(k), clone(m[k]!));
    else drop(7, pointer(k), m[k]!, `field ${k}`);
  }
  return book;
}

/** AGNAI step 8: one memory entry as nativeToMemoryEntry writes it. `at` is the entry's V4 pointer. */
function memoryEntry(I: JsonObject, rec: Recorder, at: string, src: string, step: string, extras: boolean): JsonObject {
  const e: JsonObject = { extensions: {} };
  const drop = dropper(e, at, src, rec, step, "This memory entry's");
  const strings = (field: string): string[] | undefined => {
    const v = I[field];
    if (!Array.isArray(v)) {
      if (present(v)) drop(8, pointer(field), v, `${field} (not a list)`);
      return undefined;
    }
    return v.flatMap((x, j) => {
      if (typeof x === "string") return [x];
      if (present(x)) drop(8, pointer(field, j), x, `${field} item ${j} (not text)`);
      return [];
    });
  };
  e.keys = strings("keywords") ?? [];
  e.content = typeof I.entry === "string" ? I.entry : "";
  if (typeof I.entry !== "string" && present(I.entry)) drop(8, "/entry", I.entry, "entry (not text)");
  e.enabled = typeof I.enabled === "boolean" ? I.enabled : true;
  if (typeof I.enabled !== "boolean" && present(I.enabled)) drop(8, "/enabled", I.enabled, "enabled (not true or false)");
  e.insertion_order = typeof I.weight === "number" ? I.weight : 0;
  if (typeof I.weight !== "number" && present(I.weight)) drop(8, "/weight", I.weight, "weight (not a number)");
  e.use_regex = false;
  const opt = (field: string, ok: (v: Json) => boolean) => {
    const v = I[field];
    if (v !== undefined && ok(v)) e[field] = v;
    else if (present(v)) drop(8, pointer(field), v, `${field} (wrong type)`);
  };
  opt("name", (v) => typeof v === "string");
  opt("comment", (v) => typeof v === "string");
  opt("priority", (v) => typeof v === "number");
  opt("id", (v) => typeof v === "number" || typeof v === "string");
  opt("selective", (v) => typeof v === "boolean");
  opt("constant", (v) => typeof v === "boolean");
  const secondary = strings("secondaryKeys");
  if (secondary !== undefined) e.secondary_keys = secondary;
  opt("position", (v) => v === "before_char" || v === "after_char");
  for (const k of Object.keys(I)) {
    if (!ENTRY_READ.has(k) && present(I[k])) drop(8, pointer(k), I[k]!, `field ${k}`);
  }
  // ccedit extra: the SillyTavern settings Agnai keeps on an entry also go to its extensions, under the names the
  // Appendix F entry step reads, so the entry reads as it does in a memory book file. The originals and losses above
  // stay, so with extras off the entry is the reference's.
  if (extras) {
    const ext = e.extensions as JsonObject;
    for (const [k, name] of Object.entries(ENTRY_EXTENSION_NAMES)) if (Object.hasOwn(I, k)) own(ext, name, clone(I[k]!));
  }
  return e;
}

/** ccedit extra: Agnai's avatar as a data: picture becomes the main icon (embedded by embedDataAvatar). Agnai's
 * export leaves the avatar out; one that is not made the icon is kept in extensions.ccedit.original. True when made. */
function readAvatar(data: JsonObject, avatar: Json, rec: Recorder): boolean {
  const text = typeof avatar === "string" ? avatar.trim() : "";
  if (text === "") return false;
  const m = DATA_URI.exec(text);
  const info = (message: string) =>
    rec.add({ step: "agnai-character", kind: "info", path: pointer("data", "extensions", "ccedit", "original", "/avatar"), before: undefined, after: undefined, specRef: "phase 7 §3", message });
  if (!m) {
    info(/^data:/i.test(text)
      ? "The character's avatar is written as a non-base64 data: URI, so it isn't the card's icon; it is kept in extensions.ccedit.original."
      : `The character's picture (${text.slice(0, 200)}) was not downloaded (ccedit makes no network requests); its address is kept in extensions.ccedit.original.`);
    return false;
  }
  if (!m[1]!.toLowerCase().startsWith("image/")) {
    info(`The character's avatar isn't a picture (${m[1]!.trim() || "no media type"}), so it isn't the card's icon; it is kept in extensions.ccedit.original.`);
    return false;
  }
  try {
    Uint8Array.fromBase64(m[3]!.replace(/\s+/g, ""));
  } catch {
    info("The character's picture is a data: URI that isn't valid base64, so it isn't the card's icon; it is kept in extensions.ccedit.original.");
    return false;
  }
  const sub = (m[1]!.split("/")[1] ?? "").toLowerCase();
  const ext = sub === "jpeg" ? "jpg" : PICTURE_EXTS.has(sub) ? sub : "unknown";
  data.assets = [{ type: "icon", uri: text, name: "main", ext }];
  return true;
}

/** An Agnai native character as the V3 card the reference's app reader gives (AGNAI steps 2–12). `extras`: ccedit's
 * readings of Agnai fields the export leaves in extensions or out (appearance, culture, a data: avatar). */
export function agnaiCharacterAsV3(c: JsonObject, rec: Recorder, extras = true): JsonObject {
  const rawBook = c.characterBook;
  if (isObject(rawBook) && Array.isArray(rawBook.entries)) checkEntryCount(rawBook.entries.length);
  const step = "agnai-character";
  rec.add({ step, kind: "mechanical", path: "/data", before: undefined, after: undefined, specRef: "references/app-readers.md, AGNAI",
    message: "Read as an Agnai character, as Agnai's Tavern export writes it" });
  // Step 9's first part comes first, so a foreign extensions.ccedit is tidied before any value is kept.
  const data: JsonObject = tidyHolder({ extensions: isObject(c.extensions) ? clone(c.extensions) : {} }, "/data", "", rec, false, false);
  const ext = data.extensions as JsonObject;
  // The card's original map is keyed by pointers into the Agnai file.
  const drop = dropper(data, "/data", "", rec, step, "The character's");
  const str = (field: string, n: number): string => {
    const v = c[field];
    if (typeof v === "string") return v;
    if (present(v)) drop(n, pointer(field), v, `${field} (not text)`);
    return "";
  };
  const strings = (field: string): string[] => {
    const v = c[field];
    if (Array.isArray(v)) {
      return v.flatMap((x, i) => {
        if (typeof x === "string") return [x];
        if (present(x)) drop(6, pointer(field, i), x, `${field} item ${i} (not text)`);
        return [];
      });
    }
    if (present(v)) drop(6, pointer(field), v, `${field} (not a list)`);
    return [];
  };
  // Steps 2 to 6.
  const name = str("name", 2);
  const description = personaText(name, c.persona);
  if (description === NOT_LOADED) {
    rec.add({ step, kind: "info", path: "/data/description", before: undefined, after: undefined, specRef: REF(3),
      message: `The character's persona has no kind, so the description is Agnai's placeholder ${NOT_LOADED}, as its export writes it; the persona is kept in extensions.agnai.persona.` });
  }
  Object.assign(data, {
    name, description, personality: "", scenario: str("scenario", 4), first_mes: str("greeting", 4), mes_example: str("sampleChat", 4),
    creator_notes: str("description", 5), system_prompt: str("systemPrompt", 5), post_history_instructions: str("postHistoryInstructions", 5),
    alternate_greetings: strings("alternateGreetings"), tags: strings("tags"), creator: str("creator", 5), character_version: str("characterVersion", 5),
  });
  // Steps 7 and 8.
  const b = c.characterBook;
  if (truthy(b)) {
    if (isObject(b)) data.character_book = memoryBook(b, rec, "/data/character_book", step, extras);
    else drop(7, "/characterBook", b!, "characterBook (not an object)");
  } else if (present(b)) drop(7, "/characterBook", b, "characterBook (not an object)");
  // Step 9.
  if (!isObject(c.extensions) && present(c.extensions)) drop(9, "/extensions", c.extensions, "extensions (not an object)");
  const ownDepth = { had: Object.hasOwn(ext, "depth_prompt"), old: ext.depth_prompt };
  const ownAgnai = { had: Object.hasOwn(ext, "agnai"), old: ext.agnai };
  if (Object.hasOwn(c, "insert")) own(ext, "depth_prompt", clone(c.insert!));
  else delete ext.depth_prompt;
  const agnai: JsonObject = {};
  for (const k of ["voice", "persona", "appearance", "json", "sprite"]) if (Object.hasOwn(c, k)) own(agnai, k, clone(c[k]!));
  ext.agnai = agnai;
  if (ownDepth.had && !(Object.hasOwn(ext, "depth_prompt") && deepEqual(ownDepth.old!, ext.depth_prompt!))) {
    drop(9, "/extensions/depth_prompt", ownDepth.old!, "own extensions.depth_prompt (replaced by its insert)");
  }
  if (ownAgnai.had && !deepEqual(ownAgnai.old!, agnai)) drop(9, "/extensions/agnai", ownAgnai.old!, "own extensions.agnai (replaced by Agnai's fields)");
  // Steps 10 and 11: Appendix D's V3 card. The six V1 fields Agnai backfills at the top level are left off: they
  // repeat data's values, and V4 drops them.
  data.group_only_greetings = [];
  // ccedit extras: the fields V4 has a home for. A data: avatar that became the icon is not kept twice.
  let iconMade = false;
  if (extras) {
    if (typeof c.appearance === "string" && c.appearance !== "") data.appearance = c.appearance;
    if (typeof c.culture === "string") {
      const tag = languageTag(c.culture);
      if (tag) data.language = tag;
    }
    if (present(c.avatar)) iconMade = readAvatar(data, c.avatar, rec);
  }
  // Step 12.
  const bookkeeping: string[] = [];
  for (const k of Object.keys(c)) {
    if (READ.has(k) || !present(c[k]) || (k === "avatar" && iconMade)) continue;
    if (BOOKKEEPING.has(k)) {
      keepOriginal(data, pointer(k), clone(c[k]!));
      bookkeeping.push(k);
    } else drop(12, pointer(k), c[k]!, `field ${k}`);
  }
  if (bookkeeping.length) {
    rec.add({ step, kind: "info", path: "/data/extensions/ccedit/original", before: undefined, after: undefined, specRef: REF(12),
      message: `Agnai's bookkeeping fields are not part of the card; they are kept in extensions.ccedit.original: ${bookkeeping.join(", ")}.` });
  }
  return { spec: "chara_card_v3", spec_version: "3.0", data };
}

/** Agnai's textgen character (the oobabooga form) as a V3 card (phase 7 §3). */
export function agnaiTextgenAsV3(json: JsonObject, rec: Recorder): JsonObject {
  rec.add({ step: "agnai-textgen", kind: "mechanical", path: "/data", before: undefined, after: undefined, specRef: "phase 7 §3",
    message: "Read as an Agnai textgen character" });
  const data: JsonObject = { extensions: {} };
  const kept: string[] = [];
  for (const [k, v] of Object.entries(json)) {
    if (Object.hasOwn(TEXTGEN_FIELDS, k)) own(data, TEXTGEN_FIELDS[k]!, clone(v));
    else {
      putAgnai(data, k, v);
      kept.push(k);
    }
  }
  if (kept.length) {
    rec.add({ step: "agnai-textgen", kind: "info", path: "/data/extensions/agnai", before: undefined, after: undefined, specRef: "phase 7 §3",
      message: `The textgen file's fields with no card equivalent are kept in extensions.agnai: ${kept.join(", ")}.` });
  }
  return { spec: "chara_card_v3", spec_version: "3.0", data };
}

/*
 * An Agnai memory book file is a format the reference does not read (phase 11 §1.2): it keeps phase 7's reading, in
 * which SillyTavern's settings Agnai keeps on an entry go to the entry's extensions and the rest to extensions.agnai.
 */
const MEMORY_BOOK_FIELDS: Readonly<Record<string, string>> = {
  name: "name", description: "description", scanDepth: "scan_depth", tokenBudget: "token_budget", recursiveScanning: "recursive_scanning",
};
/** Memory entry fields with a V2 entry field (`name` is the comment unless the entry has a comment of its own). */
export const ENTRY_FIELDS: Readonly<Record<string, string>> = {
  entry: "content", keywords: "keys", priority: "priority", weight: "insertion_order", enabled: "enabled", id: "id",
  comment: "comment", secondaryKeys: "secondary_keys", constant: "constant", position: "position", selective: "selective",
};
/** Memory entry fields SillyTavern keeps in a character book entry's extensions, by the names the Appendix F entry
 * step reads. */
export const ENTRY_EXTENSION_NAMES: Readonly<Record<string, string>> = {
  probability: "probability", useProbability: "useProbability", selectiveLogic: "selectiveLogic", excludeRecursion: "exclude_recursion",
};

/** extensions.agnai of `holder` (created), merging an `agnai` object the source's own extensions already had. */
function agnaiOf(holder: JsonObject): JsonObject {
  const ext = holder.extensions as JsonObject;
  if (!isObject(ext.agnai)) ext.agnai = {};
  return ext.agnai as JsonObject;
}

/** Put `value` at extensions.agnai[key]; a different value the source's extensions.agnai held there is kept. */
function putAgnai(holder: JsonObject, key: string, value: Json): void {
  const agnai = agnaiOf(holder);
  if (Object.hasOwn(agnai, key) && !deepEqual(agnai[key], value)) keepOriginal(holder, pointer("extensions", "agnai", key), agnai[key]!);
  own(agnai, key, clone(value));
}

/** The holder's own extensions object copied in, with a non-object extensions.agnai kept aside (it's ours to fill). */
function startExtensions(holder: JsonObject, from: Json | undefined, at: string, rec: Recorder, step: string): void {
  holder.extensions = isObject(from) ? clone(from) : {};
  const ext = holder.extensions as JsonObject;
  if (Object.hasOwn(ext, "agnai") && !isObject(ext.agnai)) {
    keepOriginal(holder, "/extensions/agnai", ext.agnai!);
    rec.add({ step, kind: "loss", path: `${at}/extensions/agnai`, before: ext.agnai!, after: undefined, specRef: "phase 7 §3",
      message: "extensions.agnai wasn't an object; Agnai's fields go there, so the old value is kept in extensions.ccedit.original." });
    delete ext.agnai;
  }
}

/** A memory book file as a V2 lorebook. `at` is the book's V4 pointer. */
function memoryBookFile(src: JsonObject, rec: Recorder, at: string, step: string): JsonObject {
  const book: JsonObject = {};
  const ownExt = src.extensions;
  startExtensions(book, ownExt, at, rec, step);
  if (ownExt !== undefined && !isObject(ownExt)) putAgnai(book, "extensions", ownExt);
  for (const [k, v] of Object.entries(src)) {
    if (k === "extensions") continue;
    if (Object.hasOwn(MEMORY_BOOK_FIELDS, k)) own(book, MEMORY_BOOK_FIELDS[k]!, clone(v));
    else if (k === "entries" && Array.isArray(v)) {
      book.entries = v.map((e, i) => (isObject(e) ? memoryFileEntry(e, rec, `${at}/entries/${i}`, step) : clone(e)));
    } else {
      putAgnai(book, k, v);
      if (k === "entries") {
        rec.add({ step, kind: "info", path: `${at}/extensions/agnai/entries`, before: undefined, after: undefined, specRef: "phase 7 §3",
          message: "The memory book's entries weren't a list, so the book has none; they are kept in extensions.agnai.entries." });
      }
    }
  }
  if (!Array.isArray(book.entries)) book.entries = [];
  return book;
}

/** One entry of a memory book file, SillyTavern's own fields in its extensions. */
function memoryFileEntry(src: JsonObject, rec: Recorder, at: string, step: string): JsonObject {
  const row: JsonObject = {};
  const ownExt = src.extensions;
  startExtensions(row, ownExt, at, rec, step);
  if (ownExt !== undefined && !isObject(ownExt)) putAgnai(row, "extensions", ownExt);
  const ext = row.extensions as JsonObject;
  const hasComment = Object.hasOwn(src, "comment");
  for (const [k, v] of Object.entries(src)) {
    if (k === "extensions") continue;
    if (k === "name") own(row, hasComment ? "name" : "comment", clone(v));
    else if (Object.hasOwn(ENTRY_FIELDS, k)) own(row, ENTRY_FIELDS[k]!, clone(v));
    else if (Object.hasOwn(ENTRY_EXTENSION_NAMES, k)) {
      const name = ENTRY_EXTENSION_NAMES[k]!;
      if (Object.hasOwn(ext, name) && !deepEqual(ext[name], v)) keepOriginal(row, pointer("extensions", name), ext[name]!);
      own(ext, name, clone(v));
    } else putAgnai(row, k, v);
  }
  return row;
}

/** An Agnai memory book as the bare V2 lorebook nativeToCharacterBook writes (phase 7 §3). */
export function agnaiMemoryAsV2(json: JsonObject, rec: Recorder): JsonObject {
  rec.add({ step: "agnai-memory", kind: "mechanical", path: "/data", before: undefined, after: undefined, specRef: "phase 7 §3",
    message: "Read as an Agnai memory book" });
  return memoryBookFile(json, rec, "/data", "agnai-memory");
}

/** After the lift of an Agnai character: its data: icon becomes an embedded file (phase 7 §3, "Picture"). */
export function embedDataAvatar(doc: JsonObject, binaries: Binaries, rec: Recorder): void {
  const data = doc.data;
  if (!isObject(data) || !Array.isArray(data.assets)) return;
  data.assets.forEach((asset, i) => {
    if (!isObject(asset) || asset.type !== "icon" || asset.name !== "main" || typeof asset.uri !== "string") return;
    const m = DATA_URI.exec(asset.uri);
    if (!m) return;
    const ext = typeof asset.ext === "string" ? asset.ext : "unknown";
    let uri = `embeded://assets/icon/${assetFolder(ext)}/main.${ext}`;
    for (let n = 2; Object.hasOwn(binaries.assets, uri); n++) uri = `embeded://assets/icon/${assetFolder(ext)}/main-${n}.${ext}`;
    binaries.assets[uri] = Uint8Array.fromBase64(m[3]!.replace(/\s+/g, ""));
    asset.uri = uri;
    rec.add({ step: "agnai-character", kind: "mechanical", path: pointer("data", "assets", i, "uri"), before: "data:…", after: uri, specRef: "phase 7 §3",
      message: "The character's data: picture is now an embedded file, the card's main icon." });
  });
}
