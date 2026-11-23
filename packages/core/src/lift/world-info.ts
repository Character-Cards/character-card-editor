import { clone, deepEqual, isObject, own, type Json, type JsonObject } from "../json.ts";
import { pointer } from "../patch.ts";
import { keepOriginal, type Recorder } from "../recorder.ts";
import { wholeNumber } from "./appendix-f-entries.ts";

/** World Info fields SillyTavern keeps in a character book entry's `extensions` when it turns World Info into a
 * character book, and the names it gives them there (the names the Appendix F entry step reads). A field in neither
 * this table nor V2_FIELDS keeps its own name in `extensions`. */
export const ST_EXTENSION_NAMES: Readonly<Record<string, string>> = {
  position: "position",
  displayIndex: "display_index",
  excludeRecursion: "exclude_recursion",
  preventRecursion: "prevent_recursion",
  delayUntilRecursion: "delay_until_recursion",
  probability: "probability",
  useProbability: "useProbability",
  depth: "depth",
  selectiveLogic: "selectiveLogic",
  outletName: "outlet_name",
  group: "group",
  groupOverride: "group_override",
  groupWeight: "group_weight",
  scanDepth: "scan_depth",
  caseSensitive: "case_sensitive",
  matchWholeWords: "match_whole_words",
  useGroupScoring: "use_group_scoring",
  automationId: "automation_id",
  role: "role",
  vectorized: "vectorized",
  sticky: "sticky",
  cooldown: "cooldown",
  delay: "delay",
  matchPersonaDescription: "match_persona_description",
  matchCharacterDescription: "match_character_description",
  matchCharacterPersonality: "match_character_personality",
  matchCharacterDepthPrompt: "match_character_depth_prompt",
  matchScenario: "match_scenario",
  matchCreatorNotes: "match_creator_notes",
  triggers: "triggers",
  ignoreBudget: "ignore_budget",
  characterFilter: "character_filter",
};

/** World Info fields with a V2 entry field of their own (§5); `position` and `caseSensitive` also go to extensions. */
const V2_FIELDS: Readonly<Record<string, string>> = {
  uid: "id", key: "keys", keysecondary: "secondary_keys", comment: "comment", content: "content",
  constant: "constant", selective: "selective", order: "insertion_order",
};

/** lorebooks.py entry_order: keys of ASCII digits first, by number; then the others, as text. */
function keyOrder(a: string, b: string): number {
  const na = /^\d+$/.test(a);
  const nb = /^\d+$/.test(b);
  if (na !== nb) return na ? -1 : 1;
  if (na && nb && BigInt(a) !== BigInt(b)) return BigInt(a) < BigInt(b) ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

const displayIndex = (e: JsonObject): number | undefined =>
  typeof e.displayIndex === "number" && Number.isFinite(e.displayIndex) ? e.displayIndex : undefined;

/** One World Info entry as the V2 entry SillyTavern would put in a character book. `at` is its V4 pointer. */
function asV2Entry(key: string, e: JsonObject, at: string, rec: Recorder): JsonObject {
  const row: JsonObject = {};
  const ext: JsonObject = {};
  row.extensions = ext;
  const own0 = e.extensions;
  if (isObject(own0)) for (const [k, v] of Object.entries(own0)) own(ext, k, clone(v));
  // A foreign extensions.ccedit (or .original) that isn't an object is kept before any other loss can replace it.
  const mine = Object.hasOwn(ext, "ccedit") ? ext.ccedit : undefined;
  if (mine !== undefined && !isObject(mine)) {
    own(ext, "ccedit", { original: { "/extensions/ccedit": clone(mine) } });
    rec.add({ step: "world-info", kind: "loss", path: `${at}/extensions/ccedit`, before: mine, after: clone(ext.ccedit!), specRef: "§4.3",
      message: "This World Info entry's extensions.ccedit wasn't an object; the value is kept in extensions.ccedit.original." });
  } else if (isObject(mine) && mine.original !== undefined && !isObject(mine.original)) {
    own(ext, "ccedit", { ...mine, original: { "/extensions/ccedit/original": clone(mine.original) } });
    rec.add({ step: "world-info", kind: "loss", path: `${at}/extensions/ccedit/original`, before: mine.original, after: clone((ext.ccedit as JsonObject).original!), specRef: "§4.3",
      message: "This World Info entry's extensions.ccedit.original wasn't an object; the value is kept under its own pointer in a new map." });
  }
  /** A value into extensions; one the entry's own extensions held there before is kept. */
  const put = (name: string, v: Json) => {
    if (Object.hasOwn(ext, name) && !deepEqual(ext[name], v)) keepOriginal(row, pointer("extensions", name), ext[name]!);
    own(ext, name, clone(v));
  };
  if (!Object.hasOwn(e, "uid")) row.id = /^\d{1,15}$/.test(key) ? Number(key) : key;
  for (const [name, v] of Object.entries(e)) {
    if (name === "ccedit") {
      // Our own namespace: a foreign value is kept with the other originals, never put into extensions.ccedit itself.
      keepOriginal(row, "/ccedit", clone(v));
      rec.add({ step: "world-info", kind: "loss", path: `${at}/ccedit`, before: v, after: undefined, specRef: "§4.3",
        message: "This World Info entry has a field named ccedit, which is reserved; it is kept in extensions.ccedit.original." });
    } else if (name === "extensions") {
      if (!isObject(v)) {
        keepOriginal(row, "/extensions", v);
        rec.add({ step: "world-info", kind: "loss", path: `${at}/extensions`, before: v, after: {}, specRef: "§2.3",
          message: "This World Info entry's extensions weren't an object and were read as empty." });
      }
    } else if (Object.hasOwn(V2_FIELDS, name)) {
      own(row, V2_FIELDS[name]!, clone(v));
    } else if (name === "disable") {
      if (typeof v === "boolean") row.enabled = !v;
      else if (v === null) put("disable", v);
      else {
        keepOriginal(row, "/disable", v);
        rec.add({ step: "world-info", kind: "loss", path: `${at}/enabled`, before: v, after: undefined, specRef: "§2.3",
          message: "This World Info entry's disable wasn't true or false and was read as absent." });
      }
    } else if (name === "position") {
      if (typeof v === "number" || typeof v === "string") {
        row.position = wholeNumber(v) === 0 ? "before_char" : "after_char";
        put("position", v);
      } else if (v !== null) {
        keepOriginal(row, "/position", v);
        rec.add({ step: "world-info", kind: "loss", path: `${at}/position`, before: v, after: undefined, specRef: "§2.3, App. F.1",
          message: "This World Info entry's position wasn't a number or text and was read as absent." });
      } else put("position", v);
    } else if (name === "caseSensitive") {
      if (typeof v === "boolean") row.case_sensitive = v;
      put("case_sensitive", v);
    } else {
      put(Object.hasOwn(ST_EXTENSION_NAMES, name) ? ST_EXTENSION_NAMES[name]! : name, v);
    }
  }
  return row;
}

/** The V2 lorebook SillyTavern itself would make from a World Info export (§5), and the changes recorded. */
export function worldInfoAsV2(json: JsonObject, rec: Recorder, fileName?: string): JsonObject {
  rec.add({ step: "world-info", kind: "mechanical", path: "/data", before: undefined, after: undefined, specRef: "App. F.1",
    message: "Read as SillyTavern World Info (entries keyed by uid, ordered by displayIndex)" });
  // A name is the lorebook's own field (V2 and V4 both have it); every other top-level field goes to extensions.
  const book: JsonObject = { entries: [], extensions: {} };
  const bookExt = book.extensions as JsonObject;
  for (const [k, v] of Object.entries(json)) {
    if (k === "entries") continue;
    if (k === "ccedit") {
      keepOriginal(book, "/ccedit", clone(v));
      rec.add({ step: "world-info", kind: "loss", path: "/data/ccedit", before: v, after: undefined, specRef: "§4.3",
        message: "The World Info has a field named ccedit, which is reserved; it is kept in extensions.ccedit.original." });
    } else if (k !== "name") own(bookExt, k, clone(v));
    else if (typeof v === "string") book.name = v;
    else {
      keepOriginal(book, "/name", clone(v));
      rec.add({ step: "world-info", kind: "loss", path: "/data/name", before: v, after: undefined, specRef: "§2.3",
        message: "The World Info name wasn't text and was read as absent." });
    }
  }
  if (typeof book.name !== "string") {
    const original = json.originalData;
    const named = isObject(original) && typeof original.name === "string" ? original.name : undefined;
    const stem = fileName === undefined ? "" : fileName.replace(/^.*[\\/]/, "").replace(/\.[^.]*$/, "");
    const from = named !== undefined ? "originalData.name" : stem !== "" ? "the file name" : undefined;
    if (from !== undefined) {
      book.name = named ?? stem;
      rec.add({ step: "world-info", kind: "mechanical", path: "/data/name", before: undefined, after: book.name, specRef: "§5",
        message: `The World Info has no name; it is named from ${from}.` });
    }
  }
  const source = isObject(json.entries) ? json.entries : {};
  const keys = Object.keys(source).sort(keyOrder);
  const dropped: JsonObject = {};
  for (const k of keys) {
    const v = source[k]!;
    if (isObject(v)) continue;
    own(dropped, k, clone(v));
    keepOriginal(book, pointer("entries", k), clone(v));
  }
  if (Object.keys(dropped).length) {
    rec.add({ step: "world-info", kind: "loss", path: "/data/entries", before: dropped, after: undefined, specRef: "§8.2",
      message: `${Object.keys(dropped).length} World Info entries weren't objects and were left out; they are kept in extensions.ccedit.original.` });
  }
  const rows = keys.flatMap((k) => (isObject(source[k]) ? [{ k, e: source[k] as JsonObject }] : []));
  rows.sort((a, b) => {
    const da = displayIndex(a.e);
    const db = displayIndex(b.e);
    if (da !== undefined && db !== undefined && da !== db) return da - db;
    if ((da === undefined) !== (db === undefined)) return da === undefined ? 1 : -1;
    return keyOrder(a.k, b.k);
  });
  book.entries = rows.map(({ k, e }, i) => asV2Entry(k, e, `/data/entries/${i}`, rec));
  return book;
}
