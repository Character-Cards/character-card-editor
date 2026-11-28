import { repairEntryLocales } from "./lossless.ts";
import { clone, deepEqual, dictOf, isIdLike, isObject, own, pyTruthy, string, withoutNulls, type Json, type JsonObject } from "../json.ts";
import { pointer } from "../patch.ts";
import { keepOriginal, markDerived, refuseLosses, type Recorder } from "../recorder.ts";
import { wrongItems } from "./wrong-items.ts";
import { macros } from "../text.ts";
import {
  decoratorName, decoratorValue, escapeItem, gatherV3, joinContent, joinList, leadingRun, splitList, withoutDecorators,
  type RunParts,
} from "../decorators.ts";
import { isPatternForm } from "../validate/pattern.ts";
import { v4Valid } from "../validate/schema.ts";
import { atDepthLines, derivesDecorators, PLACEMENT, probabilityLines, wordMatchLines } from "./st-settings.ts";

export interface EntryContext {
  /** §13.4 step 2's decision for this entry (book.ts): undefined when it keeps its id, else its new id. */
  newId: number | undefined;
  /** JSON Pointer of the entry in the V4 document (for changes). */
  path: string;
  /** JSON Pointer of the entry in the source document (for spec losses). */
  at: string;
  rec: Recorder;
  /** The card is already V4: only a reader's duties (§2.3, §13.4 for removed fields). */
  fromV4: boolean;
  /** ccedit's extras (default on): where §13.4 as the reference libraries read it copies a value V4 doesn't allow,
   * the value is made valid instead, the original kept and the loss recorded. Off: exactly the reference's choice. */
  extras?: boolean;
  /** Phase 13: the repairs that lose nothing (lossless.ts), on with extras. */
  lossless?: boolean;
}

export const ENTRY_FIELDS = new Set([
  "id", "name", "comment", "keys", "use_regex", "case_sensitive", "constant", "enabled", "content",
  "insertion_order", "priority", "localizations", "extensions",
]);

/** secondary_keys read as §13.4 step 5 says (packages/CHOICES.md, "Step 5, reading"): from an array its string items,
 * not trimmed; a string split at every comma, each part trimmed of spaces only; empty keys left out in both forms. Any
 * other type is an empty list. */
export function readSecondary(value: Json | undefined): string[] {
  if (typeof value === "string") return value.split(",").map((k) => k.replace(/^ +| +$/g, "")).filter((k) => k !== "");
  if (Array.isArray(value)) return value.filter((k): k is string => typeof k === "string" && k !== "");
  return [];
}

/** A second key holding CR or LF can't become a decorator item: it would end the line and inject its own line
 * (character-card-specs CHOICES "Step 5, line ends"). */
export const hasLineEnd = (key: string): boolean => key.includes("\n") || key.includes("\r");

/** The second keys of `value` that hold a line end, each with the pointer (relative to the entry) it is reported at:
 * `/secondary_keys/<i>` for a list item, `/secondary_keys` for a key split from a string. */
export function lineEndKeys(value: Json | undefined): { key: string; at: string; value: Json }[] {
  if (typeof value === "string") {
    const bad = readSecondary(value).filter(hasLineEnd);
    return bad.length ? [{ key: bad.join(","), at: "/secondary_keys", value }] : [];
  }
  if (!Array.isArray(value)) return [];
  return value.flatMap((k, i) => (typeof k === "string" && hasLineEnd(k) ? [{ key: k, at: `/secondary_keys/${i}`, value: k }] : []));
}

/** §13.4 step 5: SillyTavern's `selectiveLogic`, a value not in the table read as absent (0). */
function selectiveLogic(ext: JsonObject): 0 | 1 | 2 | 3 {
  const v = ext.selectiveLogic;
  return v === 1 || v === 2 || v === 3 ? v : 0;
}

/** The entry as the steps build it. */
interface Building {
  /** The entry being built. */
  e: JsonObject;
  /** The source entry, as it came (a copy). */
  src: JsonObject;
  /** The source entry's extensions as an object: SillyTavern's settings are read from it. */
  ext: JsonObject;
  /** The content: the run (step 8's lines, then those steps 3, 5 and 6 add) and what follows it. */
  parts: RunParts;
  /** The lines step 8 took: "the entry's decorators" of steps 3, 5 and 6. */
  author: readonly string[];
  /** The content as it came (text, or "" when it wasn't text). */
  original: string;
  /** A line was added or changed (a V4 card's content is rewritten only then, §2.6). */
  touched: boolean;
}

const listedRaw = (v: Json | undefined): Json[] => (Array.isArray(v) ? v : []);
const has = (lines: readonly string[], ...names: string[]): boolean => lines.some((l) => names.includes(decoratorName(l) ?? ""));

/** The entry's fields read: nulls as absent (§2.3), extensions as an object. */
function read(entry: JsonObject, ctx: EntryContext): Building {
  const { rec, path } = ctx;
  const src = clone(entry);
  const e: JsonObject = {};
  const nulls: string[] = [];
  for (const [k, v] of Object.entries(src)) {
    if (v === null && ENTRY_FIELDS.has(k)) {
      nulls.push(k);
      continue;
    }
    own(e, k, ENTRY_FIELDS.has(k) && k !== "extensions" ? withoutNulls(v) : clone(v));
  }
  if (nulls.length) {
    rec.add({ step: "nulls-and-types", kind: "info", path, before: undefined, after: undefined, specRef: "§2.3",
      message: `Null fields of this lorebook entry were read as absent: ${nulls.join(", ")}.` });
  }
  // One extensions object for the whole conversion, so every keepOriginal below lands in it.
  const ext0 = e.extensions;
  e.extensions = { ...dictOf(ext0) };
  if (ext0 !== undefined && !isObject(ext0)) {
    keepOriginal(e, "/extensions", ext0);
    rec.add({ step: "nulls-and-types", kind: "loss", path: `${path}/extensions`, before: ext0, after: {}, specRef: "§2.3",
      message: "This entry's extensions weren't an object and were read as empty." });
  }
  const original = typeof e.content === "string" ? e.content : "";
  if (e.content !== undefined && typeof e.content !== "string") {
    keepOriginal(e, "/content", e.content);
    if (!ctx.fromV4) ctx.rec.specLoss(`${ctx.at}/content`, "dropped", "§13.4 step 1");
    rec.add({ step: "lorebook.defaults", kind: "loss", path: `${path}/content`, before: e.content, after: "", specRef: "§2.3",
      message: "This entry's content wasn't text and was read as empty." });
  }
  // Step 8's reading comes first: steps 3, 5 and 6 speak of the lines it takes. A V4 card is read as §9.1 says.
  const parts = ctx.fromV4 ? leadingRun(original) : gatherV3(original);
  return { e, src, ext: dictOf(src.extensions), parts, author: [...parts.run], original, touched: false };
}

/** Step 1: `use_regex` missing becomes false, `enabled` true, `insertion_order` 0 (and `keys` an empty list, §8.2). A
 * present value of the wrong type is a loss; an absent one is just defaulted. */
function step1Defaults(b: Building, ctx: EntryContext): void {
  const { rec, path, at } = ctx;
  const { e, src } = b;
  const defaulted: string[] = [];
  // packages/CHOICES.md, "Step 1": each removed value is reported dropped at its own pointer (not a V4 reader's repair).
  const lose = (rel: string) => {
    if (!ctx.fromV4) rec.specLoss(`${at}${rel}`, "dropped", "§13.4 step 1");
  };
  const wrongType = (field: string, ok: boolean, fallback: Json): void => {
    const v = e[field];
    if (ok) return;
    if (v === undefined) defaulted.push(field);
    else {
      keepOriginal(e, `/${field}`, v);
      lose(`/${field}`);
      rec.add({ step: "lorebook.defaults", kind: "loss", path: `${path}/${field}`, before: v, after: fallback, specRef: "§2.3",
        message: `This entry's ${field} had the wrong type and was read as ${JSON.stringify(fallback)}.` });
    }
    e[field] = fallback;
  };
  wrongType("use_regex", typeof e.use_regex === "boolean", false);
  wrongType("enabled", typeof e.enabled === "boolean", true);
  wrongType("insertion_order", typeof e.insertion_order === "number", 0);
  const keys0 = e.keys;
  if (Array.isArray(keys0)) {
    // Before anything is built for the keys: more wrong items than a report holds (RESULT.audit7 P4).
    if (!ctx.fromV4) refuseLosses(wrongItems(listedRaw(src.keys)));
    const keys = keys0.filter((k): k is string => typeof k === "string");
    if (keys.length !== keys0.length) {
      keepOriginal(e, "/keys", keys0);
      // At its index in the input, counting the null items (dropped without a report).
      listedRaw(src.keys).forEach((k, i) => k !== null && typeof k !== "string" && lose(`/keys/${i}`));
      rec.add({ step: "lorebook.defaults", kind: "loss", path: `${path}/keys`, before: keys0, after: keys, specRef: "§2.3",
        message: "Keys that aren't text were left out of this entry's keys." });
    }
    e.keys = keys;
  } else {
    if (keys0 === undefined) defaulted.push("keys");
    else {
      keepOriginal(e, "/keys", keys0);
      lose("/keys");
      rec.add({ step: "lorebook.defaults", kind: "loss", path: `${path}/keys`, before: keys0, after: [], specRef: "§2.3",
        message: "This entry's keys weren't a list and were read as none." });
    }
    e.keys = [];
  }
  if (defaulted.length) {
    rec.add({ step: "lorebook.defaults", kind: "mechanical", path, before: undefined,
      after: Object.fromEntries(defaulted.map((k) => [k, e[k]!])), specRef: "§13.4 step 1",
      message: `Missing fields of this entry were given their defaults: ${defaulted.join(", ")}.` });
  }
}

/** Step 2: the id book.ts chose (`entryIds`) for an entry without a usable one, or with an earlier entry's. */
function step2Id(b: Building, ctx: EntryContext): void {
  const { rec, path, at } = ctx;
  const { e } = b;
  // packages/CHOICES.md, "Step 2, `id`": a number that is not whole is rounded down, not reported (book.ts compares
  // the rounded id). A V4 card's is a reader's repair, and is left to the id check below.
  if (!ctx.fromV4 && typeof e.id === "number" && !Number.isInteger(e.id)) {
    const whole = Math.floor(e.id);
    keepOriginal(e, "/id", e.id);
    rec.add({ step: "lorebook.ids", kind: "mechanical", path: `${path}/id`, before: e.id, after: whole, specRef: "§13.4 step 2, §2.3",
      message: `The entry's id ${e.id} was rounded down to ${whole}; the old value is kept in extensions.ccedit.` });
    e.id = whole;
  }
  if (ctx.newId === undefined) return;
  const id = e.id;
  e.id = ctx.newId;
  if (id === "" && ctx.lossless) {
    // Phase 13: an id of empty text is no id (the schema wants one character); giving a new one loses nothing.
    keepOriginal(e, "/id", id);
    rec.add({ step: "lorebook.ids", kind: "mechanical", path: `${path}/id`, before: id, after: e.id, specRef: "§13.4 step 2, §8.2",
      message: "The entry's id was empty text, so it was given a new one. The old value is kept in extensions.ccedit." });
  } else if (id !== undefined && !isIdLike(id, !ctx.fromV4)) {
    // packages/CHOICES.md, "Step 3, schema": converting, an id of "" is read as absent and reported, as one of the wrong
    // type is.
    keepOriginal(e, "/id", id);
    rec.specLoss(`${at}/id`, "dropped", "§13.4 step 2");
    rec.add({ step: "lorebook.ids", kind: "loss", path: `${path}/id`, before: id, after: e.id, specRef: "§13.4 step 2, §2.3",
      message: "The entry's id was neither a string nor a whole number; it was given a new one, and the old value is kept in extensions.ccedit." });
  } else {
    rec.add({ step: "lorebook.ids", kind: "mechanical", path: `${path}/id`, before: id, after: e.id, specRef: "§13.4 step 2",
      message: id === undefined ? "The entry was given an id." : "An earlier entry has this id, so the entry was given a new one." });
  }
}

/** Step 3: `position` removed; `before_char`/`after_char` adds its `@@position` line, unless the entry's decorators
 * already place it or `extensions.position` is 4. A position removed with no line is dropped. */
function step3Position(b: Building, ctx: EntryContext): void {
  const { rec, path, at } = ctx;
  const { e } = b;
  if (!Object.hasOwn(e, "position")) return;
  const position = e.position!;
  delete e.position;
  // packages/CHOICES.md, "Step 3": a null position is removed without a report.
  if (position === null) return;
  const places = has(b.author, ...PLACEMENT);
  if ((position === "before_char" || position === "after_char") && !places && b.ext.position !== 4) {
    const line = `@@position ${position}`;
    b.parts.run.push(line);
    b.touched = true;
    rec.add({ step: "lorebook.position", kind: "mechanical", path: `${path}/content`, before: position, after: line,
      specRef: "§13.4 step 3", message: `The entry's position became ${line}.` });
    return;
  }
  keepOriginal(e, "/position", position);
  rec.specLoss(`${at}/position`, "dropped", "§13.4 step 3");
  const why = places ? "the entry's own placement decorator wins"
    : b.ext.position === 4 ? "SillyTavern places the entry in the chat history (extensions.position 4)"
    : "it isn't before_char or after_char";
  rec.add({ step: "lorebook.position", kind: "loss", path, before: position, after: undefined, specRef: "§13.4 step 3",
    message: `The entry's position ${JSON.stringify(position)} was removed with no line added: ${why}. It is kept in extensions.ccedit.` });
}

/** Step 4: `use_regex` true with a counted key (`keys`, and second keys when `selective` is true) that is not
 * `/pattern/flags` becomes false; each key of that form is then plain text, reported changed. */
function step4Regex(b: Building, ctx: EntryContext): void {
  const { rec, path, at } = ctx;
  const { e, src } = b;
  if (e.use_regex !== true) return;
  const counted: [string, string][] = [];
  if (Array.isArray(src.keys)) src.keys.forEach((k, i) => typeof k === "string" && counted.push([k, `/keys/${i}`]));
  if (src.selective === true) {
    const s = src.secondary_keys;
    if (typeof s === "string") for (const k of readSecondary(s)) counted.push([k, "/secondary_keys"]);
    else if (Array.isArray(s)) s.forEach((k, i) => typeof k === "string" && k !== "" && counted.push([k, `/secondary_keys/${i}`]));
  }
  const isPattern = isPatternForm;
  if (counted.every(([k]) => isPattern(k))) return;
  e.use_regex = false;
  keepOriginal(e, "/use_regex", true);
  const changed = counted.filter(([k]) => isPattern(k));
  for (const [, p] of changed) rec.specLoss(`${at}${p}`, "changed", "§13.4 step 4");
  rec.add({ step: "lorebook.use-regex", kind: "mechanical", path: `${path}/use_regex`, before: true, after: false, specRef: "§13.4 step 4",
    message: `use_regex became false: a key isn't written /pattern/flags.${changed.length ? ` ${changed.map(([k]) => k).join(", ")} now match as plain text.` : ""}` });
}

/** Step 5: `secondary_keys` and `selective` removed; with `selective` true, second keys and `use_regex` not true, the
 * keys become the decorator lines `extensions.selectiveLogic` chooses; otherwise they are dropped. */
function step5Secondary(b: Building, ctx: EntryContext): void {
  const { rec, path, at } = ctx;
  const { e, src } = b;
  const hadSecondary = Object.hasOwn(e, "secondary_keys");
  const hadSelective = Object.hasOwn(e, "selective");
  delete e.secondary_keys;
  delete e.selective;
  const raw = src.secondary_keys;
  // "Step 5, line ends": a key holding CR or LF is dropped and reported at its own pointer; the rest go on.
  const lineEnds = lineEndKeys(raw);
  for (const bad of lineEnds) {
    keepOriginal(e, bad.at, bad.value);
    rec.specLoss(`${at}${bad.at}`, "dropped", "§13.4 step 5");
    rec.add({ step: "lorebook.secondary-keys", kind: "loss", path, before: bad.value, after: undefined, specRef: "§13.4 step 5",
      message: "A second key holding a line break was dropped: as a decorator item it would have added a line of its own." });
  }
  const keys = readSecondary(raw).filter((k) => !hasLineEnd(k));
  let dropped = false;
  // packages/CHOICES.md, "Step 5, reports": reported only when the list read is not empty.
  const drop = (message: string, report = true) => {
    dropped = true;
    keepOriginal(e, "/secondary_keys", raw!);
    if (hadSelective) keepOriginal(e, "/selective", src.selective!);
    if (report) rec.specLoss(`${at}/secondary_keys`, "dropped", "§13.4 step 5");
    rec.add({ step: "lorebook.secondary-keys", kind: "loss", path, before: raw!, after: undefined, specRef: "§13.4 step 5", message });
  };
  const nonString = Array.isArray(raw) ? raw.filter((k) => typeof k !== "string") : [];
  if (src.selective === true && keys.length && e.use_regex !== true) {
    const logic = selectiveLogic(b.ext);
    const run = b.parts.run;
    const authorAt = (name: string) => b.author.findIndex((l) => decoratorName(l) === name);
    if (logic === 2 && authorAt("exclude_keys") >= 0) {
      const i = authorAt("exclude_keys");
      const line = `@@exclude_keys ${joinList([...splitList(decoratorValue(run[i]!) ?? ""), ...keys])}`;
      rec.add({ step: "lorebook.secondary-keys", kind: "mechanical", path: `${path}/content`, before: run[i]!, after: line,
        specRef: "§13.4 step 5", message: "The entry's second keys (selectiveLogic 2) joined its own @@exclude_keys line." });
      run[i] = line;
      b.touched = true;
    } else if (logic === 1 && authorAt("exclude_keys_all") >= 0) {
      drop("The entry's second keys (selectiveLogic 1) were dropped: its own @@exclude_keys_all line wins.");
    } else {
      const name = logic === 1 ? "exclude_keys_all" : logic === 2 ? "exclude_keys" : "additional_keys";
      const lines = logic === 3 ? keys.map((k) => `@@additional_keys ${escapeItem(k)}`) : [`@@${name} ${joinList(keys)}`];
      const before = authorAt(name);
      run.splice(before >= 0 ? before : run.length, 0, ...lines);
      b.touched = true;
      rec.add({ step: "lorebook.secondary-keys", kind: "mechanical", path: `${path}/content`, before: raw!, after: lines,
        specRef: "§13.4 step 5", message: `The entry's second keys (selectiveLogic ${logic}) became ${lines.length > 1 ? "one @@additional_keys line per key" : `an @@${name} line`}.` });
    }
  } else if (keys.length) {
    drop("The entry's second keys were dropped: V3 ignores them unless selective is true and use_regex is not.");
  } else if (raw !== undefined && raw !== null && typeof raw !== "string" && !Array.isArray(raw)) {
    drop("The entry's secondary_keys weren't a list or text and were dropped.", false);
  } else if (hadSecondary || hadSelective) {
    rec.add({ step: "lorebook.secondary-keys", kind: "info", path, before: undefined, after: undefined, specRef: "§13.4 step 5",
      message: "The entry's empty secondary_keys and selective fields were removed." });
  }
  if (nonString.length && !dropped) {
    // Not reported: step 5 reads only the string items ("Step 5, reading").
    keepOriginal(e, "/secondary_keys", nonString);
    rec.add({ step: "lorebook.secondary-keys", kind: "loss", path, before: nonString, after: undefined, specRef: "§13.4 step 5",
      message: "Second keys that aren't text were left out." });
  }
}

/** Step 6: SillyTavern's at-depth, probability and whole-word settings add their decorator lines, unless the entry's
 * own decorators already say it (then the setting is kept in extensions, unconverted). Settings with no V4 form here
 * are kept too. The settings stay in `extensions`. */
function step6StSettings(b: Building, ctx: EntryContext): void {
  const { rec, path, at } = ctx;
  const { ext, author } = b;
  const kept: string[] = [];
  const keep = (...keys: string[]) => {
    for (const k of keys) {
      if (!Object.hasOwn(ext, k) || ext[k] === null) continue;
      // packages/CHOICES.md, "Step 6, `kept`": beside the author's placement, depth only when a number, role only
      // when 0, 1 or 2.
      if (k === "depth" && typeof ext.depth !== "number") continue;
      if (k === "role" && ext.role !== 0 && ext.role !== 1 && ext.role !== 2) continue;
      rec.specLoss(`${at}${pointer("extensions", k)}`, "kept", "§13.4 step 6");
      kept.push(k);
    }
  };
  const added: string[] = [];
  if (ext.position === 4) {
    if (has(author, ...PLACEMENT)) keep("position", "depth", "role");
    else {
      const [depth, role] = atDepthLines(ext);
      added.push(depth!);
      if (role !== undefined) {
        if (has(author, "role")) keep("role");
        else added.push(role);
      }
    }
  } else if (typeof ext.position === "number" && [2, 3, 5, 6, 7].includes(ext.position)) keep("position");
  const probability = probabilityLines(ext);
  if (probability.length) {
    if (has(author, "probability")) keep("probability", "useProbability");
    else added.push(...probability);
  }
  const words = wordMatchLines(ext);
  if (words.length) {
    if (has(author, "match_full_word", "match_partial_word")) keep("match_whole_words");
    else added.push(...words);
  }
  // Appendix F.1 gives these a V4 form; §13.4 leaves them to a converter that follows the appendix.
  if (ext.exclude_recursion === true) keep("exclude_recursion");
  if (ext.prevent_recursion === true) keep("prevent_recursion");
  // "Step 6, `kept`": delay when it is a number above 0.
  if (typeof ext.delay === "number" && ext.delay > 0) keep("delay");
  if (added.length) {
    b.parts.run.push(...added);
    b.touched = true;
    rec.add({ step: "lorebook.st-settings", kind: "mechanical", path: `${path}/content`, before: undefined, after: added,
      specRef: "§13.4 step 6", message: `SillyTavern's settings of this entry became ${added.join(", ")}.` });
  }
  if (kept.length) {
    rec.add({ step: "lorebook.st-settings", kind: "info", path: `${path}/extensions`, before: undefined, after: undefined,
      specRef: "§13.4 step 6", message: `§13.4 leaves these SillyTavern settings in extensions, unconverted (the entry's own line won, or step 6 doesn't convert them): ${kept.join(", ")}.` });
  }
}

/** The fields of an entry's locale (§8): a null in one is read as absent; the lists lose their null items. */
const LOCALE_LISTS = new Set(["keys", "additional_keys"]);
const LOCALE_FIELDS = new Set(["content", "name", "comment", "base_hash", ...LOCALE_LISTS]);

/** Step 7: `extensions.localizations` becomes `localizations`, a locale's `secondary_keys` renamed `additional_keys`;
 * under `selectiveLogic` 1, 2 or 3 those are dropped instead. */
function step7Locales(b: Building, ctx: EntryContext): void {
  const { rec, path, at } = ctx;
  const { e } = b;
  const ext = e.extensions as JsonObject;
  if (!Object.hasOwn(ext, "localizations")) return;
  const locales = ext.localizations!;
  delete ext.localizations;
  const logic = b.ext.selectiveLogic;
  const drops = logic === 1 || logic === 2 || logic === 3;
  if (isObject(locales)) {
    // packages/CHOICES.md, "Step 7, a locale": a null locale is removed, one that is not an object copied; in a
    // locale, nulls are removed from the fields V4 gives it (and null items from its key lists), and every other
    // field is copied as it is. "Step 7, second keys": `secondary_keys` are read as step 5 reads them and follow the
    // locale's `additional_keys`.
    const moved: JsonObject = {};
    for (const [tag, found] of Object.entries(locales)) {
      if (found === null) continue;
      if (!isObject(found)) {
        // V4 has no such locale (§8): it is left out, kept, and the loss recorded; extras off, reported dropped
        // (packages/CHOICES.md, "Step 3, schema").
        keepOriginal(e, pointer("extensions", "localizations", tag), clone(found));
        if (ctx.extras === false) rec.specLoss(`${at}${pointer("extensions", "localizations", tag)}`, "dropped", "§13.4 step 7");
        rec.add({ step: "lorebook.entry-locales", kind: "loss", path: `${path}${pointer("localizations", tag)}`, before: found, after: undefined,
          specRef: "§13.4 step 7, §8", message: `The ${tag} translation wasn't an object and was left out. It is kept in extensions.ccedit.` });
        continue;
      }
      const loc: JsonObject = {};
      for (const [k, v] of Object.entries(found)) {
        if (k === "secondary_keys") continue;
        if (LOCALE_FIELDS.has(k)) {
          if (v === null) continue;
          own(loc, k, LOCALE_LISTS.has(k) && Array.isArray(v) ? v.filter((x) => x !== null).map(clone) : clone(v));
        } else own(loc, k, clone(v));
      }
      const second = found.secondary_keys;
      if (second !== undefined && second !== null) {
        const p = pointer("extensions", "localizations", tag, "secondary_keys");
        const keys = readSecondary(second);
        if (drops) {
          keepOriginal(e, p, second);
          if (keys.length) rec.specLoss(`${at}${p}`, "dropped", "§13.4 step 7");
          rec.add({ step: "lorebook.entry-locales", kind: "loss", path: `${path}${pointer("localizations", tag)}`, before: second, after: undefined,
            specRef: "§13.4 step 7", message: `The ${tag} translation's second keys were dropped: V4 has no place for them under selectiveLogic ${String(logic)}. They are kept in extensions.ccedit.` });
        } else {
          const had = loc.additional_keys;
          if (had !== undefined && !Array.isArray(had)) keepOriginal(e, pointer("extensions", "localizations", tag, "additional_keys"), had);
          if (!Array.isArray(second) || keys.length !== second.length) keepOriginal(e, p, second);
          loc.additional_keys = [...(Array.isArray(had) ? had : []), ...keys];
        }
      }
      if (ctx.extras === false && !v4Valid("#/$defs/LorebookEntry/properties/localizations", { [tag]: loc })) {
        // packages/CHOICES.md, "Step 3, schema": a locale V4 refuses (its tag, or text such as content that starts with
        // `@@`) is dropped and reported; the others move. Extras on, the repairs come first (schema-drops.ts after).
        keepOriginal(e, pointer("extensions", "localizations", tag), clone(found));
        rec.specLoss(`${at}${pointer("extensions", "localizations", tag)}`, "dropped", "§13.4 step 7");
        rec.add({ step: "lorebook.entry-locales", kind: "loss", path: `${path}${pointer("localizations", tag)}`, before: found, after: undefined,
          specRef: "§13.4 step 7, §8", message: `The ${tag} translation is a locale V4's schema refuses and was left out. It is kept in extensions.ccedit.` });
        continue;
      }
      if (typeof loc.content === "string") {
        const plain = withoutDecorators(loc.content);
        if (ctx.extras !== false && plain !== loc.content) {
          // ccedit's extra: a locale can't carry decorators of its own (§13.4 step 7, §8.6), so they are left out
          // of the translation, the content kept, and the loss recorded.
          keepOriginal(e, pointer("extensions", "localizations", tag, "content"), loc.content);
          rec.add({ step: "lorebook.entry-locales", kind: "loss", path: `${path}${pointer("localizations", tag, "content")}`, before: loc.content,
            after: plain, specRef: "§13.4 step 7, §8.6", message: `The ${tag} translation's decorators were left out: a locale can't carry its own. The content is kept in extensions.ccedit.` });
          loc.content = plain;
        }
        loc.content = macros(loc.content);
      }
      own(moved, tag, loc);
    }
    // "Step 7, an existing `localizations`": the moved value takes the old one's place; the old one is kept and
    // reported dropped when the two differ.
    if (e.localizations !== undefined && !deepEqual(e.localizations, moved)) {
      keepOriginal(e, "/localizations", e.localizations);
      rec.specLoss(`${at}/localizations`, "dropped", "§13.4 step 7");
      rec.add({ step: "lorebook.entry-locales", kind: "loss", path: `${path}/localizations`, before: e.localizations, after: moved,
        specRef: "§13.4 step 7", message: "The entry's own localizations were replaced by the translations moved out of its extensions. The old value is kept in extensions.ccedit." });
    }
    e.localizations = moved;
    rec.add({ step: "lorebook.entry-locales", kind: "mechanical", path: `${path}/localizations`, before: locales,
      after: moved, specRef: "§13.4 step 7", message: "The entry's translations moved out of its extensions." });
  } else if (locales !== null) {
    keepOriginal(e, "/extensions/localizations", locales);
    // packages/CHOICES.md, "Step 7, the key": one that is not an object is reported dropped.
    rec.specLoss(`${at}/extensions/localizations`, "dropped", "§13.4 step 7");
    rec.add({ step: "lorebook.entry-locales", kind: "loss", path, before: locales, after: undefined, specRef: "§13.4 step 7",
      message: "The entry's extensions.localizations wasn't an object and was dropped." });
  }
}

/** Step 8: the decorators written as one run at the start; what followed the last of them is kept as it was. (The
 * reading is done first, in `read`; here the gathering is recorded.) */
function step8Run(b: Building, ctx: EntryContext): void {
  const gathered = joinContent(b.author, b.parts.body);
  if (b.author.length && gathered !== b.original) {
    ctx.rec.add({ step: "lorebook.decorators-gather", kind: "mechanical", path: `${ctx.path}/content`, before: b.original,
      after: gathered, specRef: "§13.4 step 8", message: "The entry's decorators were gathered into one run at the start." });
  }
}

/** A fallback (`@@@…`) line: it belongs to the decorator line before it (§9.2). */
const isFallbackLine = (line: string): boolean => line.startsWith("@@@");

/** The run without the line at `i` and the fallback lines that follow it (§9.2); the removed lines are returned. */
function removeWithFallbacks(run: string[], i: number): string[] {
  let n = 1;
  while (i + n < run.length && isFallbackLine(run[i + n]!)) n++;
  return run.splice(i, n);
}

/** The run without every `@@name` line and the fallback lines that follow each, in one pass (a findIndex-and-splice
 * loop was quadratic: 100,000 `@@end` lines took seconds); the removed lines are returned in order. */
function removeAllWithFallbacks(run: string[], name: string): string[] {
  const kept: string[] = [];
  const removed: string[] = [];
  let dropping = false;
  for (const line of run) {
    if (isFallbackLine(line) && dropping) { removed.push(line); continue; }
    dropping = decoratorName(line) === name;
    (dropping ? removed : kept).push(line);
  }
  run.splice(0, run.length, ...kept);
  return removed;
}

/** Step 9 (packages/CHOICES.md, "Step 9, `@@end`" and "Step 9, `@@priority`"): only the first `@@end` and the first
 * `@@depth` count. With no `@@depth`, the `@@end` line becomes `@@depth 0`; beside one, the later of the two decides,
 * and the `@@end` line goes with its fallbacks. Every later `@@end` line goes too, and a fallback `@@@end` becomes
 * `@@@depth 0`. `@@priority N` counts only when N, trimmed of spaces, is a whole number: then every `@@priority` line
 * goes with its fallbacks and N becomes `priority`; otherwise the lines stay. */
function step9Risu(b: Building, ctx: EntryContext): void {
  const { rec, path, at } = ctx;
  const { e, src } = b;
  const run = b.parts.run;
  const firstOf = (name: string): number => run.findIndex((line) => decoratorName(line) === name);
  const removed: string[] = [];
  const end = firstOf("end");
  if (end >= 0) {
    const depth = firstOf("depth");
    if (depth < 0) {
      // The line's own value, if any, goes with it: the content is kept below.
      if (run[end] !== "@@end") removed.push(run[end]!);
      run[end] = "@@depth 0";
    } else {
      if (end > depth) run[depth] = "@@depth 0";
      removed.push(...removeWithFallbacks(run, end));
    }
    for (const line of removeAllWithFallbacks(run, "end")) removed.push(line);
  }
  let fallbackEnd = false;
  run.forEach((line, i) => {
    const m = /^(@@@+)end(?: .*)?$/s.exec(line);
    if (!m) return;
    run[i] = `${m[1]!}depth 0`;
    removed.push(line);
    fallbackEnd = true;
  });
  if (end >= 0 || fallbackEnd) {
    if (removed.length) keepOriginal(e, "/content", src.content ?? b.original);
    rec.add({ step: "lorebook.risu-decorators", kind: "mechanical", path: `${path}/content`, before: "@@end", after: "@@depth 0",
      specRef: "§13.4 step 9", message: "RisuAI's @@end became @@depth 0 (the later of the first @@end and the first @@depth decides)." });
    b.touched = true;
  }
  const pri = firstOf("priority");
  const value = pri >= 0 ? (decoratorValue(run[pri]!) ?? "").replace(/^ +| +$/g, "") : "";
  if (pri >= 0 && /^-?\d+$/.test(value)) {
    const line = run[pri]!;
    const had = e.priority;
    e.priority = Number(value);
    if (had !== undefined && !deepEqual(had, e.priority)) {
      keepOriginal(e, "/priority", had);
      rec.specLoss(`${at}/priority`, "dropped", "§13.4 step 9");
      rec.add({ step: "lorebook.risu-decorators", kind: "loss", path: `${path}/priority`, before: src.priority ?? had, after: e.priority,
        specRef: "§13.4 step 9", message: "The entry's priority was replaced by its @@priority line's. The old value is kept in extensions.ccedit." });
    }
    removeAllWithFallbacks(run, "priority");
    keepOriginal(e, "/content", src.content ?? b.original);
    rec.add({ step: "lorebook.risu-decorators", kind: "mechanical", path: `${path}/priority`, before: line,
      after: e.priority, specRef: "§13.4 step 9", message: "RisuAI's @@priority became the entry's priority." });
    b.touched = true;
  }
}

/** §13.4: one lorebook entry converted, step by step in the spec's order, recording what each step changes. On a V4
 * card only a reader's duties apply: steps 1, 2, 3 and 5 (the removed fields). */
export function v4Entry(entry: JsonObject, ctx: EntryContext): JsonObject {
  const b = read(entry, ctx);
  step1Defaults(b, ctx);
  step2Id(b, ctx);
  step3Position(b, ctx);
  if (!ctx.fromV4) step4Regex(b, ctx);
  step5Secondary(b, ctx);
  if (!ctx.fromV4) {
    step6StSettings(b, ctx);
    step7Locales(b, ctx);
    step8Run(b, ctx);
    step9Risu(b, ctx);
    // Phase 8 §2: a run built from SillyTavern's settings is recorded, so v4AsV3 writes them back from it.
    if (derivesDecorators(b.ext, b.parts.run)) markDerived(b.e, "decorators");
  }
  let content = ctx.fromV4 && !b.touched ? b.original : joinContent(b.parts.run, b.parts.body);
  if (!ctx.fromV4) {
    const rewritten = macros(content);
    if (rewritten !== content) {
      ctx.rec.add({ step: "placeholders", kind: "mechanical", path: `${ctx.path}/content`, before: content, after: rewritten,
        specRef: "§13.2 step 7", message: "<BOT>, <CHAR> and <USER> became {{char}} and {{user}}." });
    }
    content = rewritten;
  }
  b.e.content = content;
  if (ctx.lossless) repairEntryLocales(b.e, ctx.path, ctx.rec);
  // Extras off, as toV4: an extensions of the wrong type can't be mended (§13.4 step 1 leaves it), so the schema pass
  // drops the entry whole (schema-drops.ts). Extras on, it was read as {} and the original kept.
  const ext0 = b.src.extensions;
  if (!ctx.fromV4 && ctx.extras === false && ext0 !== undefined && ext0 !== null && !isObject(ext0)) b.e.extensions = clone(ext0);
  return b.e;
}

/** §13.4 step 2 for a whole book: for each entry, undefined when it keeps its id, else its new id. Of the entries that
 * share an id (compared as text) the first keeps it. A new id is the first whole number from the entry's place in the
 * list up that no entry keeps and that hasn't been given already. */
export function entryIds(entries: readonly { id: Json | undefined; place: number }[], lossless = false): (number | undefined)[] {
  const kept = new Set<string>();
  const keeps = entries.map(({ id }) => {
    if (!isIdLike(id, lossless) || kept.has(String(id))) return false;
    kept.add(String(id));
    return true;
  });
  const given = new Set<string>();
  // Places increase strictly, and every number from the previous entry's place up to the id it was given is kept or
  // given, so the search may start after that id: the same ids, in linear time.
  let last = -1;
  return entries.map(({ place }, i) => {
    if (keeps[i]) return undefined;
    let n = Math.max(place, last + 1);
    while (kept.has(String(n)) || given.has(String(n))) n++;
    given.add(String(n));
    last = n;
    return n;
  });
}

/** A new id for the lint fix (entry-id-missing-or-duplicate): entry `e`, the `n`th (1-based) of its book: its comment
 * (or name) in lowercase with runs of other characters as `-`, else `entry-{n}`; then `-2`, `-3`… until `isTaken`
 * says no. */
export function freshEntryId(e: JsonObject, n: number, isTaken: (id: string) => boolean): string {
  const title = string(pyTruthy(e.comment) ? e.comment : e.name);
  const stem = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || `entry-${n}`;
  let candidate = stem;
  let count = 2;
  while (isTaken(candidate)) candidate = `${stem}-${count++}`;
  return candidate;
}
