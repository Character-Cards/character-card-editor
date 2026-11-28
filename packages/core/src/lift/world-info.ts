import { clone, deepEqual, isObject, own, type Json, type JsonObject } from "../json.ts";
import { pointer } from "../patch.ts";
import { keepOriginal, refuseLosses, type Recorder } from "../recorder.ts";
import { wrongItems } from "./wrong-items.ts";
import { tidyHolder } from "./namespace.ts";
import { checkEntryCount } from "../container/safe.ts";

/**
 * SillyTavern World Info read as the reference's app reader reads it (character-card-specs
 * references/app-readers.md, "SillyTavern world info", ST-WI steps 1–16): the `lorebook_v3` file SillyTavern's
 * convertWorldInfoToCharacterBook would put into a card. A value the steps drop is kept in extensions.ccedit.original
 * (keyed by its pointer in the World Info file, the entry's own fields relative to the entry) with a loss change.
 */

/** ST-WI step 15: the 31 keys set over an entry's own extensions, [output key, entry field, fallback]. `NONE`: an
 * absent field leaves the key out, and a null one gives null. */
const NONE = Symbol("none");
type Fallback = typeof NONE | (() => Json);
const F = (v: Json): Fallback => () => clone(v);
export const ST_EXTENSIONS: readonly (readonly [string, string, Fallback])[] = [
  ["position", "position", NONE], ["exclude_recursion", "excludeRecursion", NONE], ["display_index", "displayIndex", NONE],
  ["probability", "probability", F(null)], ["sticky", "sticky", F(null)], ["cooldown", "cooldown", F(null)],
  ["delay", "delay", F(null)], ["group_weight", "groupWeight", F(null)], ["scan_depth", "scanDepth", F(null)],
  ["match_whole_words", "matchWholeWords", F(null)], ["case_sensitive", "caseSensitive", F(null)],
  ["useProbability", "useProbability", F(false)], ["vectorized", "vectorized", F(false)],
  ["group_override", "groupOverride", F(false)], ["prevent_recursion", "preventRecursion", F(false)],
  ["delay_until_recursion", "delayUntilRecursion", F(false)], ["use_group_scoring", "useGroupScoring", F(false)],
  ["ignore_budget", "ignoreBudget", F(false)],
  ["match_persona_description", "matchPersonaDescription", F(false)],
  ["match_character_description", "matchCharacterDescription", F(false)],
  ["match_character_personality", "matchCharacterPersonality", F(false)],
  ["match_character_depth_prompt", "matchCharacterDepthPrompt", F(false)],
  ["match_scenario", "matchScenario", F(false)], ["match_creator_notes", "matchCreatorNotes", F(false)],
  ["depth", "depth", F(4)], ["selectiveLogic", "selectiveLogic", F(0)], ["role", "role", F(0)],
  ["group", "group", F("")], ["outlet_name", "outletName", F("")], ["automation_id", "automationId", F("")],
  ["triggers", "triggers", F([])],
];

/** ST-WI step 16: the entry fields the steps read; `addMemo` is an editor toggle, dropped without a report. */
const READ_FIELDS = new Set([
  "uid", "key", "keysecondary", "comment", "content", "constant", "selective", "order", "disable", "position",
  "extensions", ...ST_EXTENSIONS.map(([, field]) => field),
]);

const present = (v: Json | undefined): v is Json => v !== undefined && v !== null;
/** JavaScript truthiness of a JSON value (ST-WI step 12). */
export const truthy = (v: Json | undefined): boolean => !(v === undefined || v === null || v === false || v === 0 || v === "");

/** ST-WI step 1: a JSON object with an `entries` object and no `spec` (a null `spec` is none). */
export const isWorldInfo = (json: JsonObject): boolean => (json.spec === undefined || json.spec === null) && isObject(json.entries);

const STEP = "world-info";
const REF = (n: number) => `references/app-readers.md, ST-WI step ${n}`;

/** One of the reference's losses, at its pointer into the World Info file, counted under the loss budget as the
 * reference's app reader counts it (the report of an app's file lists no spec losses, so it only counts). */
const refLoss = (rec: Recorder, at: string, n: number) => rec.specLoss(at, "dropped", `ST-WI step ${n}`);

/** One World Info entry (ST-WI steps 5–16). `at` is the entry's V4 pointer, `src` its pointer in the file. */
function entry(e: JsonObject, at: string, src: string, rec: Recorder): JsonObject {
  // The entry's own extensions come first (step 15), with a foreign extensions.ccedit tidied before any value is kept.
  const ownExt = isObject(e.extensions) ? clone(e.extensions) : {};
  const out: JsonObject = tidyHolder({ extensions: ownExt }, at, "", rec, false, false);
  /** A dropped value: kept under its pointer in the entry, and reported. */
  const drop = (n: number, sub: string, v: Json, what: string) => {
    refLoss(rec, `${src}${sub}`, n);
    keepOriginal(out, sub, clone(v));
    rec.add({ step: STEP, kind: "loss", path: `${at}${pointer("extensions", "ccedit", "original", sub)}`, before: v, after: undefined, specRef: REF(n),
      message: `This World Info entry's ${what} is left out of the lorebook, as SillyTavern's conversion does; it is kept in extensions.ccedit.original.` }, { paired: true });
  };
  /** A list of strings: the strings, every other non-null item dropped. */
  const strings = (n: number, field: string, list: Json[]) => {
    // Before a loss is built for any of them: more wrong items than a report holds is refused with the budget's error,
    // as the converters refuse such a list (packages/CHOICES.md, "Loss reports"; RESULT.audit7 P4).
    refuseLosses(wrongItems(list));
    return list.flatMap((x, i) => {
      if (typeof x === "string") return [x];
      if (present(x)) drop(n, pointer(field, i), x, `${field} item ${i} (not text)`);
      return [];
    });
  };
  const row: JsonObject = {};
  // Step 5.
  if (typeof e.uid === "string" || typeof e.uid === "number") row.id = e.uid;
  else if (present(e.uid)) drop(5, "/uid", e.uid, "uid (neither text nor a number)");
  // Step 6.
  if (Array.isArray(e.key)) row.keys = strings(6, "key", e.key);
  else {
    row.keys = [];
    if (present(e.key)) drop(6, "/key", e.key, "key (not a list)");
  }
  // Step 7.
  if (typeof e.keysecondary === "string") row.secondary_keys = e.keysecondary;
  else if (Array.isArray(e.keysecondary)) row.secondary_keys = strings(7, "keysecondary", e.keysecondary);
  else if (present(e.keysecondary)) drop(7, "/keysecondary", e.keysecondary, "keysecondary (neither a list nor text)");
  // Step 8.
  if (typeof e.comment === "string") row.comment = e.comment;
  else if (present(e.comment)) drop(8, "/comment", e.comment, "comment (not text)");
  // Step 9.
  row.content = typeof e.content === "string" ? e.content : "";
  if (typeof e.content !== "string" && present(e.content)) drop(9, "/content", e.content, "content (not text)");
  // Step 10.
  for (const f of ["constant", "selective"]) {
    const v = e[f];
    if (typeof v === "boolean") row[f] = v;
    else if (present(v)) drop(10, pointer(f), v, `${f} (not true or false)`);
  }
  // Step 11.
  row.insertion_order = typeof e.order === "number" ? e.order : 100;
  if (typeof e.order !== "number" && present(e.order)) drop(11, "/order", e.order, "order (not a number)");
  // Steps 12 to 14.
  row.enabled = !truthy(e.disable);
  row.position = e.position === 0 ? "before_char" : "after_char";
  row.use_regex = true;
  // Step 15.
  const ext = out.extensions as JsonObject;
  if (!isObject(e.extensions) && present(e.extensions)) drop(15, "/extensions", e.extensions, "extensions (not an object)");
  for (const [name, field, fallback] of ST_EXTENSIONS) {
    const v = e[field];
    const had = Object.hasOwn(ext, name);
    const old = ext[name];
    const next = v === undefined || (v === null && fallback !== NONE) ? (fallback === NONE ? undefined : fallback()) : clone(v);
    if (had && (next === undefined || !deepEqual(old!, next))) drop(15, pointer("extensions", name), old!, `own extensions.${name} (replaced by its ${field})`);
    if (next === undefined) delete ext[name];
    else own(ext, name, next);
  }
  row.extensions = ext;
  // Step 16.
  for (const k of Object.keys(e)) {
    if (READ_FIELDS.has(k) || !present(e[k])) continue;
    if (k === "addMemo") keepOriginal(row, "/addMemo", clone(e[k]!));
    else drop(16, pointer(k), e[k]!, `field ${k}`);
  }
  return row;
}

/** A SillyTavern World Info file as the `lorebook_v3` file the reference's app reader gives (ST-WI steps 1–16).
 * `fileName` gives the book's name (SillyTavern names a world after its file). */
export function worldInfoAsV3(json: JsonObject, rec: Recorder, fileName?: string): JsonObject {
  checkEntryCount(Object.keys(json.entries as JsonObject).length);
  rec.add({ step: STEP, kind: "mechanical", path: "/data", before: undefined, after: undefined, specRef: "references/app-readers.md, ST-WI",
    message: "Read as SillyTavern World Info, as SillyTavern turns a world into a card's lorebook" });
  const book: JsonObject = {};
  const stem = fileName === undefined ? undefined : fileName.replace(/^.*[\\/]/, "").replace(/\.[^.]*$/, "");
  if (stem !== undefined) book.name = stem;
  book.extensions = {};
  // Step 2: originalData (the card's book as it was) and every other top-level key are left out.
  for (const [k, v] of Object.entries(json)) {
    if (k === "entries" || !present(v)) continue;
    keepOriginal(book, pointer(k), clone(v));
    if (k === "originalData") continue;
    refLoss(rec, pointer(k), 2);
    rec.add({ step: STEP, kind: "loss", path: pointer("data", "extensions", "ccedit", "original", pointer(k)), before: v, after: undefined, specRef: REF(2),
      message: `The World Info file's ${k} is not part of a SillyTavern lorebook; it is kept in extensions.ccedit.original.` }, { paired: true });
  }
  // Steps 3 and 4: the entries in JavaScript's key order; null values skipped, other non-objects dropped.
  const entries: JsonObject[] = [];
  for (const [key, e] of Object.entries(json.entries as JsonObject)) {
    if (e === null) continue;
    if (!isObject(e)) {
      refLoss(rec, pointer("entries", key), 4);
      keepOriginal(book, pointer("entries", key), clone(e));
      rec.add({ step: STEP, kind: "loss", path: pointer("data", "extensions", "ccedit", "original", pointer("entries", key)), before: e, after: undefined, specRef: REF(4),
        message: `World Info entry ${JSON.stringify(key)} isn't an object and is left out; it is kept in extensions.ccedit.original.` }, { paired: true });
      continue;
    }
    entries.push(entry(e, `/data/entries/${entries.length}`, pointer("entries", key), rec));
  }
  book.entries = entries;
  return { spec: "lorebook_v3", data: book };
}
