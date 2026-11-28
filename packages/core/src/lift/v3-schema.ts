// Phase 18: Appendix D's V3 schema pass (packages/CHOICES.md, "Appendix D, schema"; character-card-specs cbab27a,
// v3.ts `v3SchemaPass`). appendixD, the reference's toV3, holds the V3 card it makes from a V1 or V2 card to V3's
// schema, field by field, by hand: types, two patterns and one enum. Each value it drops or replaces is reported
// (§2.3) and kept under the card's extensions.ccedit.original, keyed from the source root, when the card has an
// extensions object to keep it in. The lift does not run this pass: toV4 reads the card before it, and its own step 3
// does the same for V4 (schema-drops.ts).
import { clone, isObject, own, type Json, type JsonObject } from "../json.ts";
import { pointer } from "../patch.ts";
import { keepOriginalOnce, type Recorder } from "../recorder.ts";
import { NameSet } from "../name-map.ts";

type Path = readonly (string | number)[];
type Check = (v: Json) => boolean;
/** Reports a value dropped (or a name `changed`) at `path`, and keeps `value` as the source had it. */
type Report = (path: Path, value: Json, kind?: "dropped" | "changed") => void;

const isString: Check = (v) => typeof v === "string";
const isNumber: Check = (v) => typeof v === "number";
const isBoolean: Check = (v) => typeof v === "boolean";
const isArray: Check = (v) => Array.isArray(v);
const isObj: Check = (v) => isObject(v);
const isStrings: Check = (v) => Array.isArray(v) && v.every(isString);
const has = (o: JsonObject, k: string): boolean => Object.hasOwn(o, k);

const V3_TEXTS = ["name", "description", "personality", "scenario", "first_mes", "mes_example", "creator_notes",
  "system_prompt", "post_history_instructions", "creator", "character_version"];

/** A field V3 requires: null gets the default unreported; another type gets it, reported; missing only with `fill`. */
function need(o: JsonObject, k: string, ok: Check, make: () => Json, at: Path, report: Report, fill: boolean): void {
  if (!has(o, k)) {
    if (fill) own(o, k, make());
    return;
  }
  const v = o[k]!;
  if (v === null) own(o, k, make());
  else if (!ok(v)) {
    own(o, k, make());
    report([...at, k], v);
  }
}

/** A field V3 doesn't require: null is read as absent, unreported; a value V3 refuses is dropped and reported. */
function may(o: JsonObject, k: string, ok: Check, at: Path, report: Report): void {
  if (!has(o, k)) return;
  const v = o[k]!;
  if (v === null) delete o[k];
  else if (!ok(v)) {
    delete o[k];
    report([...at, k], v);
  }
}

/** A list of strings read as toV4 reads it: a null item is absent, unreported; another is reported at its index in
 * the input. Each goes, or with `blank` becomes "" (a greeting keeps its place, §6.2). */
function stringItems(o: JsonObject, k: string, at: Path, report: Report, blank: boolean): void {
  const list = o[k] as Json[];
  if (list.every(isString)) return;
  const out: Json[] = [];
  list.forEach((x, i) => {
    if (typeof x === "string") {
      out.push(x);
      return;
    }
    if (x !== null) report([...at, k, i], x);
    if (blank) out.push("");
  });
  own(o, k, out);
}

/** V3's `ext` pattern `^[^.A-Z]+$`, without a regular expression. */
function v3Ext(v: Json | undefined): boolean {
  if (typeof v !== "string" || v === "") return false;
  for (let i = 0; i < v.length; i++) {
    const c = v.charCodeAt(i);
    if (c === 0x2e || (c >= 0x41 && c <= 0x5a)) return false;
  }
  return true;
}

const v3Asset = (a: Json): a is JsonObject =>
  isObject(a) && typeof a.type === "string" && typeof a.uri === "string" && typeof a.name === "string" && v3Ext(a.ext);

const isLowerPair = (k: string): boolean =>
  k.length === 2 && k.charCodeAt(0) >= 0x61 && k.charCodeAt(0) <= 0x7a && k.charCodeAt(1) >= 0x61 && k.charCodeAt(1) <= 0x7a;

/** creator_notes_multilingual read key by key: null absent; a key or value V3 refuses dropped at the key. */
function v3Notes(data: JsonObject, at: Path, report: Report): void {
  may(data, "creator_notes_multilingual", isObj, at, report);
  const notes = data.creator_notes_multilingual;
  if (!isObject(notes)) return;
  for (const k of Object.keys(notes)) {
    const v = notes[k]!;
    if (v === null) delete notes[k];
    else if (!isLowerPair(k) || typeof v !== "string") {
      delete notes[k];
      report([...at, "creator_notes_multilingual", k], v);
    }
  }
}

const V3_POSITIONS: Check = (v) => v === "before_char" || v === "after_char";

/** An object made a V3 lorebook entry, its six required fields read as §13.4 step 1 reads them; false when its
 * extensions is no object (the caller drops it). */
function v3Entry(e: JsonObject, at: Path, report: Report): boolean {
  if (has(e, "extensions") && e.extensions !== null && !isObject(e.extensions)) return false;
  need(e, "use_regex", isBoolean, () => false, at, report, true);
  need(e, "enabled", isBoolean, () => true, at, report, true);
  need(e, "insertion_order", isNumber, () => 0, at, report, true);
  need(e, "keys", isArray, () => [], at, report, true);
  stringItems(e, "keys", at, report, false);
  need(e, "extensions", isObj, () => ({}), at, report, true);
  need(e, "content", isString, () => "", at, report, true);
  for (const k of ["case_sensitive", "selective", "constant"]) may(e, k, isBoolean, at, report);
  for (const k of ["name", "comment"]) may(e, k, isString, at, report);
  may(e, "priority", isNumber, at, report);
  may(e, "id", (v) => typeof v === "string" || typeof v === "number", at, report);
  may(e, "position", V3_POSITIONS, at, report);
  if (Array.isArray(e.secondary_keys)) stringItems(e, "secondary_keys", at, report, false);
  else may(e, "secondary_keys", isString, at, report);
  return true;
}

/** The assets: an item V3 refuses is dropped; the names `main` made right (one main icon, at most one main
 * background), a `variant_of: "main"` that named no asset dropped first. */
function v3Assets(data: JsonObject, assets: Json[], report: Report): void {
  const kept: [number, JsonObject][] = [];
  assets.forEach((a, i) => {
    if (v3Asset(a)) kept.push([i, a]);
    else if (a !== null) report(["data", "assets", i], a);
  });
  const ext = data.extensions;
  const info: [number, JsonObject][] = [];
  if (isObject(ext) && Array.isArray(ext.asset_info)) ext.asset_info.forEach((x, j) => { if (isObject(x)) info.push([j, x]); });
  for (const type of ["icon", "background"]) {
    const of = kept.filter(([, a]) => a.type === type);
    const mains = of.filter(([, a]) => a.name === "main");
    if (type === "icon" && of.length >= 2 && mains.length === 0) {
      for (const [j, x] of info) {
        if (x.type !== "icon" || x.variant_of !== "main") continue;
        delete x.variant_of;
        report(["data", "extensions", "asset_info", j, "variant_of"], "main");
      }
      const [i, first] = of[0]!;
      const was = first.name!;
      first.name = "main";
      report(["data", "assets", i, "name"], was, "changed");
    }
    if (mains.length < 2) continue;
    // Names as written, compared with ===; a NameSet of them costs their length once each (name-map.ts).
    const used = new NameSet(of.map(([, a]) => a.name as string));
    for (const [, x] of info) if (typeof x.variant_of === "string") used.add(x.variant_of);
    let k = 2;
    for (const [i, a] of mains.slice(1)) {
      while (used.has(`main${k}`)) k++;
      a.name = `main${k}`;
      used.add(a.name);
      report(["data", "assets", i, "name"], "main", "changed");
    }
  }
  own(data, "assets", kept.map(([, a]) => a));
}

/** The pass over a V3 card appendixD made (`card.data`). */
export function v3SchemaPass(card: JsonObject, rec: Recorder): void {
  const data = card.data;
  if (!isObject(data)) return;
  const kept: [string, Json][] = [];
  const report: Report = (path, value, kind = "dropped") => {
    const at = pointer(...path);
    rec.specLoss(at, kind, "§2.3");
    if (kind === "dropped") kept.push([at, clone(value)]);
    rec.add({ step: "v3-schema", kind: kind === "dropped" ? "loss" : "mechanical", path: at, before: value, after: undefined, specRef: "App. D, §2.3",
      message: kind === "dropped"
        ? `${at.slice(1).replaceAll("/", ".")} is a value V3's schema refuses, so it was dropped. It is kept in extensions.ccedit.`
        : `${at.slice(1).replaceAll("/", ".")} was renamed so that the card has one main icon and at most one main background.` });
  };
  const D: Path = ["data"];
  for (const k of V3_TEXTS) need(data, k, isString, () => "", D, report, false);
  need(data, "extensions", isObj, () => ({}), D, report, false);
  for (const k of ["alternate_greetings", "tags", "group_only_greetings"]) {
    need(data, k, isArray, () => [], D, report, false);
    if (Array.isArray(data[k])) stringItems(data, k, D, report, k !== "tags");
  }
  may(data, "nickname", isString, D, report);
  v3Notes(data, D, report);
  // `source` as toV4 reads it: without its null items, and dropped whole for an item of another type.
  if (Array.isArray(data.source) && data.source.includes(null)) own(data, "source", data.source.filter((x) => x !== null));
  may(data, "source", isStrings, D, report);
  may(data, "creation_date", isNumber, D, report);
  may(data, "modification_date", isNumber, D, report);
  may(data, "assets", isArray, D, report);
  if (Array.isArray(data.assets)) v3Assets(data, data.assets, report);
  may(data, "character_book", isObj, D, report);
  if (isObject(data.character_book)) {
    const book = data.character_book;
    const B: Path = ["data", "character_book"];
    // A lorebook without extensions or entries gets them, unreported, as toV4's fillBook.
    need(book, "extensions", isObj, () => ({}), B, report, true);
    need(book, "entries", isArray, () => [], B, report, true);
    for (const k of ["name", "description"]) may(book, k, isString, B, report);
    for (const k of ["scan_depth", "token_budget"]) may(book, k, isNumber, B, report);
    may(book, "recursive_scanning", isBoolean, B, report);
    const entries: Json[] = [];
    (book.entries as Json[]).forEach((e, i) => {
      if (e === null) return;
      const at: Path = [...B, "entries", i];
      if (isObject(e) && v3Entry(e, at, report)) entries.push(e);
      else report(at, e);
    });
    own(book, "entries", entries);
  }
  // Kept once the pass is done, and only in an extensions object the card has: keeping one must not make one.
  if (isObject(data.extensions)) for (const [at, v] of kept) keepOriginalOnce(data, at, v);
}
