import { clone, dictOf, isIdLike, isObject, own, pyTruthy, string, withoutNulls, type Json, type JsonObject } from "../json.ts";
import { keepOriginal, type Recorder } from "../recorder.ts";
import { macros } from "../text.ts";
import { decoratorName, decoratorValue, gatherV3, joinContent, joinList, splitV4, withoutDecorators } from "../decorators.ts";

export interface EntryContext {
  /** Ids given out so far in this book (as strings). */
  taken: Set<string>;
  /** Every id the book's entries came with: a new id never takes one of these. */
  spoken: ReadonlySet<string>;
  /** 1-based place of the entry among the book's object entries (for `entry-{n}`). */
  n: number;
  /** JSON Pointer of the entry in the V4 document. */
  path: string;
  rec: Recorder;
  /** The card is already V4: only a reader's duties (§2.3, §13.4 for removed fields). */
  fromV4: boolean;
}

export const ENTRY_FIELDS = new Set([
  "id", "name", "comment", "keys", "use_regex", "case_sensitive", "constant", "enabled", "content",
  "insertion_order", "priority", "localizations", "extensions",
]);

/** secondary_keys read as §13.4 step 4 says: an array of strings, or one string split at commas. */
export function readSecondary(value: Json | undefined): string[] {
  if (typeof value === "string") return value.split(",").map((k) => k.trim()).filter((k) => k !== "");
  if (Array.isArray(value)) return value.filter((k): k is string => typeof k === "string" && k.trim() !== "");
  return [];
}

/** v4_entry (card_v4.py:201-260), recording what it changes. */
export function v4Entry(entry: JsonObject, ctx: EntryContext): JsonObject {
  const { rec, path } = ctx;
  const source = clone(entry);
  const e: JsonObject = {};
  const nulls: string[] = [];
  for (const [k, v] of Object.entries(source)) {
    if (v === null && ENTRY_FIELDS.has(k)) {
      nulls.push(k);
      continue;
    }
    own(e, k, ENTRY_FIELDS.has(k) && k !== "extensions" ? withoutNulls(v) : v);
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

  // Defaults (§13.4 step 1, §8.2). A present value of the wrong type is a loss; an absent one is just defaulted.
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
      after: Object.fromEntries(defaulted.map((k) => [k, e[k]!])), specRef: "§13.4",
      message: `Missing fields of this entry were given their defaults: ${defaulted.join(", ")}.` });
  }

  // Content: the decorators as one run (§13.4 step 6), or §9.1's reading on a V4 card.
  const original = typeof e.content === "string" ? e.content : "";
  if (e.content !== undefined && typeof e.content !== "string") {
    keepOriginal(e, "/content", e.content);
    rec.add({ step: "lorebook.defaults", kind: "loss", path: `${path}/content`, before: e.content, after: "", specRef: "§2.3",
      message: "This entry's content wasn't text and was read as empty." });
  }
  let { run, body } = ctx.fromV4 ? splitV4(original) : gatherV3(original);
  if (!ctx.fromV4 && joinContent(run, body) !== original && run.length) {
    rec.add({ step: "lorebook.decorators-gather", kind: "mechanical", path: `${path}/content`, before: original,
      after: joinContent(run, body), specRef: "§13.4 step 6", message: "The entry's decorators were gathered into one run at the start." });
  }
  const named = (name: string): number[] => run.flatMap((line, i) => (decoratorName(line) === name ? [i] : []));
  // On a V4 card the content is rewritten only when a removed field adds a line (§2.6: write what you changed).
  let touched = false;

  // secondary_keys and selective (§13.4 step 4).
  const hadSecondary = "secondary_keys" in e;
  const hadSelective = "selective" in e;
  const secondary0 = e.secondary_keys;
  const selective = e.selective;
  delete e.secondary_keys;
  delete e.selective;
  const secondary = readSecondary(secondary0);
  const badType = secondary0 !== undefined && secondary0 !== null && typeof secondary0 !== "string" && !Array.isArray(secondary0);
  const nonString = Array.isArray(secondary0) ? secondary0.filter((k) => typeof k !== "string") : [];
  let keptWhole = false;
  if (selective === true && secondary.length && e.use_regex !== true) {
    const line = `@@additional_keys ${joinList(secondary)}`;
    const at = named("additional_keys");
    run.splice(at.length ? at[0]! : run.length, 0, line);
    touched = true;
    rec.add({ step: "lorebook.secondary-keys", kind: "mechanical", path: `${path}/content`, before: secondary0 ?? null,
      after: line, specRef: "§13.4 step 4", message: "The entry's second keys became an @@additional_keys line." });
  } else if (secondary.length) {
    keptWhole = true;
    keepOriginal(e, "/secondary_keys", secondary0!);
    if (hadSelective && selective !== null) keepOriginal(e, "/selective", selective!);
    rec.add({ step: "lorebook.secondary-keys", kind: "loss", path, before: secondary0!, after: undefined, specRef: "§13.4 step 4",
      message: "The entry's second keys were dropped: V3 ignores them unless selective is true and use_regex is not." });
  } else if (badType) {
    keptWhole = true;
    keepOriginal(e, "/secondary_keys", secondary0!);
    if (hadSelective && selective !== null) keepOriginal(e, "/selective", selective!);
    rec.add({ step: "lorebook.secondary-keys", kind: "loss", path, before: secondary0!, after: undefined, specRef: "§13.4 step 4",
      message: "The entry's secondary_keys weren't a list or text and were dropped." });
  } else if (hadSecondary || hadSelective) {
    rec.add({ step: "lorebook.secondary-keys", kind: "info", path, before: undefined, after: undefined, specRef: "§13.4 step 4",
      message: "The entry's empty secondary_keys and selective fields were removed." });
  }

  if (nonString.length && !keptWhole) {
    keepOriginal(e, "/secondary_keys", nonString);
    rec.add({ step: "lorebook.secondary-keys", kind: "loss", path, before: nonString, after: undefined, specRef: "§13.4 step 4",
      message: "Second keys that aren't text were left out." });
  }

  // position (§13.4 step 3).
  const hadPosition = "position" in e;
  const position = e.position;
  delete e.position;
  if (position === "before_char" || position === "after_char") {
    if (!named("position").length) {
      run.push(`@@position ${position}`);
      touched = true;
      rec.add({ step: "lorebook.position", kind: "mechanical", path: `${path}/content`, before: position,
        after: `@@position ${position}`, specRef: "§13.4 step 3", message: `The entry's position became @@position ${position}.` });
    } else {
      rec.add({ step: "lorebook.position", kind: "info", path, before: position, after: undefined, specRef: "§13.4 step 3",
        message: "The entry's position field was removed; its own @@position decorator stays." });
    }
  } else if (hadPosition && position !== "" && position !== null && position !== undefined) {
    keepOriginal(e, "/position", position);
    rec.add({ step: "lorebook.position", kind: "loss", path, before: position, after: undefined, specRef: "§13.4 step 3, App. F.1",
      message: `The entry's position ${JSON.stringify(position)} isn't before_char or after_char, and was dropped.` });
  }

  if (!ctx.fromV4) {
    // RisuAI's @@end and @@priority (§13.4 step 7).
    const ends = named("end");
    const depths = named("depth");
    if (ends.length && depths.length) {
      const drop = ends.at(-1)! > depths.at(-1)! ? new Set([...depths, ...ends.slice(0, -1)]) : new Set(ends);
      run = run.filter((_, i) => !drop.has(i));
    }
    if (ends.length) {
      run = run.map((line) => (decoratorName(line) === "end" ? "@@depth 0" : line));
      rec.add({ step: "lorebook.risu-decorators", kind: "mechanical", path: `${path}/content`, before: "@@end", after: "@@depth 0",
        specRef: "§13.4 step 7", message: "RisuAI's @@end became @@depth 0 (the later of @@end and @@depth decides)." });
    }
    const priorities = named("priority");
    if (priorities.length) {
      const lines = priorities.map((i) => run[i]!);
      const value = (decoratorValue(lines[0]!) ?? "").trim();
      if (/^-?\d+(?:\.\d+)?$/.test(value)) {
        e.priority = Number(value);
        rec.add({ step: "lorebook.risu-decorators", kind: "mechanical", path: `${path}/priority`, before: lines[0]!,
          after: e.priority, specRef: "§13.4 step 7", message: "RisuAI's @@priority became the entry's priority." });
      } else {
        keepOriginal(e, "/content", lines);
        rec.add({ step: "lorebook.risu-decorators", kind: "loss", path: `${path}/content`, before: lines, after: undefined,
          specRef: "§13.4 step 7", message: "An @@priority line without a number was removed." });
      }
      run = run.filter((_, i) => !priorities.includes(i));
    }
  }

  let content = ctx.fromV4 && !touched ? original : joinContent(run, body);
  if (!ctx.fromV4) {
    const rewritten = macros(content);
    if (rewritten !== content) {
      rec.add({ step: "placeholders", kind: "mechanical", path: `${path}/content`, before: content, after: rewritten,
        specRef: "§13.2 step 7", message: "<BOT>, <CHAR> and <USER> became {{char}} and {{user}}." });
    }
    content = rewritten;
  }
  e.content = content;

  // The entry's translations (§13.4 step 5).
  const ext = e.extensions as JsonObject;
  if (!ctx.fromV4 && "localizations" in ext) {
    const locales = ext.localizations;
    delete ext.localizations;
    if (isObject(locales) && Object.keys(locales).length) {
      let held: JsonObject = { ...dictOf(e.localizations) };
      const skipped: string[] = [];
      for (const [tag, found] of Object.entries(locales)) {
        if (!isObject(found)) {
          skipped.push(tag);
          continue;
        }
        const loc: JsonObject = {};
        for (const [k, v] of Object.entries(found)) own(loc, k === "secondary_keys" ? "additional_keys" : k, v);
        if (typeof loc.content === "string") loc.content = macros(withoutDecorators(loc.content));
        held = { ...held, [tag]: loc };
      }
      e.localizations = withoutNulls(held);
      rec.add({ step: "lorebook.entry-locales", kind: "mechanical", path: `${path}/localizations`, before: locales,
        after: e.localizations, specRef: "§13.4 step 5", message: "The entry's translations moved out of its extensions." });
      if (skipped.length) {
        const orig = Object.fromEntries(skipped.map((t) => [t, locales[t]!]));
        keepOriginal(e, "/extensions/localizations", orig);
        rec.add({ step: "lorebook.entry-locales", kind: "loss", path: `${path}/localizations`, before: orig, after: undefined,
          specRef: "§13.4 step 5", message: `Translations that weren't objects were dropped: ${skipped.join(", ")}.` });
      }
    } else if (!isObject(locales) && locales !== null) {
      keepOriginal(e, "/extensions/localizations", locales!);
      rec.add({ step: "lorebook.entry-locales", kind: "loss", path, before: locales!, after: undefined, specRef: "§13.4 step 5",
        message: "The entry's extensions.localizations wasn't an object and was dropped." });
    }
  }

  // id (§13.4 step 2).
  const id = e.id;
  if (!(isIdLike(id) && !ctx.taken.has(String(id)))) {
    const candidate = freshEntryId(e, ctx.n, (c) => ctx.taken.has(c) || ctx.spoken.has(c));
    e.id = candidate;
    if (id !== undefined && !isIdLike(id)) {
      keepOriginal(e, "/id", id as Json);
      rec.add({ step: "lorebook.ids", kind: "loss", path: `${path}/id`, before: id as Json, after: candidate, specRef: "§13.4 step 2, §2.3",
        message: "The entry's id was neither a string nor a whole number; it was given a new one, and the old value is kept in extensions.ccedit." });
    } else {
      rec.add({ step: "lorebook.ids", kind: "mechanical", path: `${path}/id`, before: id as Json | undefined, after: candidate,
        specRef: "§13.4 step 2", message: id === undefined ? "The entry was given an id." : "The entry's id was taken, and it was given a new one." });
    }
  }
  ctx.taken.add(String(e.id));
  return e;
}

/** §13.4 step 2: a new id for entry `e`, the `n`th (1-based) of its book: its comment (or name) in lowercase with
 * runs of other characters as `-`, else `entry-{n}`; then `-2`, `-3`… until `isTaken` says no. */
export function freshEntryId(e: JsonObject, n: number, isTaken: (id: string) => boolean): string {
  const title = string(pyTruthy(e.comment) ? e.comment : e.name);
  const stem = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || `entry-${n}`;
  let candidate = stem;
  let count = 2;
  while (isTaken(candidate)) candidate = `${stem}-${count++}`;
  return candidate;
}
