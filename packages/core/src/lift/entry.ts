import { clone, dictOf, isIdLike, isObject, own, pyTruthy, string, withoutNulls, type Json, type JsonObject } from "../json.ts";
import { pointer } from "../patch.ts";
import { keepOriginal, markDerived, type Recorder } from "../recorder.ts";
import { macros } from "../text.ts";
import {
  decoratorName, decoratorValue, escapeItem, gatherV3, joinContent, joinList, leadingRun, splitList, withoutDecorators,
  type RunParts,
} from "../decorators.ts";
import { splitPattern } from "../validate/pattern.ts";
import { atDepthLines, derivesDecorators, PLACEMENT, probabilityLines, wholeNumber, wordMatchLines } from "./st-settings.ts";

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
}

export const ENTRY_FIELDS = new Set([
  "id", "name", "comment", "keys", "use_regex", "case_sensitive", "constant", "enabled", "content",
  "insertion_order", "priority", "localizations", "extensions",
]);

/** secondary_keys read as §13.4 step 5 says: an array of strings, or one string split at commas. */
export function readSecondary(value: Json | undefined): string[] {
  if (typeof value === "string") return value.split(",").map((k) => k.trim()).filter((k) => k !== "");
  if (Array.isArray(value)) return value.filter((k): k is string => typeof k === "string" && k.trim() !== "");
  return [];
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
  const { rec, path } = ctx;
  const { e } = b;
  const defaulted: string[] = [];
  const wrongType = (field: string, ok: boolean, fallback: Json): void => {
    const v = e[field];
    if (ok) return;
    if (v === undefined) defaulted.push(field);
    else {
      keepOriginal(e, `/${field}`, v);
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
    const keys = keys0.filter((k): k is string => typeof k === "string");
    if (keys.length !== keys0.length) {
      keepOriginal(e, "/keys", keys0);
      rec.add({ step: "lorebook.defaults", kind: "loss", path: `${path}/keys`, before: keys0, after: keys, specRef: "§2.3",
        message: "Keys that aren't text were left out of this entry's keys." });
    }
    e.keys = keys;
  } else {
    if (keys0 === undefined) defaulted.push("keys");
    else {
      keepOriginal(e, "/keys", keys0);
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
  if (ctx.newId === undefined) return;
  const id = e.id;
  e.id = ctx.newId;
  if (id !== undefined && !isIdLike(id)) {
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
    else if (Array.isArray(s)) s.forEach((k, i) => typeof k === "string" && k.trim() !== "" && counted.push([k, `/secondary_keys/${i}`]));
  }
  const isPattern = (k: string) => splitPattern(k) !== undefined;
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
  const keys = readSecondary(raw);
  let dropped = false;
  const drop = (message: string) => {
    dropped = true;
    keepOriginal(e, "/secondary_keys", raw!);
    if (hadSelective) keepOriginal(e, "/selective", src.selective!);
    rec.specLoss(`${at}/secondary_keys`, "dropped", "§13.4 step 5");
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
    drop("The entry's secondary_keys weren't a list or text and were dropped.");
  } else if (hadSecondary || hadSelective) {
    rec.add({ step: "lorebook.secondary-keys", kind: "info", path, before: undefined, after: undefined, specRef: "§13.4 step 5",
      message: "The entry's empty secondary_keys and selective fields were removed." });
  }
  if (nonString.length && !dropped) {
    keepOriginal(e, "/secondary_keys", nonString);
    (raw as Json[]).forEach((k, i) => typeof k !== "string" && k !== null && rec.specLoss(`${at}/secondary_keys/${i}`, "dropped", "§13.4 step 5"));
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
  // As Appendix F reads it (one reading, so the report and the judgement agree).
  if ((wholeNumber(ext.delay) ?? 0) > 0) keep("delay");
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
  if (isObject(locales) && Object.keys(locales).length) {
    let held: JsonObject = { ...dictOf(e.localizations) };
    const skipped: string[] = [];
    for (const [tag, found] of Object.entries(locales)) {
      if (!isObject(found)) {
        skipped.push(tag);
        continue;
      }
      const loc: JsonObject = {};
      for (const [k, v] of Object.entries(found)) {
        if (k === "secondary_keys" && drops) {
          const p = pointer("extensions", "localizations", tag, "secondary_keys");
          keepOriginal(e, p, v);
          rec.specLoss(`${at}${p}`, "dropped", "§13.4 step 7");
          rec.add({ step: "lorebook.entry-locales", kind: "loss", path: `${path}${pointer("localizations", tag)}`, before: v, after: undefined,
            specRef: "§13.4 step 7", message: `The ${tag} translation's second keys were dropped: V4 has no place for them under selectiveLogic ${String(logic)}. They are kept in extensions.ccedit.` });
          continue;
        }
        own(loc, k === "secondary_keys" ? "additional_keys" : k, v);
      }
      if (typeof loc.content === "string") loc.content = macros(withoutDecorators(loc.content));
      held = { ...held, [tag]: loc };
    }
    e.localizations = withoutNulls(held);
    rec.add({ step: "lorebook.entry-locales", kind: "mechanical", path: `${path}/localizations`, before: locales,
      after: e.localizations, specRef: "§13.4 step 7", message: "The entry's translations moved out of its extensions." });
    if (skipped.length) {
      const orig = Object.fromEntries(skipped.map((t) => [t, locales[t]!]));
      keepOriginal(e, "/extensions/localizations", orig);
      rec.add({ step: "lorebook.entry-locales", kind: "loss", path: `${path}/localizations`, before: orig, after: undefined,
        specRef: "§13.4 step 7", message: `Translations that weren't objects were dropped: ${skipped.join(", ")}.` });
    }
  } else if (!isObject(locales) && locales !== null) {
    keepOriginal(e, "/extensions/localizations", locales);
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

/** Step 9: RisuAI's `@@end` becomes `@@depth 0` (the later of `@@end` and `@@depth` deciding), and `@@priority N`
 * becomes the entry's `priority`. */
function step9Risu(b: Building, ctx: EntryContext): void {
  const { rec, path, at } = ctx;
  const { e, src } = b;
  let run = b.parts.run;
  const named = (name: string): number[] => run.flatMap((line, i) => (decoratorName(line) === name ? [i] : []));
  const ends = named("end");
  if (ends.length) {
    const depths = named("depth");
    const lastDepth = depths.at(-1);
    if (lastDepth === undefined) run = run.map((line) => (decoratorName(line) === "end" ? "@@depth 0" : line));
    else if (lastDepth > ends.at(-1)!) run = run.filter((_, i) => !ends.includes(i));
    else run = run.map((line, i) => (i === lastDepth ? "@@depth 0" : line)).filter((_, i) => !ends.includes(i));
    rec.add({ step: "lorebook.risu-decorators", kind: "mechanical", path: `${path}/content`, before: "@@end", after: "@@depth 0",
      specRef: "§13.4 step 9", message: "RisuAI's @@end became @@depth 0 (the later of @@end and @@depth decides)." });
    b.touched = true;
  }
  const priorities = named("priority");
  if (priorities.length) {
    const lines = priorities.map((i) => run[i]!);
    const value = (decoratorValue(lines[0]!) ?? "").trim();
    if (/^-?\d+(?:\.\d+)?$/.test(value)) {
      const had = e.priority;
      e.priority = Number(value);
      if (had !== undefined && had !== e.priority) {
        keepOriginal(e, "/priority", had);
        rec.specLoss(`${at}/priority`, "dropped", "§13.4 step 9");
        rec.add({ step: "lorebook.risu-decorators", kind: "loss", path: `${path}/priority`, before: src.priority ?? had, after: e.priority,
          specRef: "§13.4 step 9", message: "The entry's priority was replaced by its @@priority line's. The old value is kept in extensions.ccedit." });
      }
      rec.add({ step: "lorebook.risu-decorators", kind: "mechanical", path: `${path}/priority`, before: lines[0]!,
        after: e.priority, specRef: "§13.4 step 9", message: "RisuAI's @@priority became the entry's priority." });
    } else {
      keepOriginal(e, "/content", lines);
      rec.add({ step: "lorebook.risu-decorators", kind: "loss", path: `${path}/content`, before: lines, after: undefined,
        specRef: "§13.4 step 9", message: "An @@priority line without a number was removed." });
    }
    run = run.filter((_, i) => !priorities.includes(i));
    b.touched = true;
  }
  b.parts.run = run;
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
  return b.e;
}

/** §13.4 step 2 for a whole book: for each entry, undefined when it keeps its id, else its new id. Of the entries that
 * share an id (compared as text) the first keeps it. A new id is the first whole number from the entry's place in the
 * list up that no entry keeps and that hasn't been given already. */
export function entryIds(entries: readonly { id: Json | undefined; place: number }[]): (number | undefined)[] {
  const kept = new Set<string>();
  const keeps = entries.map(({ id }) => {
    if (!isIdLike(id) || kept.has(String(id))) return false;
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
