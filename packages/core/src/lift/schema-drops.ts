// Phase 15: the end of conversion (packages/CHOICES.md, "Step 3, schema"). V2 and V3 allow keys of their own in `data`,
// an asset, the lorebook and an entry, and where such a key has a V4 name it is copied as it is. Each one V4's schema
// refuses is dropped and reported `dropped` by §2.3, as a value of the wrong type is; an asset or entry whose required
// field is refused is dropped whole. Every dropped value is kept under extensions.ccedit.original, unless a repair
// already kept the source value at that key (keepOriginalOnce). Objects that are already valid are not looked at field
// by field, so the pass is one walk over the card.
//
// It runs on a converted document only (the reference returns a V4 card as it is; ccedit shows a V4 card's refused
// values with their warnings). Extras off it runs after the steps that drop a refused 3.1 key or locale where the
// reference does (card.ts, entry.ts); extras on, after every repair, and it also drops a refused locale one at a time
// (both paths also drop an `assets` that isn't a list and an asset that is no object, as toV4 does): so a converted card
// is valid V4.
import { clone, isObject, type Json, type JsonObject } from "../json.ts";
import { pointer } from "../patch.ts";
import { keepOriginalOnce, type Recorder } from "../recorder.ts";
import { v4Fields, v4Valid, type FieldsDef } from "../validate/schema.ts";

/** Where a card's data sits in the source ("/data", or "" for a V1 card), and the 3.1 keys that moved to its fields:
 * field name to the pointer (inside data) of the extension it came from, with the value it had there. */
interface CardOrigin {
  base: string;
  moved: Map<string, { rel: string; value: Json }>;
  /** The card's `assets` as the source has them, before the null items were dropped: an asset is reported at its
   * index there (packages/CHOICES.md, "Step 3, schema"; the reference's `inputAssets`). */
  inputAssets?: Json | undefined;
}
/** A book: its pointer in the source. */
interface BookOrigin { at: string }
/** An entry: its pointer in the source, its place in the source list, the source entry, and whether its locales moved
 * out of its extensions (§13.4 step 7). */
interface EntryOrigin { at: string; place: number; source: Json; movedLocales: boolean }

const CARDS = new WeakMap<JsonObject, CardOrigin>();
const BOOKS = new WeakMap<JsonObject, BookOrigin>();
const ENTRIES = new WeakMap<JsonObject, EntryOrigin>();

/** `inputAssets` is kept from an earlier note of the same card when not given. */
export function noteCard(data: JsonObject, base: string, moved: Map<string, { rel: string; value: Json }> = new Map(), inputAssets?: Json): void {
  CARDS.set(data, { base, moved, inputAssets: inputAssets ?? CARDS.get(data)?.inputAssets });
}
/** Each asset's index in the source, which counts the null items dropped before the steps read them, when the two
 * lists line up (the reference's `aligned`); otherwise its index in `assets`. */
export function sourceAssetIndex(data: JsonObject, assets: readonly Json[]): (j: number) => number {
  const input = CARDS.get(data)?.inputAssets;
  const index = Array.isArray(input) ? input.flatMap((x, n) => (x === null ? [] : [n])) : [];
  const aligned = Array.isArray(input) && index.length === assets.length;
  return (j) => (aligned ? index[j]! : j);
}
export function noteBook(book: JsonObject, origin: BookOrigin): void {
  BOOKS.set(book, origin);
}
export function noteEntry(entry: JsonObject, origin: EntryOrigin): void {
  ENTRIES.set(entry, origin);
}

const describe = (v: Json): string => {
  const text = JSON.stringify(v);
  return text.length > 60 ? `${text.slice(0, 57)}...` : text;
};

/** The pointers (into the source) of the not-finite numbers this conversion read as absent; each has its own loss
 * change and kept original (lift.ts, readFinite). Set by dropRefused for the length of one pass. */
let FOUND: ReadonlySet<string> = new Set();

/** A dropped value that only holds what a not-finite number left of it (null, or containers of nothing else) and sits
 * at or around one: the value's loss is already reported and kept by readFinite, so the pass adds neither again. */
function reportedAlready(sourcePointer: string, v: Json): boolean {
  const hollow = (x: Json): boolean => x === null || (Array.isArray(x) ? x.every(hollow) : isObject(x) && Object.values(x).every(hollow));
  return hollow(v) && [...FOUND].some((p) => p === sourcePointer || p.startsWith(`${sourcePointer}/`));
}

function lossChange(rec: Recorder, path: string, before: Json, what: string): void {
  rec.add({ step: "schema", kind: "loss", path, before, after: undefined, specRef: "§2.3, App. C",
    message: `${what} ${describe(before)} is a value V4's schema refuses, so it was dropped. It is kept in extensions.ccedit.` });
}

/**
 * Drops each field of a V4 definition whose value the definition refuses (`skip`: fields the caller checks itself).
 * `drop(field)` reports and keeps it. Returns false when a required field is refused: the caller drops the whole object.
 */
function dropRefusedFields(o: JsonObject, def: FieldsDef, drop: (field: string, value: Json) => void, skip: readonly string[] = []): boolean {
  const { fields, required } = v4Fields(def);
  let ok = true;
  for (const f of fields) {
    if (!Object.hasOwn(o, f) || skip.includes(f) || v4Valid(`#/$defs/${def}/properties/${f}`, o[f])) continue;
    if (required.has(f)) {
      ok = false;
      continue;
    }
    const v = o[f]!;
    delete o[f];
    drop(f, v);
  }
  return ok;
}

/** Extras on: the locales of a map V4 refuses, dropped one at a time (a bad tag, or a locale V4 refuses). */
function dropLocales(locales: JsonObject, valid: (tag: string, locale: Json) => boolean, drop: (tag: string, locale: Json) => void): void {
  for (const [tag, locale] of Object.entries(locales)) {
    if (v4Valid("#/$defs/LanguageTag", tag) && valid(tag, locale)) continue;
    delete locales[tag];
    drop(tag, locale);
  }
}

const ENTRY_LOCALES = "#/$defs/LorebookEntry/properties/localizations";

/** One entry; false when it is dropped whole. `path` points at it in the V4 document. */
function entryPass(e: JsonObject, path: string, book: JsonObject, bookAt: string, i: number, rec: Recorder, extras: boolean): boolean {
  if (v4Valid("#/$defs/LorebookEntry", e)) return true;
  const origin = ENTRIES.get(e) ?? { at: `${bookAt}/entries/${i}`, place: i, source: clone(e), movedLocales: false };
  const { at } = origin;
  if (extras && isObject(e.localizations) && !v4Valid(ENTRY_LOCALES, e.localizations)) {
    const from = origin.movedLocales ? "/extensions/localizations" : "/localizations";
    dropLocales(e.localizations, (tag, l) => v4Valid(ENTRY_LOCALES, { [tag]: l }), (tag, l) => {
      keepOriginalOnce(e, `${from}${pointer(tag)}`, l);
      rec.specLoss(`${at}${from}${pointer(tag)}`, "dropped", origin.movedLocales ? "§13.4 step 7" : "§2.3");
      lossChange(rec, `${path}${pointer("localizations", tag)}`, l, `The ${tag} translation`);
    });
  }
  const ok = dropRefusedFields(e, "LorebookEntry", (f, v) => {
    rec.specLoss(`${at}${pointer(f)}`, "dropped", "§2.3");
    if (reportedAlready(`${at}${pointer(f)}`, v)) return;
    // Keeping one must not mend an extensions of the wrong type (extras off), which drops the entry whole below.
    if (isObject(e.extensions)) keepOriginalOnce(e, pointer(f), v);
    lossChange(rec, `${path}${pointer(f)}`, v, `The entry's ${f}`);
  }) && v4Valid("#/$defs/LorebookEntry", e);
  if (ok) return true;
  keepOriginalOnce(book, `/entries/${origin.place}`, clone(origin.source));
  rec.specLoss(at, "dropped", "§2.3");
  lossChange(rec, path, origin.source, "The lorebook entry");
  return false;
}

/** A book's own fields, then its entries. `path` points at it in the V4 document. */
function bookPass(book: JsonObject, path: string, rec: Recorder, extras: boolean): void {
  if (v4Valid("#/$defs/Lorebook", book)) return;
  const at = BOOKS.get(book)?.at ?? path;
  if (extras && isObject(book.localizations) && !v4Valid("#/$defs/Lorebook/properties/localizations", book.localizations)) {
    dropLocales(book.localizations, (tag, l) => v4Valid("#/$defs/Lorebook/properties/localizations", { [tag]: l }), (tag, l) => {
      keepOriginalOnce(book, pointer("localizations", tag), l);
      rec.specLoss(`${at}${pointer("localizations", tag)}`, "dropped", "§2.3");
      lossChange(rec, `${path}${pointer("localizations", tag)}`, l, `The book's ${tag} translation`);
    });
  }
  dropRefusedFields(book, "Lorebook", (f, v) => {
    keepOriginalOnce(book, pointer(f), v);
    rec.specLoss(`${at}${pointer(f)}`, "dropped", "§2.3");
    lossChange(rec, `${path}${pointer(f)}`, v, `The book's ${f}`);
  }, ["entries"]);
  if (!Array.isArray(book.entries)) return;
  const kept: Json[] = [];
  book.entries.forEach((e, i) => {
    if (!isObject(e) || entryPass(e, `${path}/entries/${kept.length}`, book, at, i, rec, extras)) kept.push(e);
  });
  if (kept.length !== book.entries.length) book.entries = kept;
}

const CARD_LOCALE = "#/$defs/Localization";

/** The card's data: its own fields, then its assets and its book. */
function cardPass(data: JsonObject, rec: Recorder, extras: boolean): void {
  const origin: CardOrigin = CARDS.get(data) ?? { base: "/data", moved: new Map() };
  const { base, moved } = origin;
  const keep = (rel: string, v: Json) => keepOriginalOnce(data, `${base}${rel}`, v);
  if (v4Valid("#/$defs/CardData", data)) return;
  {
    const lz = data.localizations;
    if (extras && isObject(lz) && !v4Valid("#/$defs/CardData/properties/localizations", lz)) {
      const from = moved.get("localizations");
      dropLocales(lz, (_, l) => v4Valid(CARD_LOCALE, l), (tag, l) => {
        const rel = `${from?.rel ?? "/localizations"}${pointer(tag)}`;
        keep(rel, l);
        rec.specLoss(`${base}${rel}`, "dropped", from ? "§13.3" : "§2.3");
        lossChange(rec, pointer("data", "localizations", tag), l, `The ${tag} locale`);
      });
    }
    dropRefusedFields(data, "CardData", (f, v) => {
      // Extras on, a 3.1 key that moved is dropped where it came from, as §13.3 drops one (extras off, card.ts did).
      const from = moved.get(f);
      const rel = from?.rel ?? pointer(f);
      keep(rel, from ? from.value : v);
      rec.specLoss(`${base}${rel}`, "dropped", from ? "§13.3" : "§2.3");
      lossChange(rec, pointer("data", f), v, `data.${f}`);
    }, ["assets", "character_book"]);
  }
  const assets = data.assets;
  if (Array.isArray(assets)) {
    const kept: Json[] = [];
    // Each asset's index in the source, which counts the null items dropped before this pass, when the two lists line
    // up (the reference's `aligned`); otherwise its index here.
    const sourceIndex = sourceAssetIndex(data, assets);
    assets.forEach((a, j) => {
      const i = sourceIndex(j);
      // An item that is no object is of the wrong type, dropped as toV4 drops it (CHOICES.md, "Step 3, schema").
      if (isObject(a) && v4Valid("#/$defs/Asset", a)) {
        kept.push(a);
        return;
      }
      const before = clone(a);
      const ok = isObject(a) && dropRefusedFields(a, "Asset", (f, v) => {
        keep(pointer("assets", i, f), v);
        rec.specLoss(`${base}${pointer("assets", i, f)}`, "dropped", "§2.3");
        lossChange(rec, pointer("data", "assets", kept.length, f), v, `The asset's ${f}`);
      }) && v4Valid("#/$defs/Asset", a);
      if (ok) {
        kept.push(a);
        return;
      }
      keep(pointer("assets", i), before);
      rec.specLoss(`${base}${pointer("assets", i)}`, "dropped", "§2.3");
      lossChange(rec, pointer("data", "assets", kept.length), before, "The asset");
    });
    if (kept.length !== assets.length) data.assets = kept;
  } else if (assets !== undefined) {
    // An `assets` that isn't a list is of the wrong type (§2.3), dropped as toV4 drops it, extras off too.
    keep("/assets", assets);
    delete data.assets;
    rec.specLoss(`${base}/assets`, "dropped", "§2.3");
    lossChange(rec, "/data/assets", assets, "data.assets");
  }
  const book = data.character_book;
  if (isObject(book)) bookPass(book, "/data/character_book", rec, extras);
  else if (extras && book !== undefined) {
    keep("/character_book", book);
    delete data.character_book;
    rec.specLoss(`${base}/character_book`, "dropped", "§2.3");
    lossChange(rec, "/data/character_book", book, "data.character_book");
  }
}

/** The schema pass over a lifted document. `converted`: the document was converted from an older form (extras off,
 * a V4 document is left as it was read). */
export function dropRefused(doc: JsonObject, kind: "card" | "lorebook", rec: Recorder, extras: boolean, converted: boolean, found: ReadonlySet<string> = new Set()): void {
  // A V4 document is read as it is, extras on too: a value it holds that V4 refuses stays for the editor to show with
  // its warning (permissive reading; validation lists it). The reference's toV4 returns a V4 card as it is.
  if (!converted) return;
  if (!isObject(doc.data)) return;
  FOUND = found;
  try {
    if (kind === "lorebook") bookPass(doc.data, "/data", rec, extras);
    else cardPass(doc.data, rec, extras);
  } finally {
    FOUND = new Set();
  }
}
