import { clone, deepEqual, isObject, own, type Json, type JsonObject } from "../json.ts";
import type { Binaries } from "../model.ts";
import { pointer } from "../patch.ts";
import { keepOriginal, type Recorder } from "../recorder.ts";
import { languageTag } from "../text.ts";
import { assetFolder } from "../assets.ts";

/** Agnai's own files (phase 7 §3), read as Agnai's Tavern export reads them (agnai common/characters.ts toTavern
 * and formatCharacter, common/memory.ts nativeToCharacterBook). Fields with no card home go to extensions.agnai. */

/** Native character fields with a V3 card field of their own. */
const CHARACTER_FIELDS: Readonly<Record<string, string>> = {
  name: "name", description: "creator_notes", greeting: "first_mes", alternateGreetings: "alternate_greetings",
  scenario: "scenario", sampleChat: "mes_example", appearance: "appearance", tags: "tags", creator: "creator",
  characterVersion: "character_version", systemPrompt: "system_prompt", postHistoryInstructions: "post_history_instructions",
};
/** Native character fields read by hand below (persona, culture and avatar are also kept in extensions.agnai). */
const CHARACTER_SPECIAL = new Set(["persona", "insert", "characterBook", "culture", "avatar", "extensions"]);

const TEXTGEN_FIELDS: Readonly<Record<string, string>> = {
  char_name: "name", char_greeting: "first_mes", world_scenario: "scenario", char_persona: "description", example_dialogue: "mes_example",
};

const BOOK_FIELDS: Readonly<Record<string, string>> = {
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

const PICTURE_EXTS = new Set(["png", "jpg", "webp", "avif", "gif"]);
const DATA_URI = /^data:([^;,]*)((?:;[^;,]*)*);base64,(.*)$/is;

/** Agnai's attributes as [key, values], values that aren't text skipped and counted; null when not an object. */
function attributesOf(persona: JsonObject): { pairs: [string, string[]][]; skipped: number } | null {
  const found = persona.attributes;
  if (!isObject(found)) return null;
  const pairs: [string, string[]][] = [];
  let skipped = 0;
  for (const [key, values] of Object.entries(found)) {
    if (!Array.isArray(values)) {
      skipped += 1;
      continue;
    }
    const kept = values.filter((v): v is string => typeof v === "string");
    skipped += values.length - kept.length;
    pairs.push([key, kept]);
  }
  return { pairs, skipped };
}

/** The persona as Agnai's formatCharacter gives it to the model, and the attribute values skipped; text null for a
 * persona whose kind or attributes can't be read. */
export function personaText(name: string, persona: Json | undefined): { text: string | null; skipped: number } {
  if (!isObject(persona)) return { text: null, skipped: 0 };
  if (persona.kind === "text") {
    if (!isObject(persona.attributes)) return { text: null, skipped: 0 };
    const list = persona.attributes.text;
    const first = Array.isArray(list) && list.length ? list[0] : "";
    return { text: typeof first === "string" ? first : "", skipped: 0 };
  }
  const read = attributesOf(persona);
  if (!read) return { text: null, skipped: 0 };
  const { pairs, skipped } = read;
  const quoted = (values: string[]) => values.map((v) => `"${v}"`);
  switch (persona.kind) {
    case "wpp":
      return { text: [`[character("${name}") {`, pairs.map(([k, v]) => `${k}(${quoted(v).join(" + ")})`).join("\n"), "}]"].join("\n"), skipped };
    case "sbf":
      return { text: `[ character: "${name}"; ${pairs.map(([k, v]) => `${k}: ${quoted(v).join(", ")}`).join("; ")} ]`, skipped };
    case "boostyle":
      return { text: [name, ...pairs.flatMap(([, v]) => v)].join(" + "), skipped };
    case "attributes":
      return { text: `Name: ${name}\n${pairs.map(([k, v]) => `${k}: ${v.join(", ")}`).join("\n")}`, skipped };
    default:
      return { text: null, skipped };
  }
}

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

/** A memory book as the V2 lorebook Agnai's nativeToCharacterBook writes. `at` is the book's V4 pointer. */
function memoryBook(src: JsonObject, rec: Recorder, at: string, step: string): JsonObject {
  const book: JsonObject = {};
  const ownExt = src.extensions;
  startExtensions(book, ownExt, at, rec, step);
  if (ownExt !== undefined && !isObject(ownExt)) putAgnai(book, "extensions", ownExt);
  for (const [k, v] of Object.entries(src)) {
    if (k === "extensions") continue;
    if (Object.hasOwn(BOOK_FIELDS, k)) own(book, BOOK_FIELDS[k]!, clone(v));
    else if (k === "entries" && Array.isArray(v)) {
      book.entries = v.map((e, i) => (isObject(e) ? memoryEntry(e, rec, `${at}/entries/${i}`, step) : clone(e)));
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

/** One memory entry as nativeToCharacterBook writes it, SillyTavern's own fields in its extensions. */
function memoryEntry(src: JsonObject, rec: Recorder, at: string, step: string): JsonObject {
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

/** Agnai's avatar: a base64 data: picture becomes the main icon (embedded by embedDataAvatar); anything else is
 * never fetched and is kept in extensions.agnai.avatar. */
function readAvatar(data: JsonObject, avatar: Json, rec: Recorder): void {
  const text = typeof avatar === "string" ? avatar.trim() : "";
  const m = DATA_URI.exec(text);
  if (m && !m[1]!.toLowerCase().startsWith("image/")) {
    putAgnai(data, "avatar", avatar);
    rec.add({ step: "agnai-character", kind: "info", path: "/data/extensions/agnai/avatar", before: undefined, after: undefined, specRef: "phase 7 §3",
      message: `The character's avatar isn't a picture (${m[1]!.trim() || "no media type"}), so it was kept in extensions.agnai.avatar but not used.` });
    return;
  }
  if (!m && /^data:/i.test(text)) {
    putAgnai(data, "avatar", avatar);
    rec.add({ step: "agnai-character", kind: "info", path: "/data/extensions/agnai/avatar", before: undefined, after: undefined, specRef: "phase 7 §3",
      message: "The character's avatar is written as a non-base64 data: URI, so it was kept in extensions.agnai.avatar but not used." });
    return;
  }
  if (m) {
    let ok = true;
    try {
      Uint8Array.fromBase64(m[3]!.replace(/\s+/g, ""));
    } catch {
      ok = false;
    }
    if (ok) {
      const sub = (m[1]!.split("/")[1] ?? "").toLowerCase();
      const ext = sub === "jpeg" ? "jpg" : PICTURE_EXTS.has(sub) ? sub : "unknown";
      data.assets = [{ type: "icon", uri: text, name: "main", ext }];
      return;
    }
    putAgnai(data, "avatar", avatar);
    rec.add({ step: "agnai-character", kind: "info", path: "/data/extensions/agnai/avatar", before: undefined, after: undefined, specRef: "phase 7 §3",
      message: "The character's picture is a data: URI that isn't valid base64, so it isn't the card's icon; it is kept in extensions.agnai.avatar." });
    return;
  }
  putAgnai(data, "avatar", avatar);
  if (text === "") return;
  rec.add({ step: "agnai-character", kind: "info", path: "/data/extensions/agnai/avatar", before: undefined, after: undefined, specRef: "phase 7 §3",
    message: `The character's picture (${text.slice(0, 200)}) was not downloaded (ccedit makes no network requests); its address is kept in extensions.agnai.avatar.` });
}

/** The character's own extensions merge into the card's, as Agnai's Tavern export writes them, so other apps' data
 * keeps working. A key this step wrote itself (agnai, depth_prompt from insert) keeps the step's value; the clashing
 * original is kept in extensions.agnai.extensions with an info change. */
function mergeOwnExtensions(data: JsonObject, from: JsonObject, rec: Recorder): void {
  const ext = data.extensions as JsonObject;
  const clashed: string[] = [];
  for (const [k, v] of Object.entries(from)) {
    if (!Object.hasOwn(ext, k)) {
      own(ext, k, clone(v));
      continue;
    }
    if (deepEqual(ext[k]!, v)) continue;
    const agnai = agnaiOf(data);
    if (!isObject(agnai.extensions)) agnai.extensions = {};
    own(agnai.extensions as JsonObject, k, clone(v));
    clashed.push(k);
  }
  for (const k of clashed) {
    rec.add({ step: "agnai-character", kind: "info", path: pointer("data", "extensions", k), before: undefined, after: undefined, specRef: "phase 7 §3",
      message: `The character's own extensions.${k} clashes with the value read from Agnai's fields; that value is used, and the original is kept in extensions.agnai.extensions.${k}.` });
  }
}

/** An Agnai native character as the V3 card Agnai's Tavern export writes (phase 7 §3). */
export function agnaiCharacterAsV3(json: JsonObject, rec: Recorder): JsonObject {
  rec.add({ step: "agnai-character", kind: "mechanical", path: "/data", before: undefined, after: undefined, specRef: "phase 7 §3",
    message: "Read as an Agnai character" });
  const data: JsonObject = {};
  data.extensions = {};
  const kept: string[] = [];
  for (const [k, v] of Object.entries(json)) {
    if (Object.hasOwn(CHARACTER_FIELDS, k)) own(data, CHARACTER_FIELDS[k]!, clone(v));
    else if (!CHARACTER_SPECIAL.has(k)) {
      putAgnai(data, k, v);
      kept.push(k);
    }
  }
  const ext = data.extensions as JsonObject;
  const name = typeof json.name === "string" ? json.name : "";
  if (!Object.hasOwn(json, "persona") || json.persona === null) {
    if (Object.hasOwn(json, "persona")) putAgnai(data, "persona", null);
    rec.add({ step: "agnai-character", kind: "info", path: "/data/description", before: undefined, after: undefined, specRef: "phase 7 §3",
      message: "The character has no persona, so its description is empty." });
  } else {
    const persona = json.persona!;
    putAgnai(data, "persona", persona);
    {
      const { text, skipped } = personaText(name, persona);
      if (text === null) {
        data.description = "";
        const kind = isObject(persona) && typeof persona.kind === "string" ? ` (kind ${JSON.stringify(persona.kind)})` : "";
        rec.add({ step: "agnai-character", kind: "loss", path: "/data/description", before: persona, after: "", specRef: "phase 7 §3",
          message: `The character's persona is in a form ccedit can't read${kind}, so the description is empty; the persona is kept in extensions.agnai.persona.` });
      } else data.description = text;
      if (skipped) {
        rec.add({ step: "agnai-character", kind: "info", path: "/data/description", before: undefined, after: undefined, specRef: "phase 7 §3",
          message: `${skipped} persona attribute ${skipped === 1 ? "value wasn't" : "values weren't"} a list of text and ${skipped === 1 ? "is" : "are"} not in the description, as in Agnai; the persona is kept in extensions.agnai.persona.` });
      }
    }
  }
  if (Object.hasOwn(json, "insert")) {
    if (isObject(json.insert)) own(ext, "depth_prompt", clone(json.insert));
    else {
      putAgnai(data, "insert", json.insert!);
      kept.push("insert");
    }
  }
  if (Object.hasOwn(json, "characterBook")) {
    const book = json.characterBook!;
    data.character_book = isObject(book) ? memoryBook(book, rec, "/data/character_book", "agnai-character") : clone(book);
  }
  if (Object.hasOwn(json, "culture")) {
    const culture = json.culture!;
    putAgnai(data, "culture", culture);
    const tag = typeof culture === "string" ? languageTag(culture) : null;
    if (tag) data.language = tag;
    else if (culture !== null && culture !== "") {
      rec.add({ step: "agnai-character", kind: "info", path: "/data/extensions/agnai/culture", before: undefined, after: undefined, specRef: "phase 7 §3",
        message: `The character's culture ${JSON.stringify(culture)} isn't a language tag, so it isn't the card's language; it is kept in extensions.agnai.culture.` });
    }
  }
  if (Object.hasOwn(json, "avatar")) readAvatar(data, json.avatar!, rec);
  if (Object.hasOwn(json, "extensions")) {
    const own0 = json.extensions!;
    if (isObject(own0)) mergeOwnExtensions(data, own0, rec);
    else {
      putAgnai(data, "extensions", own0);
      kept.push("extensions");
    }
  }
  if (kept.length) {
    rec.add({ step: "agnai-character", kind: "info", path: "/data/extensions/agnai", before: undefined, after: undefined, specRef: "phase 7 §3",
      message: `Agnai's fields with no card equivalent are kept in extensions.agnai: ${kept.join(", ")}.` });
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

/** An Agnai memory book as the bare V2 lorebook nativeToCharacterBook writes (phase 7 §3). */
export function agnaiMemoryAsV2(json: JsonObject, rec: Recorder): JsonObject {
  rec.add({ step: "agnai-memory", kind: "mechanical", path: "/data", before: undefined, after: undefined, specRef: "phase 7 §3",
    message: "Read as an Agnai memory book" });
  return memoryBook(json, rec, "/data", "agnai-memory");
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
