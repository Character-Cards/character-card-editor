// Phase 14: the repairs that lose nothing, on by ccedit's extras. Each makes a value schema-valid, keeps the original
// under extensions.ccedit.original and records a mechanical change (step "lossless"). A value no lossless repair
// reaches stays as written; validation lists it.
import { clone, isObject, type Json, type JsonObject } from "../json.ts";
import { pointer } from "../patch.ts";
import { keepOriginal, type Recorder } from "../recorder.ts";
import { parseNumber } from "../text.ts";

/** A language tag as the V4 schema's LanguageTag checks it (its general shape). */
export const SCHEMA_TAG = /^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$/;
const EXT = /^[a-z0-9]+$/;

/** `en_US` / `EN-us` as `en-US`: underscores to hyphens, the language lower, a two-letter region upper. Undefined when
 * the result is no tag. */
export function normalizeTag(tag: string): string | undefined {
  const parts = tag.replaceAll("_", "-").split("-");
  const fixed = parts.map((p, i) => (i === 0 ? p.toLowerCase() : /^[A-Za-z]{2}$/.test(p) ? p.toUpperCase() : p));
  const out = fixed.join("-");
  return SCHEMA_TAG.test(out) ? out : undefined;
}

function change(rec: Recorder, path: string, before: Json, after: Json, message: string): void {
  rec.add({ step: "lossless", kind: "mechanical", path, before, after, specRef: "§13 phase 14",
    message: `${message} The original is kept in extensions.ccedit.` });
}

/** A number as text that parses wholly as a finite number, else undefined. */
const numeric = (v: Json): number | undefined => {
  if (typeof v !== "string") return undefined;
  const n = parseNumber(v);
  return n !== undefined && Number.isFinite(n) ? n : undefined;
};

/** A book's scan_depth and token_budget: a numeric string read as its number, a fraction floored (a negative stays).
 * `path` is the book in the V4 document. */
export function repairBookNumbers(book: JsonObject, path: string, rec: Recorder): void {
  for (const key of ["scan_depth", "token_budget"]) {
    const v = book[key];
    if (v === undefined) continue;
    let n: number | undefined = typeof v === "number" ? v : numeric(v);
    if (n === undefined) continue;
    if (n >= 0 && !Number.isInteger(n)) n = Math.floor(n);
    if (n === v) continue;
    keepOriginal(book, `/${key}`, v);
    book[key] = n;
    change(rec, `${path}/${key}`, v, n, typeof v === "string"
      ? `${key} ${JSON.stringify(v)} was read as the number ${n}.` : `${key} ${v} was made ${n}: it must be a whole number.`);
  }
}

/** The tag a locale key `tag` becomes among `taken`, or undefined when it stays. */
function renamed(tag: string, taken: readonly string[]): string | undefined {
  if (SCHEMA_TAG.test(tag)) return undefined;
  const fixed = normalizeTag(tag);
  if (fixed === undefined || taken.some((t) => t.toLowerCase() === fixed.toLowerCase())) return undefined;
  return fixed;
}

/** The locales of `holder[key]` with every key that is no tag but has a lossless form renamed, in place. `keep` records
 * the original. */
function repairLocaleKeys(locales: JsonObject, path: string, keep: (tag: string, v: Json) => void, rec: Recorder): void {
  const keys = Object.keys(locales);
  const entries = Object.entries(locales);
  let changed = false;
  const taken = [...keys];
  const out: [string, Json][] = entries.map(([tag, loc]) => {
    const fixed = renamed(tag, taken.filter((t) => t !== tag));
    if (fixed === undefined) return [tag, loc];
    taken.push(fixed);
    keep(tag, clone(loc));
    changed = true;
    change(rec, path, tag, fixed, `The locale key ${JSON.stringify(tag)} was written ${JSON.stringify(fixed)}, the form of a language tag.`);
    return [fixed, loc];
  });
  if (!changed) return;
  for (const k of keys) delete locales[k];
  for (const [k, v] of out) locales[k] = v;
}

/** An entry's locale keys (§8), after its other steps. `path` points at the entry in the V4 document. */
export function repairEntryLocales(e: JsonObject, path: string, rec: Recorder): void {
  if (!isObject(e.localizations)) return;
  repairLocaleKeys(e.localizations, `${path}/localizations`, (tag, v) => keepOriginal(e, pointer("localizations", tag), v), rec);
}

const dedupe = (list: Json[]): Json[] => {
  const seen = new Set<string>();
  return list.filter((x) => {
    const k = JSON.stringify(x);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

/** The card's own fields (V3 data or V4 data, after every other step). `keep(rel, value)` keeps an original at `rel`
 * inside data (keyed from the source root by the caller); `moved` holds the 3.1 keys that came from extensions, whose
 * original sits at their old pointer. */
export function repairCard(data: JsonObject, keep: (rel: string, value: Json) => void, rec: Recorder, moved: JsonObject): void {
  // 1. Dates as numbers.
  for (const key of ["creation_date", "modification_date"]) {
    const n = numeric(data[key]!);
    if (n === undefined) continue;
    keep(`/${key}`, data[key]!);
    change(rec, `/data/${key}`, data[key]!, n, `${key} ${JSON.stringify(data[key])} was read as the number ${n}.`);
    data[key] = n;
  }
  // 3. Asset ext.
  if (Array.isArray(data.assets)) {
    data.assets.forEach((a, i) => {
      if (!isObject(a) || typeof a.ext !== "string" || EXT.test(a.ext)) return;
      const fixed = (a.ext.startsWith(".") ? a.ext.slice(1) : a.ext).toLowerCase();
      if (!EXT.test(fixed)) return;
      keep(`/assets/${i}/ext`, a.ext);
      change(rec, `/data/assets/${i}/ext`, a.ext, fixed, `The asset's ext ${JSON.stringify(a.ext)} was written ${JSON.stringify(fixed)}.`);
      a.ext = fixed;
    });
  }
  // 4. Locale tags.
  if (typeof data.language === "string" && !SCHEMA_TAG.test(data.language)) {
    const fixed = normalizeTag(data.language);
    if (fixed !== undefined) {
      keep("/language", data.language);
      change(rec, "/data/language", data.language, fixed, `The language ${JSON.stringify(data.language)} was written ${JSON.stringify(fixed)}, the form of a language tag.`);
      data.language = fixed;
    }
  }
  if (isObject(data.localizations)) repairLocaleKeys(data.localizations, "/data/localizations", (tag, v) => keep(pointer("localizations", tag), v), rec);
  // 5. Duplicates.
  const pov = data.user_pov;
  if (isObject(pov) && Array.isArray(pov.genders)) {
    const once = dedupe(pov.genders);
    if (once.length !== pov.genders.length) {
      keep(`${moved.user_pov !== undefined ? "/extensions" : ""}/user_pov/genders`, pov.genders);
      change(rec, "/data/user_pov/genders", pov.genders, once, "user_pov.genders had repeated items; each is kept once.");
      pov.genders = once;
    }
  }
  if (Array.isArray(data.scripts)) {
    data.scripts.forEach((s, i) => {
      if (!isObject(s) || !Array.isArray(s.targets)) return;
      const once = dedupe(s.targets);
      if (once.length === s.targets.length) return;
      keep(`/scripts/${i}/targets`, s.targets);
      change(rec, `/data/scripts/${i}/targets`, s.targets, once, "A script's targets had repeated items; each is kept once.");
      s.targets = once;
    });
  }
  // 6. A string source is a one-item list.
  if (typeof data.source === "string") {
    keep("/source", data.source);
    change(rec, "/data/source", data.source, [data.source], "source was text and was made a list of one.");
    data.source = [data.source];
  }
}
