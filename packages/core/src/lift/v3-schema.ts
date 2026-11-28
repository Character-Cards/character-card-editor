// Phase 18, phase 19: Appendix D's V3 schema pass (packages/CHOICES.md, "Appendix D, schema"; character-card-specs 70658ea,
// v3.ts `v3SchemaPass`). appendixD, the reference's toV3, holds the V3 card it makes from a V1 or V2 card to V3's
// schema, field by field, by hand: types, two patterns and one enum. Each value it drops or replaces is reported
// (§2.3) and kept under the card's extensions.ccedit.original, keyed from the source root, when the card has an
// extensions object to keep it in. The lift does not run this pass: toV4 reads the card before it, and its own step 3
// does the same for V4 (schema-drops.ts).
import { clone, isObject, own, type Json, type JsonObject } from "../json.ts";
import { pointer } from "../patch.ts";
import { keepOriginalOnce, refuseLosses, type Recorder } from "../recorder.ts";
import { wrongItems } from "./wrong-items.ts";
import { NameMap, NameSet } from "../name-map.ts";
import { v4Valid } from "../validate/schema.ts";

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

/** The fields V3 requires of data, in the order toV4 adds the ones that are missing (the reference's V3_REQUIRED), so
 * that toV4 of the V3 card is toV4 of the input, key for key. */
const V3_REQUIRED: readonly (readonly [string, () => Json])[] = [
  ...["name", "creator", "character_version"].map((k) => [k, () => ""] as const),
  ["tags", () => []],
  ...["description", "personality", "scenario", "mes_example", "system_prompt", "post_history_instructions", "first_mes"]
    .map((k) => [k, () => ""] as const),
  ["alternate_greetings", () => []],
  ["group_only_greetings", () => []],
  ["creator_notes", () => ""],
  ["extensions", () => ({})],
];

/** A field V3 requires: missing or null gets the default unreported (nothing is lost, RESULT.audit7 V2); another type
 * gets it, reported. */
function need(o: JsonObject, k: string, ok: Check, make: () => Json, at: Path, report: Report): void {
  if (!has(o, k)) {
    own(o, k, make());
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
  refuseLosses(wrongItems(list)); // before a loss is built for any of them (RESULT.audit7 P4)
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
  need(e, "use_regex", isBoolean, () => false, at, report);
  need(e, "enabled", isBoolean, () => true, at, report);
  need(e, "insertion_order", isNumber, () => 0, at, report);
  need(e, "keys", isArray, () => [], at, report);
  stringItems(e, "keys", at, report, false);
  need(e, "extensions", isObj, () => ({}), at, report);
  need(e, "content", isString, () => "", at, report);
  for (const k of ["case_sensitive", "selective", "constant"]) may(e, k, isBoolean, at, report);
  for (const k of ["name", "comment"]) may(e, k, isString, at, report);
  may(e, "priority", isNumber, at, report);
  may(e, "id", (v) => typeof v === "string" || typeof v === "number", at, report);
  may(e, "position", V3_POSITIONS, at, report);
  if (Array.isArray(e.secondary_keys)) stringItems(e, "secondary_keys", at, report, false);
  else may(e, "secondary_keys", isString, at, report);
  return true;
}

/** One asset of a type as toV4 reads it, with what extensions.asset_info says of it (§13.3): an item describes the
 * first asset of its type and name, and gives it its lang and variant_of (the reference's AssetView). */
interface AssetView {
  /** Its index in the input's assets, and its place among the kept assets of its type. */
  i: number;
  pos: number;
  a: JsonObject;
  /** The items that describe it, with their indexes in asset_info. */
  items: [number, JsonObject][];
  /** Whether it has a lang (its own, or an item's) that is a language tag: toV4 takes no other. */
  lang: boolean;
  /** Its variant_of: its own, or the last item's that has one. */
  vo: string | undefined;
  /** Each object that holds a variant_of for it (the asset, then items), with that key's place; the last is read. */
  holders: [JsonObject, Path][];
  /** Whether it was a variant (lang and variant_of) in the input, and the pos of the asset its variant_of named there,
   * or -1. */
  variant: boolean;
  bound: number;
}

const isTag = (v: Json | undefined): boolean => typeof v === "string" && v4Valid("#/$defs/LanguageTag", v);
const INFO: Path = ["data", "extensions", "asset_info"];

/** The assets: an item V3 refuses is dropped, and the names `main` made right, as in the V3 export (step 10): with two
 * icons or more and none named main, the first icon that isn't a variant (else the first) is named main; of two or
 * more icons, or backgrounds, named main, the first that isn't a variant (else the first) keeps the name and each other
 * takes the first free main2, main3, ….
 *
 * A rename changes nothing that extensions.asset_info says (packages/CHOICES.md, "toV3, asset names"; the reference's
 * v3Assets at 70658ea): the items that describe a renamed asset take its new name, and a variant_of that named an icon
 * written main is written main, each reported changed; an icon item named main, and an icon's variant_of that is
 * main, described and named no asset before an icon is written main, and are dropped; a main2, … is free when no
 * asset of the type has it, no variant_of names it and no item of the type has it; and a variant_of that would still
 * come to name another asset is dropped, in the order of the export's "A variant_of keeps its asset". */
function v3Assets(data: JsonObject, assets: Json[], report: Report): void {
  const kept: [number, JsonObject][] = [];
  assets.forEach((a, i) => {
    if (v3Asset(a)) kept.push([i, a]);
    else if (a !== null) report(["data", "assets", i], a);
  });
  const ext = data.extensions;
  let info: [number, JsonObject][] = [];
  if (isObject(ext) && Array.isArray(ext.asset_info)) ext.asset_info.forEach((x, j) => { if (isObject(x)) info.push([j, x]); });
  const gone = new Set<JsonObject>(); // the items left out whole
  // An item describes the first asset of its type and name (§13.3). When V3 refuses that asset and keeps a later one of
  // the type and name, the item would come to describe the later one: the item goes with its asset.
  if (info.length > 0 && assets.some((a) => isObject(a) && !v3Asset(a))) {
    const key = (type: string, name: string): string => {
      const t = type === "inline" ? "x-risu-asset" : type; // one type to toV4 (§13.2 step 5)
      return `${t.length}:${t}${name}`;
    };
    const seen = new NameSet();
    const refused = new NameSet();
    const later = new NameSet();
    for (const a of assets) {
      if (!isObject(a) || typeof a.type !== "string" || typeof a.name !== "string") continue;
      const k = key(a.type, a.name);
      if (v3Asset(a)) {
        if (refused.has(k)) later.add(k);
      } else if (!seen.has(k)) refused.add(k);
      seen.add(k);
    }
    if (later.size > 0) {
      for (const [j, x] of info) {
        if (typeof x.type !== "string" || typeof x.name !== "string" || !later.has(key(x.type, x.name))) continue;
        gone.add(x);
        report([...INFO, j], x);
      }
      info = info.filter(([, x]) => !gone.has(x));
    }
  }
  for (const type of ["icon", "background"]) {
    const of = kept.filter(([, a]) => a.type === type);
    const toMain = type === "icon" && of.length >= 2 && !of.some(([, a]) => a.name === "main");
    if (!toMain && of.filter(([, a]) => a.name === "main").length < 2) continue; // nothing is renamed, nothing is read

    // The assets of the type as toV4 reads them, before any rename.
    const views: AssetView[] = of.map(([i, a], pos) => (
      { i, pos, a, items: [], lang: isTag(a.lang), vo: undefined, holders: [], variant: false, bound: -1 }));
    const byName = new NameMap<AssetView>(); // the first asset of each name: the one an item describes
    for (const v of views) {
      if (!byName.has(v.a.name as string)) byName.set(v.a.name as string, v);
      if (typeof v.a.variant_of === "string") {
        v.vo = v.a.variant_of;
        v.holders.push([v.a, ["data", "assets", v.i, "variant_of"]]);
      }
    }
    const ofType: [number, JsonObject][] = []; // the items of this type, and those of them that describe no asset
    const orphans: [number, JsonObject][] = [];
    for (const [j, x] of info) {
      if (x.type !== type) continue;
      ofType.push([j, x]);
      const v = typeof x.name === "string" ? byName.get(x.name) : undefined;
      if (v === undefined) {
        orphans.push([j, x]);
        continue;
      }
      v.items.push([j, x]);
      if (isTag(x.lang)) v.lang = true;
      if (typeof x.variant_of === "string") {
        v.vo = x.variant_of;
        v.holders.push([x, [...INFO, j, "variant_of"]]);
      }
    }
    const isVariant = (v: AssetView): boolean => v.lang && v.vo !== undefined;
    const plain = new NameMap<number>(); // the first asset of each name that isn't a variant: the one a name chooses
    for (const v of views) {
      v.variant = isVariant(v);
      if (!v.variant && !plain.has(v.a.name as string)) plain.set(v.a.name as string, v.pos);
    }
    for (const v of views) if (v.vo !== undefined) v.bound = plain.get(v.vo) ?? -1;
    /** Leaves an asset without a variant_of: every holder loses it, so that no earlier one is read instead. */
    const dropVariantOf = (v: AssetView): void => {
      for (const [o, at] of v.holders) {
        const was = o.variant_of!;
        delete o.variant_of;
        report(at, was);
      }
      v.holders = [];
      v.vo = undefined;
    };
    const rename = (v: AssetView, name: string): void => {
      // The items that describe it follow: they would describe the next asset of the old name, or none.
      if (byName.get(v.a.name as string) === v) {
        for (const [j, x] of v.items) {
          const was = x.name!;
          x.name = name;
          report([...INFO, j, "name"], was, "changed");
        }
      }
      const was = v.a.name!;
      v.a.name = name;
      report(["data", "assets", v.i, "name"], was, "changed");
    };

    if (toMain) {
      // No icon was named main: an item of that name described none, and a variant_of that is main named none.
      for (const [j, x] of orphans) {
        if (x.name !== "main") continue;
        gone.add(x);
        report([...INFO, j], x);
      }
      for (const [j, x] of ofType) {
        if (gone.has(x) || x.variant_of !== "main") continue;
        delete x.variant_of;
        report([...INFO, j, "variant_of"], "main");
      }
      for (const v of views) {
        if (v.a.variant_of === "main") {
          delete v.a.variant_of;
          report(["data", "assets", v.i, "variant_of"], "main");
        }
        const was = v.vo;
        v.holders = v.holders.filter(([o]) => typeof o.variant_of === "string");
        if (was === "main") dropVariantOf(v);
      }
      const pick = views.find((v) => !v.variant) ?? views[0]!;
      const old = pick.a.name as string;
      rename(pick, "main");
      // Each variant_of that named it follows (the V3 export's step 10, RESULT.audit7 E5).
      if (!pick.variant) {
        for (const v of views) {
          if (v.vo !== old || v.bound !== pick.pos) continue;
          const [o, at] = v.holders[v.holders.length - 1]!;
          o.variant_of = v.vo = "main";
          report(at, old, "changed");
        }
      }
    } else {
      const mains = views.filter((v) => v.a.name === "main");
      const keep = mains.find((v) => !v.variant) ?? mains[0]!;
      // Names as written, compared with ===; a NameSet of them costs their length once each (name-map.ts).
      const used = new NameSet(views.map((v) => v.a.name as string));
      for (const [, x] of info) if (typeof x.variant_of === "string") used.add(x.variant_of);
      for (const [, a] of kept) if (typeof a.variant_of === "string") used.add(a.variant_of);
      for (const [, x] of ofType) if (typeof x.name === "string") used.add(x.name);
      let k = 2;
      for (const v of mains) {
        if (v === keep) continue;
        while (used.has(`main${k}`)) k++;
        used.add(`main${k}`);
        rename(v, `main${k}`);
      }
    }

    // No variant_of names another asset than it named: the export's keepBindings, on the assets as they are now.
    const first = new NameMap<number>();
    const naming = new NameMap<AssetView[]>();
    for (const v of views) {
      if (!isVariant(v) && !first.has(v.a.name as string)) first.set(v.a.name as string, v.pos);
      if (v.vo === undefined) continue;
      const others = naming.get(v.vo);
      if (others === undefined) naming.set(v.vo, [v]);
      else others.push(v);
    }
    const freed: AssetView[] = []; // the variants that lost their variant_of here
    const drop = (v: AssetView): void => {
      if (isVariant(v)) freed.push(v);
      dropVariantOf(v);
    };
    for (const v of views) {
      if (v.vo === undefined) continue;
      const now = first.get(v.vo);
      if (now !== undefined && now !== v.bound) drop(v);
    }
    for (let v = freed.pop(); v !== undefined; v = freed.pop()) {
      const now = first.get(v.a.name as string);
      if (now !== undefined && now < v.pos) continue; // an earlier asset has the name: nothing changes
      first.set(v.a.name as string, v.pos);
      // Each loses it here, so the list is read once: many freed variants of one name would each read it again.
      for (const w of naming.get(v.a.name as string) ?? []) if (w.vo !== undefined) drop(w);
      naming.delete(v.a.name as string);
    }
  }
  if (gone.size > 0) (ext as JsonObject).asset_info = ((ext as JsonObject).asset_info as Json[]).filter((x) => !gone.has(x as JsonObject));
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
        : `${at.slice(1).replaceAll("/", ".")} was changed so that the card has one main icon and at most one main background, and asset_info still describes the same assets.` });
  };
  const D: Path = ["data"];
  // Each required field that is missing gets its default, as the V1 paths, the lorebook and toV4 give it: a V2 card
  // without creator_notes gave a V3 card its schema refuses, with no loss (RESULT.audit7 V2).
  for (const [k, make] of V3_REQUIRED) if (!has(data, k)) own(data, k, make());
  for (const k of V3_TEXTS) need(data, k, isString, () => "", D, report);
  need(data, "extensions", isObj, () => ({}), D, report);
  for (const k of ["alternate_greetings", "tags", "group_only_greetings"]) {
    need(data, k, isArray, () => [], D, report);
    stringItems(data, k, D, report, k !== "tags");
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
    need(book, "extensions", isObj, () => ({}), B, report);
    need(book, "entries", isArray, () => [], B, report);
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
