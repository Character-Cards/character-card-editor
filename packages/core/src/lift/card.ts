import {
  clone, deepEqual, dictOf, indexedNulls, INDEXED_LISTS, isObject, listed, own, withoutNulls, type Json, type JsonObject,
} from "../json.ts";
import { pointer, setOrRemove } from "../patch.ts";
import { keepOriginal, keepOriginalOnce, Recorder, refuseLosses } from "../recorder.ts";
import { macros, parseNumber } from "../text.ts";
import { normalizeTag, repairCard } from "./lossless.ts";
import { isLanguageTag } from "../validate/pattern.ts";
import { convertBook } from "./book.ts";
import { liftedNotes, readPov } from "./pov.ts";
import { detect } from "../detect.ts";
import { v4Valid } from "../validate/schema.ts";
import { noteCard, sourceAssetIndex } from "./schema-drops.ts";
import { v3SchemaPass } from "./v3-schema.ts";
import { refuseWrongItems, wrongItems } from "./wrong-items.ts";
import { checkDepth, checkItems, formAsRead } from "../container/safe.ts";
import { keptText } from "../finite.ts";
import { readFinite } from "./read-finite.ts";
import type { SourceForm, UpgradeReport } from "../model.ts";
import { ValueMap } from "../name-map.ts";

export const V4_STANDARD = ["narration", "user_pov", "depth_prompt", "rating", "license", "talkativeness"] as const;
const STANDARD_EXT = new Set<string>([...V4_STANDARD, "localizations", "asset_info"]);
export const V4_FIELDS = new Set([
  "name", "nickname", "creator", "character_version", "tags", "source", "creation_date", "modification_date",
  "description", "personality", "scenario", "mes_example", "system_prompt", "post_history_instructions",
  "depth_prompt", "first_mes", "alternate_greetings", "group_only_greetings", "creator_notes", "rating", "license",
  "content_warnings", "characters_adult", "narration", "user_pov", "talkativeness", "appearance", "picture_prompt",
  "voice", "language", "localizations", "assets", "character_book", "scripts", "variables", "extensions",
]);
const STRING_DEFAULTS = [
  "name", "creator", "character_version", "description", "personality", "scenario", "mes_example", "system_prompt",
  "post_history_instructions", "first_mes", "creator_notes",
];
const LIST_DEFAULTS = ["tags", "alternate_greetings", "group_only_greetings"];
export const MACRO_TEXTS = [
  "description", "personality", "scenario", "mes_example", "system_prompt", "post_history_instructions", "first_mes", "appearance",
];
const V1_FIELDS = ["name", "description", "personality", "scenario", "first_mes", "mes_example"];
/** The top-level keys of a V2, V3 or V4 card file the converter defines; any other is kept (F10). */
const WRAPPER_KEYS = ["spec", "spec_version", "data"];

/** The required fields (§2.3) a V1 card lacks, with their defaults: the five texts of the six V1 fields when the card
 * leaves them out (Appendix D: "the remaining required fields get their defaults"), then the V2 ones. */
const V1_DEFAULTS: readonly (readonly [string, () => Json])[] = [
  ["description", () => ""], ["personality", () => ""], ["scenario", () => ""], ["first_mes", () => ""], ["mes_example", () => ""],
  ["extensions", () => ({})], ["creator", () => ""], ["character_version", () => ""], ["system_prompt", () => ""],
  ["post_history_instructions", () => ""], ["creator_notes", () => ""], ["tags", () => []], ["alternate_greetings", () => []],
];

/** The required fields a V1 file with data holds data to (packages/CHOICES.md, "V1 with `data`"), with their
 * defaults, in the reference's order: the six V1 fields, then the rest V3 requires. */
const V1_DATA_DEFAULTS: readonly (readonly [string, () => Json])[] = [
  ...V1_FIELDS.map((k) => [k, () => ""] as const),
  ["creator_notes", () => ""], ["system_prompt", () => ""], ["post_history_instructions", () => ""], ["creator", () => ""],
  ["character_version", () => ""], ["alternate_greetings", () => []], ["tags", () => []], ["extensions", () => ({})],
];

/** A V1 file with data: each required field of data that is missing or null gets its default, unreported; one of
 * another type gets its default, kept in extensions.ccedit and reported dropped at /data/<field> (§2.3, Appendix D). */
function v1DataDefaults(data: JsonObject, rec: Recorder): void {
  const defaulted: string[] = [];
  const wrong: [string, Json][] = [];
  for (const [k, make] of V1_DATA_DEFAULTS) {
    const v = data[k];
    const d = make();
    const same = typeof d === "string" ? typeof v === "string" : Array.isArray(d) ? Array.isArray(v) : isObject(v);
    if (same) continue;
    if (v !== undefined && v !== null) {
      wrong.push([k, v]);
      rec.specLoss(`/data/${k}`, "dropped", "Appendix D");
      rec.add({ step: "v1-to-v2", kind: "loss", path: `/data/${k}`, before: v, after: d, specRef: "App. D, §2.3",
        message: `data.${k} was of the wrong type and was given its default. The value is kept in extensions.ccedit.` });
    } else defaulted.push(k);
    own(data, k, d);
  }
  // Kept once every field is read: keeping one makes data.extensions an object, which a wrong-typed one isn't.
  for (const [k, v] of wrong) keepOriginal(data, `/data/${k}`, v);
  if (defaulted.length) {
    rec.add({ step: "defaults", kind: "mechanical", path: "/data", before: undefined,
      after: Object.fromEntries(defaulted.map((k) => [k, data[k]!])), specRef: "§2.3, App. D",
      message: `Missing required fields were given their defaults: ${defaulted.join(", ")}.` });
  }
}

/** Appendix D, V1: the six fields into data, the remaining required fields defaulted, the V2 steps after. Any other
 * top-level field is dropped, kept in extensions.ccedit, and reported. */
function v1AsV3(card: JsonObject, rec: Recorder): JsonObject {
  const data: JsonObject = {};
  for (const [k, v] of Object.entries(card)) {
    if (V1_FIELDS.includes(k)) {
      if (typeof v === "string" || v === null) own(data, k, clone(v));
      else {
        // packages/CHOICES.md, "V1 fields": one of the wrong type is read as absent, becomes "", reported dropped.
        own(data, k, "");
        keepOriginal(data, pointer(k), clone(v));
        rec.specLoss(pointer(k), "dropped", "Appendix D");
        rec.add({ step: "v1-to-v2", kind: "loss", path: `/data/${k}`, before: v, after: "", specRef: "App. D, §2.3",
          message: `The V1 field ${k} wasn't text and was read as empty. The value is kept in extensions.ccedit.` });
      }
    } else {
      keepOriginal(data, pointer(k), clone(v));
      rec.specLoss(pointer(k), "dropped", "Appendix D");
    }
  }
  rec.add({ step: "v1-to-v2", kind: "mechanical", path: "/data", before: undefined, after: undefined, specRef: "App. D",
    message: "A V1 card: its six fields were moved into data; any other top-level keys are kept in extensions.ccedit." });
  const defaulted: string[] = [];
  for (const [k, make] of V1_DEFAULTS) {
    if (Object.hasOwn(data, k)) continue;
    own(data, k, make());
    defaulted.push(k);
  }
  if (defaulted.length) {
    rec.add({ step: "defaults", kind: "mechanical", path: "/data", before: undefined,
      after: Object.fromEntries(defaulted.map((k) => [k, data[k]!])), specRef: "§2.3, §5",
      message: `Missing required fields were given their defaults: ${defaulted.join(", ")}.` });
  }
  data.group_only_greetings = [];
  return { spec: "chara_card_v3", spec_version: "3.0", data };
}

/** Appendix D, V2 (also a V1 file that has a data object, and a V2 label with 3.1's keys): `spec` and `spec_version`
 * relabelled, group_only_greetings added, use_regex: false on each lorebook entry without one; the rest copied. A
 * top-level field that differs from data's is dropped, kept in extensions.ccedit, and reported. */
function v2AsV3(card: JsonObject, rec: Recorder, inLift: boolean, deferred?: [string, Json][]): JsonObject {
  const data = clone(dictOf(card.data));
  // The values this step replaces, each kept once, when the step is done. In the lift, data.extensions of the wrong type
  // is read as {} first (§2.3, as the lift does later), so that keeping a value doesn't hide that loss; a null one is
  // absent and gets its default unreported. Appendix D alone (appendixD, as toV3) hands them to `deferred`: it keeps
  // them after its V3 schema pass has read data.extensions, and only in an extensions object the card then has.
  const pending: [string, Json][] = deferred ?? [];
  const keepV2 = (at: string, v: Json) => pending.push([at, v]);
  const flush = () => {
    if (pending.length === 0 || deferred !== undefined) return;
    if (inLift && data.extensions === null) delete data.extensions;
    if (inLift) ensureExtensions(data, rec, "/data");
    if (isObject(data.extensions)) for (const [at, v] of pending) keepOriginalOnce(data, at, v);
  };
  if (card.data !== undefined && !isObject(card.data)) {
    // packages/CHOICES.md, "`data` not an object": read as {}, the value reported dropped (Appendix D).
    keepV2("/data", clone(card.data));
    rec.specLoss("/data", "dropped", "Appendix D");
    rec.add({ step: "v2-to-v3", kind: "loss", path: "/data", before: card.data, after: {}, specRef: "App. D, §2.3",
      message: "The card's data wasn't an object and was read as empty. The value is kept in extensions.ccedit." });
  }
  const labelled = card.spec !== undefined && card.spec !== null;
  if (!labelled) v1DataDefaults(data, rec);
  const had = data.group_only_greetings;
  const added = !Array.isArray(had);
  if (added) {
    // packages/CHOICES.md, "V2": a null one is absent, and is added as [] without a report.
    if (had !== undefined && had !== null) {
      // Not a list: it is replaced, so the value is kept and the loss recorded.
      keepV2("/data/group_only_greetings", had);
      rec.specLoss("/data/group_only_greetings", "dropped", "Appendix D");
      rec.add({ step: "v2-to-v3", kind: "loss", path: "/data/group_only_greetings", before: had, after: [], specRef: "App. D",
        message: "group_only_greetings wasn't a list and was replaced by an empty one. The value is kept in extensions.ccedit." });
    }
    data.group_only_greetings = [];
  }
  const book = data.character_book;
  let regexAdded = 0;
  if (isObject(book) && Array.isArray(book.entries)) {
    book.entries.forEach((e, i) => {
      if (!isObject(e)) return;
      // packages/CHOICES.md, "V2": a null use_regex is absent; one that is no boolean becomes false and is reported.
      const v = e.use_regex;
      if (v === undefined || v === null) {
        e.use_regex = false;
        regexAdded++;
      } else if (typeof v !== "boolean") {
        const at = `/data/character_book/entries/${i}/use_regex`;
        keepV2(at, v);
        rec.specLoss(at, "dropped", "Appendix D");
        rec.add({ step: "v2-to-v3", kind: "loss", path: at, before: v, after: false, specRef: "App. D",
          message: `A lorebook entry's use_regex wasn't true or false and was read as false. The value is kept in extensions.ccedit.` });
        e.use_regex = false;
      }
    });
  }
  const did = [added ? "group_only_greetings was added" : "", regexAdded ? `use_regex: false was added to ${regexAdded} lorebook entries` : ""].filter(Boolean);
  rec.add({ step: "v2-to-v3", kind: "info", path: "/data", before: undefined, after: undefined, specRef: "App. D",
    message: `A V2 card was read as V3${did.length ? `: ${did.join(", and ")}` : ""}.` });
  flush();
  // packages/CHOICES.md, "V2" and "Top-level keys": Appendix D copies a V2 card's other top-level keys, and §13.2
  // step 1 drops each of them (the V1 fields SillyTavern repeats included). A V1 file with data: Appendix D drops
  // each top-level value that differs from data's.
  if (labelled && inLift) keepTopLevel(card, data, rec, "§13.2 step 1", true);
  else if (labelled) {
    // Appendix D alone (as the reference's toV3): "what isn't mentioned is copied as it is", with no report.
    const out: JsonObject = { spec: "chara_card_v3", spec_version: "3.0" };
    for (const [k, v] of Object.entries(card)) if (!WRAPPER_KEYS.includes(k)) own(out, k, clone(v));
    out.data = data;
    return out;
  } else keepTopLevel(card, data, rec, "Appendix D");
  return { spec: "chara_card_v3", spec_version: "3.0", data };
}

/** Appendix D: a V1 or V2 card as the V3 card it describes (`chara_card_v3`, `"3.0"`). Any other input is returned
 * unchanged. */
export function appendixD(input: unknown): { doc: JsonObject; report: UpgradeReport } {
  // In toV3's order, so that the first error is its own: the item limits of a V1 or V2 card as given, then the depth,
  // then the numbers that aren't finite (read as absent and reported, CHOICES.md "Conversion, numbers"), and the form
  // of the copy (a `spec` that is no finite number is absent there), then the wrong items of its lists.
  // The form as toV3 reads it for the item limits (versionAsRead): a `spec` that is no finite number is absent, so
  // `{spec: 1e400, name, data}` is a V1 card, counted as the converter that reads it counts it.
  const given = formAsRead(input);
  // packages/CHOICES.md, "Conversion, item limits" and "Loss reports", as toV3: a V1 or V2 card past an item limit is
  // refused before anything is built for an item, and the record refuses past the loss budget.
  if (given === "v1" || given === "v2" || given === "v2-labelled+3.1") checkItems(input);
  checkDepth(input);
  const rec = new Recorder({ budget: true });
  const { json, found } = readFinite(input, rec);
  const detected = detect(json);
  const converted = detected.form === "v1" || detected.form === "v2" || detected.form === "v2-labelled+3.1";
  // "Loss reports": a list of more wrong items than a report holds is refused before a loss is built (RESULT.audit7 P4).
  if (converted) refuseWrongItems(json as Json, true);
  const deferred: [string, Json][] = [];
  const doc = appendixDWith(json as JsonObject, detected.form, rec, false, deferred);
  // packages/CHOICES.md, "Appendix D, schema": the V3 card of a V1 or V2 card is held to V3's schema (v3-schema.ts).
  if (converted) v3SchemaPass(doc, rec);
  // The V2 step's originals, after the pass (which keeps its own, a wrong-typed extensions among them): each once, in
  // the extensions object the card now has, if any.
  const data = doc.data;
  if (isObject(data) && isObject(data.extensions)) for (const [at, v] of deferred) keepOriginalOnce(data, at, v);
  // The numbers that aren't finite, as their text, keyed by their pointer from the source root: also only in an
  // extensions object the card has.
  if (isObject(data) && isObject(data.extensions)) for (const [at, n] of found) keepOriginalOnce(data, at, keptText(n));
  return { doc, report: { form: detected.form, specVersion: detected.specVersion, changes: rec.changes, specLosses: rec.sortedSpecLosses() } };
}

/** appendixD inside a lift (`inLift`, the default): the changes and losses go to the lift's recorder, and a V2 card's
 * top-level keys are reported as §13.2 step 1 drops them. */
export function appendixDWith(card: JsonObject, form: SourceForm, rec: Recorder, inLift = true, deferred?: [string, Json][]): JsonObject {
  if (form === "v1") return v1AsV3(card, rec);
  if (form === "v2" || form === "v2-labelled+3.1") return v2AsV3(card, rec, inLift, deferred);
  return clone(card);
}

/** F10: top-level keys of the source file that the converter doesn't define are kept under `holder`'s
 * extensions.ccedit.original, keyed by their pointer from the source root, and recorded as a loss. A V1 field
 * that repeats its data counterpart (SillyTavern's V2 duplicates) is only noted: its value is data's.
 * `rule` names the spec loss; with `all` every key is reported, a repeated one too (§13.2 step 1, §13.4). With a
 * rule and no `spec` (a V1 file with data, Appendix D), every key but `data` counts, and one repeating data's is
 * not reported. */
export function keepTopLevel(src: JsonObject, holder: JsonObject, rec: Recorder, rule?: string, all = false): void {
  const srcData = dictOf(src.data);
  const v1Data = rule !== undefined && !all && (src.spec === undefined || src.spec === null);
  const same: string[] = [];
  for (const k of Object.keys(src)) {
    if (v1Data ? k === "data" : WRAPPER_KEYS.includes(k)) continue;
    if ((v1Data || V1_FIELDS.includes(k)) && Object.hasOwn(srcData, k) && deepEqual(src[k], srcData[k])) {
      same.push(k);
      if (all && rule) rec.specLoss(pointer(k), "dropped", rule);
      continue;
    }
    keepOriginal(holder, pointer(k), clone(src[k]!));
    if (rule) rec.specLoss(pointer(k), "dropped", rule);
    rec.add({ step: "unknown-keys", kind: "loss", path: pointer(k), before: src[k]!, after: undefined, specRef: "§13.2",
      message: `The top-level key ${k} has no place in V4 and was removed. It is kept in extensions.ccedit.` });
  }
  if (same.length) {
    rec.add({ step: "unknown-keys", kind: "info", path: "/data", before: undefined, after: undefined, specRef: "App. D",
      message: `Top-level keys that repeat data's own were ignored: ${same.join(", ")}.` });
  }
}

/** Where each converted data object's fields sit in the source file: "/data", or "" for a V1 card. */
const BASE = new WeakMap<JsonObject, string>();
/** keepOriginal for a card's data, keyed from the SOURCE ROOT: `rel` is the pointer inside the data object. */
function keep(data: JsonObject, rel: string, value: Json): void {
  keepOriginal(data, (BASE.get(data) ?? "/data") + rel, value);
}

/** The card's data copied, with nulls of fields V4 defines dropped (§2.3). */
function copyData(src: JsonObject, rec: Recorder, base: string): JsonObject {
  const data: JsonObject = {};
  BASE.set(data, base);
  noteCard(data, base, undefined, src.assets);
  const nulls: string[] = [];
  for (const [k, v] of Object.entries(src)) {
    if (v === null && V4_FIELDS.has(k)) nulls.push(k);
    else own(data, k, clone(v));
  }
  if (nulls.length) {
    rec.add({ step: "nulls-and-types", kind: "info", path: "/data", before: undefined, after: undefined, specRef: "§2.3",
      message: `Null fields were read as absent: ${nulls.join(", ")}.` });
  }
  return data;
}

/** data.extensions as an object; returns whether it was missing. `base` (V3 conversion only): where data sits in the
 * source, for the spec loss (packages/CHOICES.md, "Wrong types"). */
function ensureExtensions(data: JsonObject, rec: Recorder, base?: string): boolean {
  const ext0 = data.extensions;
  if (isObject(ext0)) return false;
  data.extensions = {};
  if (ext0 === undefined) return true;
  keep(data, "/extensions", ext0);
  if (base !== undefined) rec.specLoss(`${base}/extensions`, "dropped", "§2.3");
  rec.add({ step: "nulls-and-types", kind: "loss", path: "/data/extensions", before: ext0, after: {}, specRef: "§2.3",
    message: "The card's extensions weren't an object and were read as empty." });
  return false;
}

/** card_v4.py:291-302: greetings keep their indexes; nulls out of V4 fields; required fields defaulted. `base` (V3
 * conversion only, not a V4 reader's repair): where data sits in the source, for the spec losses of packages/CHOICES.md,
 * "Wrong types": each replaced or removed value, rule §2.3, an item at its index in the input (nulls counted). */
function tidy(data: JsonObject, rec: Recorder, defaulted: string[], base?: string): void {
  const rawLists = new Map(LIST_DEFAULTS.map((key) => [key, data[key]]));
  for (const key of INDEXED_LISTS) {
    const v = data[key];
    if (Array.isArray(v)) data[key] = v.map((x) => (x === null ? "" : x));
  }
  for (const key of V4_FIELDS) {
    if (key === "extensions" || key === "character_book" || !(key in data)) continue;
    data[key] = withoutNulls(data[key]!);
  }
  const lose = (rel: string) => {
    if (base !== undefined) rec.specLoss(`${base}${rel}`, "dropped", "§2.3");
  };
  const wrong = (key: string, value: Json) => {
    keep(data, `/${key}`, value);
    rec.add({ step: "nulls-and-types", kind: "loss", path: `/data/${key}`, before: value, after: data[key]!, specRef: "§2.3",
      message: `${key} wasn't the right kind of value and was read as absent.` });
  };
  for (const key of STRING_DEFAULTS) {
    const v = data[key];
    if (typeof v === "string") continue;
    data[key] = "";
    if (v === undefined) defaulted.push(key);
    else {
      wrong(key, v);
      lose(`/${key}`);
    }
  }
  for (const key of LIST_DEFAULTS) {
    const v = data[key];
    if (Array.isArray(v)) {
      const raw = rawLists.get(key);
      // Before anything is built for the list: more wrong items than a report holds (RESULT.audit7 P4).
      if (Array.isArray(raw) && base !== undefined) refuseLosses(wrongItems(raw));
      // packages/CHOICES.md, "Wrong types": in `tags` only the strings stay; in the greeting lists an item that is not
      // a string becomes "", so it keeps its place (a locale's greetings follow these by index, §6.2).
      const kept = key === "tags" ? v.filter((x) => typeof x === "string") : v.map((x) => (typeof x === "string" ? x : ""));
      data[key] = kept;
      if (!deepEqual(kept, v)) wrong(key, v);
      if (Array.isArray(raw) && base !== undefined) raw.forEach((x, i) => x !== null && typeof x !== "string" && lose(`/${key}/${i}`));
      continue;
    }
    data[key] = [];
    if (v === undefined) defaulted.push(key);
    else {
      wrong(key, v);
      lose(`/${key}`);
    }
  }
  if (defaulted.length) {
    rec.add({ step: "defaults", kind: "mechanical", path: "/data", before: undefined,
      after: Object.fromEntries(defaulted.map((k) => [k, data[k]!])), specRef: "§2.3, §5",
      message: `Missing required fields were given their defaults: ${defaulted.join(", ")}.` });
  }
}

/** §13.2 step 4, shared by V3 conversion and V4 reading. `locales` is filled in place. */
function liftNotes(data: JsonObject, locales: JsonObject, rec: Recorder, base = "/data", repair = true): void {
  if (!("creator_notes_multilingual" in data)) return;
  const notes = data.creator_notes_multilingual!;
  delete data.creator_notes_multilingual;
  if (notes === null) {
    rec.add({ step: "nulls-and-types", kind: "info", path: "/data", before: undefined, after: undefined, specRef: "§2.3",
      message: "A null creator_notes_multilingual was read as absent." });
    return;
  }
  if (!isObject(notes)) {
    // packages/CHOICES.md, "`creator_notes_multilingual`": a map that is not an object is removed without a report.
    keep(data, "/creator_notes_multilingual", notes);
    rec.add({ step: "notes-multilingual", kind: "loss", path: "/data", before: notes, after: undefined, specRef: "§13.2 step 4, §2.3",
      message: "creator_notes_multilingual wasn't a map of languages and was removed. It is kept in extensions.ccedit." });
    return;
  }
  if (Object.keys(locales).length === 0) {
    const ownLang = typeof data.language === "string" ? data.language.split("-")[0] : undefined;
    const lifted = liftedNotes(notes, ownLang);
    {
      // packages/CHOICES.md, "Step 3, schema": a key that is no language tag makes no locale (V4 keys locales by tag,
      // §6.2), reported dropped by §13.2 step 4; its text is kept. (Extras on, the loss is recorded as a change only.)
      for (const [tag, loc] of Object.entries(lifted.locales)) {
        if (v4Valid("#/$defs/LanguageTag", tag)) continue;
        delete lifted.locales[tag];
        // Extras on, a key a tag repair fixes (fr_FR) is renamed first (phase 16) unless the fixed tag is taken.
        const fixed = repair ? normalizeTag(tag) : undefined;
        if (fixed !== undefined && !Object.hasOwn(lifted.locales, fixed) && !Object.hasOwn(locales, fixed)) {
          lifted.locales[fixed] = loc;
          keep(data, `/creator_notes_multilingual${pointer(tag)}`, (loc as JsonObject).creator_notes!);
          rec.add({ step: "notes-multilingual", kind: "mechanical", path: `/data/localizations${pointer(fixed)}`, before: tag, after: fixed,
            specRef: "§13 phase 16", message: `creator_notes_multilingual's key ${JSON.stringify(tag)} was written as the language tag ${fixed}. The original is kept in extensions.ccedit.` });
          continue;
        }
        const text = (loc as JsonObject).creator_notes!;
        keep(data, `/creator_notes_multilingual${pointer(tag)}`, text);
        if (!repair) rec.specLoss(`${base}/creator_notes_multilingual${pointer(tag)}`, "dropped", "§13.2 step 4");
        rec.add({ step: "notes-multilingual", kind: "loss", path: "/data/localizations", before: { [tag]: text }, after: undefined,
          specRef: "§13.2 step 4, §6.2", message: `creator_notes_multilingual's key ${JSON.stringify(tag)} isn't a language tag, so it made no locale. Its text is kept in extensions.ccedit.` });
      }
    }
    Object.assign(locales, lifted.locales);
    if (lifted.shown !== undefined && lifted.shown !== data.creator_notes) {
      // The text a reader of the map showed replaces creator_notes, which that reader never showed.
      if (typeof data.creator_notes === "string" && data.creator_notes !== "") {
        keep(data, "/creator_notes", data.creator_notes);
        rec.specLoss(`${base}/creator_notes`, "dropped", "§13.2 step 4");
      }
      data.creator_notes = lifted.shown;
    }
    rec.add({ step: "notes-multilingual", kind: "mechanical", path: "/data/localizations", before: notes, after: lifted.locales,
      specRef: "§13.2 step 4", message: "creator_notes_multilingual became locales holding creator_notes." });
  } else {
    keep(data, "/creator_notes_multilingual", notes);
    // An empty map loses nothing, and is removed unreported.
    if (Object.keys(notes).length > 0) rec.specLoss(`${base}/creator_notes_multilingual`, "dropped", "§13.2 step 4");
    rec.add({ step: "notes-multilingual", kind: "loss", path: "/data", before: notes, after: undefined, specRef: "§13.2 step 4",
      message: "creator_notes_multilingual was removed: the card has locales, and a reader of such a card doesn't read the map." });
  }
}

function placeAssetInfo(data: JsonObject, info: Json | undefined, rec: Recorder, base = "/data"): void {
  const assets = Array.isArray(data.assets) ? data.assets : [];
  assets.forEach((a, i) => {
    if (isObject(a) && a.type === "x-risu-asset") {
      a.type = "inline";
      rec.add({ step: "assets", kind: "mechanical", path: `/data/assets/${i}/type`, before: "x-risu-asset", after: "inline",
        specRef: "§7.3, §13.2 step 5", message: "The legacy asset type x-risu-asset is written inline." });
    }
  });
  if (info === undefined) return;
  const unplaced: Json[] = Array.isArray(info) ? [] : [info];
  const lose = (i: number) => rec.specLoss(`${base}/extensions/asset_info/${i}`, "dropped", "§13.3");
  // packages/CHOICES.md, "`asset_info`": one that is not an array is reported dropped, as an item that matches no asset
  // is. A null item is read as absent and keeps the next item's index.
  if (!Array.isArray(info)) rec.specLoss(`${base}/extensions/asset_info`, "dropped", "§13.3");
  // The first asset of each name and type, found once, so each item costs a lookup and not a scan of the assets (the
  // reference's byName, RESULT.audit5 F4). Types are compared after x-risu-asset became inline, above.
  const byName = new ValueMap<ValueMap<number>>();
  assets.forEach((a, n) => {
    if (!isObject(a)) return;
    let types = byName.get(a.name);
    if (types === undefined) byName.set(a.name, (types = new ValueMap()));
    if (!types.has(a.type)) types.set(a.type, n);
  });
  // packages/CHOICES.md, "A 3.1 key over a V3 field": a lang or variant_of the asset has already, and that an item
  // replaces with another value, is reported dropped where the input has it (RESULT.audit7 V4): on the asset, at its
  // index in the input, or on the earlier item that gave it. The value is kept.
  const sourceIndex = sourceAssetIndex(data, assets);
  const from = new Map<JsonObject, { lang?: string; variant_of?: string }>();
  const set = (asset: JsonObject, n: number, field: "lang" | "variant_of", value: string, rel: string): void => {
    let given = from.get(asset);
    if (given === undefined) from.set(asset, (given = {}));
    if (Object.hasOwn(asset, field) && !deepEqual(asset[field]!, value)) {
      const at = given[field] ?? `/assets/${sourceIndex(n)}/${field}`;
      keep(data, at, clone(asset[field]!));
      rec.specLoss(`${base}${at}`, "dropped", "§13.3");
      rec.add({ step: "v31-keys", kind: "loss", path: `/data/assets/${n}/${field}`, before: asset[field]!, after: value, specRef: "§13.3",
        message: `The asset's ${field} was replaced by an asset_info item's. The value it had is kept in extensions.ccedit.` }, { paired: true });
    }
    asset[field] = value;
    given[field] = rel;
  };
  for (const [i, raw] of listed(info).entries()) {
    if (raw === null) continue;
    const about = withoutNulls(raw);
    if (!isObject(about)) {
      unplaced.push(about);
      lose(i);
      continue;
    }
    const kind = about.type === "x-risu-asset" ? "inline" : about.type;
    const index = byName.get(about.name)?.get(kind) ?? -1;
    if (index < 0) {
      unplaced.push(about);
      lose(i);
      continue;
    }
    const asset = assets[index] as JsonObject;
    if (typeof about.lang === "string") {
      // packages/CHOICES.md, "Step 3, schema": a lang that is no language tag is not moved, and is reported dropped
      // where the input has it (RESULT.audit6 L5).
      if (isLanguageTag(about.lang)) set(asset, index, "lang", about.lang, `/extensions/asset_info/${i}/lang`);
      else {
        keep(data, `/extensions/asset_info/${i}/lang`, about.lang);
        rec.specLoss(`${base}/extensions/asset_info/${i}/lang`, "dropped", "§13.3");
        rec.add({ step: "v31-keys", kind: "loss", path: `/data/assets/${index}/lang`, before: about.lang, after: undefined, specRef: "§13.3, §2.3",
          message: `The asset_info lang ${JSON.stringify(about.lang.length > 60 ? `${about.lang.slice(0, 57)}...` : about.lang)} is no language tag and was dropped. It is kept in extensions.ccedit.` });
      }
    }
    if (typeof about.variant_of === "string") set(asset, index, "variant_of", about.variant_of, `/extensions/asset_info/${i}/variant_of`);
    rec.add({ step: "v31-keys", kind: "mechanical", path: `/data/assets/${index}`, before: about, after: asset, specRef: "§13.3",
      message: "An asset_info item became lang and variant_of on its asset." });
  }
  if (unplaced.length) {
    // One that is not an array is kept as it was; of an array, the items that were left out.
    keep(data, "/extensions/asset_info", Array.isArray(info) ? unplaced : info);
    rec.add({ step: "v31-keys", kind: "loss", path: "/data/assets", before: unplaced, after: undefined, specRef: "§13.3",
      message: "asset_info items that name no asset of the card were dropped." });
  }
}

/** A moved 3.1 key as its V4 field holds it after §13.3 reads it (readFieldsValid): talkativeness between 0 and 1, a
 * depth_prompt's depth rounded down and at least 0 (one that is not a number left out), its prompt defaulted. */
function movedAsRead(key: string, read: Json): Json {
  if (key === "talkativeness" && typeof read === "number") return Math.min(1, Math.max(0, read));
  if (key !== "depth_prompt" || !isObject(read)) return read;
  const dp: JsonObject = { ...read };
  if (typeof dp.depth === "number") dp.depth = Math.max(0, Math.floor(dp.depth));
  else delete dp.depth;
  if (dp.prompt === undefined) dp.prompt = "";
  return dp;
}

/** §13.3: `talkativeness` and `depth_prompt` as V4 reads them (§5.2, §5.5). `std` holds the 3.1 keys that moved: a
 * value moved from extensions is read as toV4 reads it, its loss pointed where it came from, extras or not. The card's
 * own fields toV4 copies as they are (packages/CHOICES.md, "3.1 keys of the wrong type"; only a missing
 * `depth_prompt.prompt` is filled, "Required defaults"). ccedit's extra: they are made valid too, the original kept
 * and the change recorded, with no spec loss (the base path loses nothing). */
function readFieldsValid(data: JsonObject, std: JsonObject, rec: Recorder, base: string, extras: boolean): void {
  const talkMoved = std.talkativeness !== undefined;
  const talk = data.talkativeness;
  if (talk !== undefined && (talkMoved || extras)) {
    // Kept where the value came from: 3.1's extensions key (which wins), or the card's own field.
    const talkFrom = talkMoved ? "/extensions/talkativeness" : "/talkativeness";
    const n = typeof talk === "number" ? talk : typeof talk === "string" ? parseNumber(talk) : undefined;
    if (n === undefined || !Number.isFinite(n)) {
      keep(data, talkFrom, talk);
      delete data.talkativeness;
      rec.add({ step: "v31-keys", kind: "loss", path: "/data/talkativeness", before: talk, after: undefined,
        specRef: "§13.3, §5.5", message: `talkativeness ${JSON.stringify(talk)} isn't a number and was dropped. It is kept in extensions.ccedit.` });
    } else {
      const valid = Math.min(1, Math.max(0, n));
      if (valid !== talk) {
        keep(data, talkFrom, talk);
        data.talkativeness = valid;
        rec.add({ step: "v31-keys", kind: "mechanical", path: "/data/talkativeness", before: talk, after: valid, specRef: "§13.3, §5.5",
          message: valid === n
            ? `talkativeness ${JSON.stringify(talk)} was read as the number ${valid}.`
            : `talkativeness ${JSON.stringify(talk)} was made ${valid}: V4 reads a value below 0 as 0 and one above 1 as 1.` });
      }
    }
  }
  const dp = data.depth_prompt;
  if (dp === undefined) return;
  const dpMoved = std.depth_prompt !== undefined;
  if (!isObject(dp)) {
    // Only the card's own can be other than an object here (read31Key drops a moved one).
    if (extras) {
      keep(data, "/depth_prompt", dp);
      delete data.depth_prompt;
      rec.add({ step: "v31-keys", kind: "loss", path: "/data/depth_prompt", before: dp, after: undefined, specRef: "§5.2, §2.3",
        message: "depth_prompt wasn't an object and was dropped. It is kept in extensions.ccedit." });
    }
    return;
  }
  if (!dpMoved && !extras) {
    if (dp.prompt === undefined) data.depth_prompt = { ...dp, prompt: "" };
    return;
  }
  const from = dpMoved ? "/extensions/depth_prompt" : "/depth_prompt";
  const next: JsonObject = { ...dp };
  if (dp.prompt === undefined) next.prompt = "";
  else if (typeof dp.prompt !== "string" && extras) {
    keep(data, `${from}/prompt`, dp.prompt);
    rec.add({ step: "v31-keys", kind: "loss", path: "/data/depth_prompt/prompt", before: dp.prompt, after: "", specRef: "§13.3, §5.2",
      message: "depth_prompt.prompt wasn't text and was replaced by an empty prompt; the original is kept in extensions.ccedit." });
    next.prompt = "";
  }
  const depth = dp.depth;
  if (depth !== undefined) {
    if (typeof depth !== "number") {
      // §5.2: a depth that is not a number is read as the default (4); the key is left out so the default applies.
      keep(data, `${from}/depth`, depth);
      delete next.depth;
      if (dpMoved) rec.specLoss(`${base}${from}/depth`, "dropped", "§13.3");
      rec.add({ step: "v31-keys", kind: "loss", path: "/data/depth_prompt/depth", before: depth, after: undefined, specRef: "§13.3, §5.2",
        message: "depth_prompt.depth wasn't a number and was dropped; V4 reads it as the default, 4." });
    } else {
      const whole = Math.floor(depth);
      const valid = whole < 0 ? 0 : whole;
      if (valid !== depth) {
        keep(data, `${from}/depth`, depth);
        next.depth = valid;
        if (dpMoved && whole !== depth) rec.specLoss(`${base}${from}/depth`, "changed", "§13.3");
        rec.add({ step: "v31-keys", kind: "mechanical", path: "/data/depth_prompt/depth", before: depth, after: valid, specRef: "§13.3, §5.2",
          message: `depth_prompt.depth ${depth} was made ${valid}: V4 rounds it down, and reads a negative one as 0.` });
      }
    }
  }
  data.depth_prompt = next;
}

/** A V3 card's extensions.depth_prompt as the lift writes it in V4's depth_prompt (readFieldsValid's repairs, as a
 * moved 3.1 key), or undefined when the lift would drop it. Nothing is recorded. */
export function depthPromptAsLifted(dp: Json): Json | undefined {
  const data: JsonObject = { depth_prompt: clone(dp) };
  readFieldsValid(data, { depth_prompt: dp }, new Recorder(), "/data", true);
  return data.depth_prompt;
}

/** `base` is where the card's data sits in the source file ("/data", or "" for a V1 card), for spec losses. */
function convertCardBook(data: JsonObject, rec: Recorder, fromV4: boolean, base = "/data", extras = true, lossless = extras): void {
  const book = data.character_book;
  if (isObject(book)) data.character_book = convertBook(book, rec, "/data/character_book", fromV4, `${base}/character_book`, extras, lossless);
  else if (book !== undefined) {
    keep(data, "/character_book", book);
    delete data.character_book;
    // packages/CHOICES.md, "Step 3, schema": a lorebook of the wrong type is dropped and reported (§2.3).
    if (!fromV4) rec.specLoss(`${base}/character_book`, "dropped", "§2.3");
    rec.add({ step: "nulls-and-types", kind: "loss", path: "/data/character_book", before: book, after: undefined, specRef: "§2.3",
      message: "character_book wasn't an object and was dropped." });
  }
}

/** §13.3 (packages/CHOICES.md, "3.1 keys of the wrong type"): a 3.1 key of the wrong type is read as absent. It is
 * kept under extensions.ccedit.original at its source pointer and reported dropped, rule §13.3. `rel` is the key's
 * pointer inside `data`. */
function drop31(data: JsonObject, rel: string, value: Json, rec: Recorder, base: string, why: string): void {
  keep(data, rel, value);
  rec.specLoss(`${base}${rel}`, "dropped", "§13.3");
  rec.add({ step: "v31-keys", kind: "loss", path: `/data${rel}`, before: value, after: undefined, specRef: "§13.3, §2.3",
    message: `${rel.slice(1).replaceAll("/", ".")} ${why} and was dropped. It is kept in extensions.ccedit.` });
}

const RATINGS = new Set(["general", "mature", "adult"]);

/** A 3.1 key of `extensions` as its V4 field reads it (§13.3, §2.3), or undefined when it is of the wrong type (then
 * dropped and reported). The values are those of the copy, whose nulls are already removed. */
function read31Key(key: string, value: Json, data: JsonObject, rec: Recorder, base: string): Json | undefined {
  const wrong = (why: string, rel = `/extensions/${key}`, v: Json = value) => {
    drop31(data, rel, v, rec, base, why);
    return undefined;
  };
  switch (key) {
    case "narration": case "depth_prompt": case "license":
      return isObject(value) ? value : wrong("wasn't an object");
    case "user_pov": {
      if (!isObject(value)) return wrong("wasn't an object");
      if (value.genders === undefined || Array.isArray(value.genders)) return value;
      const { genders, ...rest } = value;
      wrong("wasn't a list", "/extensions/user_pov/genders", genders!);
      return rest;
    }
    case "rating":
      return typeof value === "string" && RATINGS.has(value) ? value : wrong("wasn't general, mature or adult");
    case "talkativeness": {
      const n = typeof value === "number" ? value : typeof value === "string" ? parseNumber(value) : undefined;
      return n !== undefined && Number.isFinite(n) ? n : wrong("wasn't a number");
    }
    default:
      return value;
  }
}

/** §13.3, `extensions.localizations` (packages/CHOICES.md, "`extensions.localizations`"): `language` and `locales` move
 * to their fields when they are of the right type (else they are dropped, as 3.1 keys of the wrong type); its other
 * keys stay in it, and it is removed only when it ends up empty. A value that is not an object is left as it is.
 * `from` is the value read, when there was one, for the change record. */
function readLocalizations(data: JsonObject, ext: JsonObject, rec: Recorder, base: string, extras: boolean): { language?: string; locales: JsonObject; from?: Json } {
  const locales: JsonObject = {};
  const lz = ext.localizations;
  if (!isObject(lz) || !("language" in lz || "locales" in lz)) {
    if (isObject(lz) && Object.keys(lz).length === 0) delete ext.localizations;
    return { locales };
  }
  const here = "/extensions/localizations";
  const { language: lang, locales: raw, ...rest } = lz;
  if (Object.keys(rest).length) ext.localizations = rest;
  else delete ext.localizations;
  let language: string | undefined;
  if (typeof lang === "string") language = lang;
  else if (lang !== undefined && lang !== null) drop31(data, `${here}/language`, lang, rec, base, "wasn't text");
  if (isObject(raw)) {
    // The locales as V4 reads them (§2.3): nulls removed, the greetings' null items "" (they follow by index).
    const read = withoutNulls(indexedNulls(raw)!) as JsonObject;
    const lost: JsonObject = {};
    for (const [tag, found] of Object.entries(read)) {
      if (!extras) {
        // packages/CHOICES.md, "Step 3, schema": a locale V4 refuses (its tag, or what it holds) is dropped and
        // reported by §13.3, one at a time; the others move.
        if (v4Valid("#/$defs/LanguageTag", tag) && v4Valid("#/$defs/Localization", found)) own(locales, tag, { ...(found as JsonObject) });
        else drop31(data, `${here}/locales${pointer(tag)}`, clone(raw[tag]!), rec, base, "is a locale V4's schema refuses");
      } else if (isObject(found)) own(locales, tag, { ...found });
      // ccedit's extra: V4 has no locale that is not an object (§6.2), so it is left out and kept, unreported (what the
      // repairs can't fix is dropped after them, schema-drops.ts).
      else lost[`/data${here}/locales${pointer(tag)}`] = found;
    }
    if (Object.keys(lost).length) {
      for (const [at, v] of Object.entries(lost)) keepOriginal(data, at, v);
      rec.add({ step: "v31-keys", kind: "loss", path: "/data/localizations", before: lost, after: undefined, specRef: "§13.3",
        message: "Locales that weren't objects were dropped. They are kept in extensions.ccedit." });
    }
  } else if (raw !== undefined && raw !== null) drop31(data, `${here}/locales`, raw, rec, base, "wasn't an object");
  return { ...(language !== undefined ? { language } : {}), locales, from: lz };
}

/** v3_as_v4 (card_v4.py:278-357): a V3 card (with 3.1's keys) as Card V4, recording each change. */
export function v3AsV4(card: JsonObject, rec: Recorder, base = "/data", extras = true, groupLast = false): JsonObject {
  rec.add({ step: "label", kind: "mechanical", path: "/spec", before: card.spec ?? null, after: "chara_card_v4", specRef: "§13.2 step 1",
    message: "The card is labelled chara_card_v4, spec_version 4.0." });
  const data = copyData(dictOf(card.data), rec, base);
  if (card.data !== undefined && !isObject(card.data)) {
    // packages/CHOICES.md, "`data` not an object": read as {}, so the required fields get their defaults; one that is
    // not null is of the wrong type, reported dropped (§2.3, "Step 3, schema"; RESULT.audit7 V3).
    keep(data, "", clone(card.data));
    if (card.data !== null) rec.specLoss(base, "dropped", "§2.3");
    rec.add({ step: "nulls-and-types", kind: "loss", path: "/data", before: card.data, after: {}, specRef: "§13.2, §2.3",
      message: "The card's data wasn't an object and was read as empty. The value is kept in extensions.ccedit." }, { paired: card.data !== null });
  }
  const extensionsMissing = ensureExtensions(data, rec, base);

  // 3.1's keys (card_v4.py:286-290): a null one is removed (packages/CHOICES.md, "3.1 keys of the wrong type"), except
  // `localizations`, which §13.3 reads only when it is an object ("`extensions.localizations`"); every other key is
  // copied as it is.
  const extIn = data.extensions as JsonObject;
  const ext: JsonObject = {};
  for (const [k, v] of Object.entries(extIn)) {
    if (!STANDARD_EXT.has(k) || k === "localizations") own(ext, k, v);
    else if (k === "asset_info") {
      // A null one is absent (§2.3); an array's null items keep their places (placeAssetInfo).
      if (v !== null) own(ext, k, v);
    }
    else if (v !== null) own(ext, k, withoutNulls(v));
  }
  data.extensions = ext;

  tidy(data, rec, extensionsMissing ? ["extensions"] : [], base);
  if (groupLast && data.group_only_greetings !== undefined) {
    // A card read from V1 or V2 gets group_only_greetings from Appendix D; its key sits where V4 defaults put it.
    const groups = data.group_only_greetings;
    delete data.group_only_greetings;
    data.group_only_greetings = groups;
  }
  keepTopLevel(card, data, rec, "§13.2 step 1", true);

  // §13.3: the keys move to their fields. `std` holds the ones that moved, so the original is kept, and a loss
  // pointed, where a value came from.
  const std: JsonObject = {};
  const { language, locales, from: lzFrom } = readLocalizations(data, ext, rec, base, extras);
  if (lzFrom !== undefined) std.localizations = lzFrom;
  const moveTo = (key: string, value: Json, from = `extensions.${key}`) => {
    const had = data[key];
    if (had !== undefined && !deepEqual(had, value)) {
      keep(data, `/${key}`, had);
      rec.add({ step: "v31-keys", kind: "loss", path: `/data/${key}`, before: had, after: value, specRef: "§13.3",
        message: `data.${key} was replaced by ${from}, which 3.1 reads first.` });
    }
    data[key] = value;
  };
  if (language !== undefined) {
    const lzLanguage = "/extensions/localizations/language";
    const tag = language.trim();
    if (!extras) {
      // packages/CHOICES.md, "Step 3, schema": a language that is no language tag is dropped and reported by §13.3.
      if (v4Valid("#/$defs/CardData/properties/language", language)) moveTo("language", language, "extensions.localizations.language");
      else drop31(data, lzLanguage, language, rec, base, "isn't a language tag");
    } else if (tag === language && isLanguageTag(tag)) moveTo("language", language, "extensions.localizations.language");
    else if (isLanguageTag(tag)) {
      // ccedit's extra: the tag without the spaces around it (V4's language is a tag, §6.1), the original kept.
      keep(data, lzLanguage, language);
      rec.add({ step: "v31-keys", kind: "mechanical", path: "/data/language", before: language, after: tag, specRef: "§13.3, §6.1",
        message: `The language ${JSON.stringify(language)} was read without its spaces. The original is kept in extensions.ccedit.` });
      moveTo("language", tag, "extensions.localizations.language");
    } else if (normalizeTag(tag) !== undefined) {
      // Phase 13: en_US or EN-us is written en-US, the form of a tag; the original kept.
      const fixed = normalizeTag(tag)!;
      keep(data, lzLanguage, language);
      rec.add({ step: "lossless", kind: "mechanical", path: "/data/language", before: language, after: fixed, specRef: "§13.3, §6.1",
        message: `The language ${JSON.stringify(language)} was written ${JSON.stringify(fixed)}, the form of a language tag. The original is kept in extensions.ccedit.` });
      moveTo("language", fixed, "extensions.localizations.language");
    } else {
      // ccedit's extra: a language that is no tag is left out (V4's language is a tag, §6.1), kept, the loss recorded.
      keep(data, lzLanguage, language);
      rec.add({ step: "v31-keys", kind: "loss", path: "/data/language", before: language, after: undefined, specRef: "§13.3, §6.1",
        message: `The language ${JSON.stringify(language)} isn't a language tag and was left out. It is kept in extensions.ccedit.` });
    }
  }
  for (const key of V4_STANDARD) {
    const value = ext[key];
    delete ext[key];
    if (value === undefined || value === null) continue;
    const read = read31Key(key, value, data, rec, base);
    if (read === undefined) continue;
    if (!extras && !v4Valid(`#/$defs/CardData/properties/${key}`, movedAsRead(key, read))) {
      // packages/CHOICES.md, "Step 3, schema": a value V4's schema refuses for its field (a gender twice or unknown, a
      // role V4 has no name for, a licence without its id) is read as absent, reported dropped by §13.3, and kept.
      // A depth_prompt's depth is read first, and reported as readFieldsValid reports it.
      if (key === "depth_prompt" && isObject(read) && read.depth !== undefined) {
        const depth = read.depth;
        const at = `${base}/extensions/depth_prompt/depth`;
        if (typeof depth !== "number") rec.specLoss(at, "dropped", "§13.3");
        else if (!Number.isInteger(depth)) rec.specLoss(at, "changed", "§13.3");
      }
      drop31(data, `/extensions/${key}`, value, rec, base, "is a value V4's schema refuses");
      continue;
    }
    std[key] = value;
    moveTo(key, read);
  }
  if (ext.asset_info !== undefined) std.asset_info = ext.asset_info;
  if (Object.keys(std).length) {
    rec.add({ step: "v31-keys", kind: "mechanical", path: "/data/extensions", before: std, after: undefined, specRef: "§13.3",
      message: `Version 3.1's keys moved from extensions to their fields: ${Object.keys(std).join(", ")}.` });
  }
  readFieldsValid(data, std, rec, base, extras);
  // Where each moved value came from, for the schema pass after the repairs (schema-drops.ts).
  const moved = new Map<string, { rel: string; value: Json }>();
  for (const key of V4_STANDARD) if (std[key] !== undefined) moved.set(key, { rel: `/extensions/${key}`, value: std[key]! });
  if (isObject(lzFrom)) {
    if (lzFrom.language !== undefined && data.language !== undefined) moved.set("language", { rel: "/extensions/localizations/language", value: lzFrom.language });
    if (isObject(lzFrom.locales)) moved.set("localizations", { rel: "/extensions/localizations/locales", value: lzFrom.locales });
  }
  noteCard(data, base, moved);

  // The older forms 3.1 keeps beside its keys (§13.3): read once; the tags stay tags.
  const tags = data.tags as string[];
  if (tags.some((t) => t.trim().toLowerCase() === "nsfw")) {
    const before = data.rating;
    data.rating = "adult";
    if (before !== "adult") {
      if (before !== undefined) rec.specLoss(`${base}${std.rating !== undefined ? "/extensions" : ""}/rating`, "changed", "§13.3");
      rec.add({ step: "tags-rating", kind: "judgement", path: "/data/rating", before, after: "adult", specRef: "§13.3",
        message: "The nsfw tag was read as rating: adult. The tag stays a tag.",
        alternatives: [{ label: before === undefined ? "Leave the rating unset" : `Keep the rating ${JSON.stringify(before)}`,
          apply: [setOrRemove("/data/rating", before)] }] });
    }
  }
  const povBefore = data.user_pov;
  // §13.3: on a card without user_pov a converter MAY read the tags; that part is an extra.
  const pov = extras || isObject(povBefore) ? readPov(tags, povBefore) : undefined;
  if (pov !== undefined) {
    data.user_pov = pov;
    if (!deepEqual(pov, povBefore)) {
      if (isObject(povBefore) && povBefore.genders !== undefined) {
        rec.specLoss(`${base}${std.user_pov !== undefined ? "/extensions" : ""}/user_pov/genders`, "changed", "§13.3");
      }
      rec.add({ step: "tags-pov", kind: "judgement", path: "/data/user_pov", before: povBefore, after: pov, specRef: "§13.3",
        message: "The point-of-view tags were read into user_pov.genders. The tags stay tags.",
        alternatives: [{ label: povBefore === undefined ? "Leave user_pov unset" : "Keep user_pov as the card had it",
          apply: [setOrRemove("/data/user_pov", povBefore)] }] });
    }
  }

  // §13.2 step 4 reads "a card with locales after step 3": with none moved from 3.1's keys, those are the card's own
  // localizations (a V3 card may hold the key as its own), which the map then doesn't replace.
  const ownLz = data.localizations;
  const hasOwn = Object.keys(locales).length === 0 && isObject(ownLz) && Object.keys(ownLz).length > 0;
  liftNotes(data, hasOwn ? ownLz : locales, rec, base, extras);
  // Extras off, moved locales that end up empty (each refused, packages/CHOICES.md "Step 3, schema") are an empty
  // localizations, as toV4 moves them.
  const movedEmpty = !extras && isObject(lzFrom) && isObject(lzFrom.locales);
  if (Object.keys(locales).length || movedEmpty) {
    // packages/CHOICES.md, "Step 3, schema": a localizations of the wrong type that these locales replace is reported
    // dropped (§2.3) at /data/localizations, as it is when nothing replaces it (RESULT.audit6 L7). One that 3.1's
    // locales replace is dropped by §13.3, which moves them there.
    // A card's own localizations (a key V3 doesn't define) that 3.1's moved locales replace and that differs from them
    // is dropped by §13.3 too (the reference's setMoved).
    const was = data.localizations;
    const moved31 = isObject(lzFrom) && isObject(lzFrom.locales);
    if (was !== undefined && (moved31 ? !deepEqual(was, locales) : !isObject(was))) {
      keep(data, "/localizations", was);
      rec.specLoss(`${base}/localizations`, "dropped", moved31 ? "§13.3" : "§2.3");
      rec.add({ step: "nulls-and-types", kind: "loss", path: "/data/localizations", before: was, after: undefined, specRef: "§2.3",
        message: `${isObject(was) ? "The card's own localizations were" : "localizations wasn't an object and was"} replaced by the card's translations. The value is kept in extensions.ccedit.` });
    }
    data.localizations = locales;
  }

  const info = ext.asset_info;
  delete ext.asset_info;
  placeAssetInfo(data, info, rec, base);
  if (extras) repairCard(data, (rel, v) => keep(data, rel, v), rec, std);
  convertCardBook(data, rec, false, base, extras);

  rewritePlaceholders(data, locales, rec);
  return { spec: "chara_card_v4", spec_version: "4.0", data };
}

/** §13.2 step 7, in the card's texts and its locales' (card_v4.py:348-356). */
function rewritePlaceholders(data: JsonObject, locales: JsonObject, rec: Recorder): void {
  const holders: [string, JsonObject][] = [["/data", data]];
  for (const [tag, loc] of Object.entries(locales)) if (isObject(loc)) holders.push([pointer("data", "localizations", tag), loc]);
  for (const [at, holder] of holders) {
    const rewrite = (key: string, before: Json, after: Json) => {
      if (deepEqual(before, after)) return;
      rec.add({ step: "placeholders", kind: "mechanical", path: `${at}/${key}`, before, after, specRef: "§13.2 step 7",
        message: "<BOT>, <CHAR> and <USER> became {{char}} and {{user}}." });
    };
    for (const key of MACRO_TEXTS) {
      const v = holder[key];
      if (typeof v === "string") {
        holder[key] = macros(v);
        rewrite(key, v, holder[key]!);
      }
    }
    for (const key of INDEXED_LISTS) {
      const v = holder[key];
      if (Array.isArray(v)) {
        holder[key] = v.map((x) => (typeof x === "string" ? macros(x) : x));
        rewrite(key, v, holder[key]!);
      }
    }
    const dp = holder.depth_prompt;
    if (isObject(dp) && typeof dp.prompt === "string") {
      holder.depth_prompt = { ...dp, prompt: macros(dp.prompt) };
      rewrite("depth_prompt", dp, holder.depth_prompt);
    }
  }
}

/** A V4 card as a V4 reader takes it (§2.3, §3.2, CHANGES_V4 §14 "To read"). extensions is not touched. */
export function readV4(card: JsonObject, version: [number, number] | null, rec: Recorder, extras = true): JsonObject {
  const data = copyData(dictOf(card.data), rec, "/data");
  if (data.localizations !== undefined) data.localizations = indexedNulls(data.localizations)!;
  const extensionsMissing = ensureExtensions(data, rec);
  tidy(data, rec, extensionsMissing ? ["extensions"] : []);
  keepTopLevel(card, data, rec);
  if ("creator_notes_multilingual" in data) {
    rec.add({ step: "removed-forms", kind: "info", path: "/data", before: undefined, after: undefined, specRef: "§3.4",
      message: "The V4 card carried creator_notes_multilingual, a form V4 removed; it was converted as a V3 card's would be." });
    let locales: JsonObject;
    if (isObject(data.localizations)) locales = data.localizations;
    else {
      locales = {};
      if (data.localizations !== undefined) {
        // The notes would replace a localizations value that isn't an object: keep that value.
        keepOriginal(data, "/data/localizations", data.localizations);
        rec.add({ step: "nulls-and-types", kind: "loss", path: "/data/localizations", before: data.localizations, after: undefined,
          specRef: "§2.3", message: "localizations wasn't an object and was replaced." });
        delete data.localizations;
      }
    }
    liftNotes(data, locales, rec);
    if (Object.keys(locales).length) data.localizations = locales;
  }
  placeAssetInfo(data, undefined, rec);
  if (extras) {
    // Phase 13: a V4 card's talkativeness and depth_prompt are read as a V3 card's are, then the lossless repairs.
    readFieldsValid(data, {}, rec, "/data", true);
    repairCard(data, (rel, v) => keep(data, rel, v), rec, {});
  }
  convertCardBook(data, rec, true, "/data", true, extras);
  if (version && (version[0] > 4 || (version[0] === 4 && version[1] > 0))) {
    rec.add({ step: "version", kind: "info", path: "/spec_version", before: card.spec_version ?? null, after: "4.0", specRef: "§3.2",
      message: `The card was made for V${version.join(".")}; this editor knows 4.0. What it doesn't know is kept as it is.` });
  }
  return { spec: "chara_card_v4", spec_version: "4.0", data };
}
