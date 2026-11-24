import { dictOf, INDEXED_LISTS, isObject, type JsonObject } from "./json.ts";
import { MACRO_TEXTS } from "./lift/card.ts";
import type { Recorder } from "./recorder.ts";
import { getAt, parsePointer, pointer } from "./patch.ts";
import { cardData, entriesOf } from "./validate/walk.ts";

/** Every macro name and alias SillyTavern registers (public/scripts/macros/, SillyTavern 06bde939f), lower case. A
 * name here is never read as a misspelling of char or user (phase 9 §2.1). */
export const SILLYTAVERN_MACROS: ReadonlySet<string> = new Set([
  "addglobalvar", "addvar", "allchatrange", "banned", "char", "charcreatornotes", "chardepthprompt", "chardescription",
  "charfirstmessage", "charifnotgroup", "charinstruction", "charpersonality", "charprompt", "charscenario",
  "char_version", "charversion", "comment", "creatornotes", "currentswipeid", "date", "datetimeformat", "decglobalvar",
  "decvar", "deleteglobalvar", "deletevar", "description", "else", "firstdisplayedmessageid", "firstincludedmessageid",
  "flushglobalvar", "flushvar", "getglobalvar", "getglobalvarindex", "getglobalvarkey", "getvar", "getvarindex",
  "getvarkey", "globalvarexists", "greeting", "group", "groupnotmuted", "hasextension", "hasglobalvar", "hasvar",
  "idle_duration", "idleduration", "if", "incglobalvar", "incvar", "input", "ismobile", "isodate", "isotime",
  "lastcharmessage", "lastgenerationtype", "lastmessage", "lastmessageid", "lastswipeid", "lastusermessage",
  "maxcontext", "maxcontexttokens", "maxprompt", "maxprompttokens", "maxresponse", "maxresponsetokens", "mesexamples",
  "mesexamplesraw", "model", "newline", "noop", "notchar", "original", "outlet", "persona", "personality", "pick",
  "random", "reverse", "roll", "scenario", "setglobalvar", "setglobalvarindex", "setglobalvarkey", "setvar",
  "setvarindex", "setvarkey", "space", "systemprompt", "time", "timediff", "trim", "user", "varexists", "version",
  "weekday",
]);

export type MacroFixKind = "case" | "broken";

/** One spelling to rewrite: `before` at UTF-16 offset `at` becomes `after` ({{char}} or {{user}}). */
export interface MacroFix {
  at: number;
  before: string;
  after: string;
  kind: MacroFixKind;
}

/** Names that are clearly meant as char or user (phase 9 §2.2). */
const NEAR: ReadonlyMap<string, "char" | "user"> = new Map([
  ["char_name", "char"], ["charname", "char"], ["character", "char"], ["chars", "char"],
  ["user_name", "user"], ["username", "user"], ["users", "user"], ["persona_name", "user"],
]);

/** Code (fenced, then inline) is matched first and skipped; then an opening (`{{`, `{`, `[[`) not preceded by `{`, a
 * name, and a closing. Whitespace around the name counts only for the `{{…}}` form (phase 9 §2.2), so the scan takes
 * it and macroFixes drops other spellings that have it. One left-to-right pass; no nested quantifiers. */
const SCAN = /```[\s\S]*?(?:```|$)|`[^`\n]*`|(?<!\{)(\{\{|\{|\[\[)([ \t]*)([A-Za-z_][A-Za-z0-9_]*)([ \t]*)(\}\}|\}\]|\]\]|\]|\})/g;

/** True when a and b differ by one insertion, deletion, substitution or swap of neighbours. */
function oneEdit(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) {
    const diff: number[] = [];
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff.push(i);
    if (diff.length === 1) return true;
    const [i, j] = diff;
    return diff.length === 2 && j === i! + 1 && a[i!] === b[j] && a[j] === b[i!];
  }
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  for (let i = 0; i < long.length; i++) if (short === long.slice(0, i) + long.slice(i + 1)) return true;
  return false;
}

/** The macro a name stands for, or undefined. */
function targetOf(name: string, cardName: string | undefined): "char" | "user" | undefined {
  const n = name.toLowerCase();
  if (n === "char" || n === "user") return n;
  if (SILLYTAVERN_MACROS.has(n)) return undefined;
  const near = NEAR.get(n);
  if (near) return near;
  if (oneEdit(n, "char")) return "char";
  if (oneEdit(n, "user")) return "user";
  if (cardName !== undefined && n === cardName.trim().toLowerCase()) return "char";
  return undefined;
}

/** The case and broken spellings of {{char}} and {{user}} in `text`, in order (phase 9 §2.2). `cardName`: the card's
 * name, whose `{{Name}}` form is read as {{char}}. */
export function macroFixes(text: string, cardName?: string): MacroFix[] {
  const out: MacroFix[] = [];
  for (const m of text.matchAll(SCAN)) {
    const [whole, open, lead, name, trail, close] = m;
    if (open === undefined || name === undefined) continue;
    if ((lead || trail) && !(open === "{{" && close === "}}")) continue;
    const target = targetOf(name, cardName);
    if (!target) continue;
    const after = `{{${target}}}`;
    const word = name.toLowerCase() === target;
    let kind: MacroFixKind | undefined;
    if (open === "{{" && close === "}}") kind = word ? (whole === after ? undefined : "case") : "broken";
    else if (word && (open === "{{" || (open === "{" && (close === "}" || close === "}}")) || (open === "[[" && close === "]]"))) kind = "broken";
    if (kind) out.push({ at: m.index, before: whole, after, kind });
  }
  return out;
}

/** `text` with each fix's `before` replaced by its `after`; everything else unchanged. */
export function applyMacroFixes(text: string, fixes: readonly MacroFix[]): string {
  let out = "";
  let last = 0;
  for (const f of [...fixes].sort((a, b) => a.at - b.at)) {
    out += text.slice(last, f.at) + f.after;
    last = f.at + f.before.length;
  }
  return out + text.slice(last);
}

/** `text` with its fixes of `kinds` applied, and those fixes. */
export function tidyMacros(text: string, cardName?: string, kinds: readonly MacroFixKind[] = ["case", "broken"]): { text: string; fixes: MacroFix[] } {
  const fixes = macroFixes(text, cardName).filter((f) => kinds.includes(f.kind));
  return { text: fixes.length ? applyMacroFixes(text, fixes) : text, fixes };
}

/** "{{User}} → {{user}}, {user} → {{user}}": the distinct spellings, at most three, then ", and N more". */
export function describeFixes(fixes: readonly MacroFix[]): string {
  const pairs = [...new Set(fixes.map((f) => `${f.before} → ${f.after}`))];
  return pairs.length > 3 ? `${pairs.slice(0, 3).join(", ")}, and ${pairs.length - 3} more` : pairs.join(", ");
}

/** A text V4 replaces macros in (main §10.2): its pointer, the key that holds it, and the text. */
export interface MacroText {
  path: string;
  key: string;
  text: string;
}

/** Every string a document replaces macros in: per holder (data, then each localisation) MACRO_TEXTS, the greeting
 * lists' items and depth_prompt.prompt; then each lorebook entry's content and its localisations' content. */
export function macroTextsOf(doc: JsonObject, kind: "card" | "lorebook"): MacroText[] {
  const out: MacroText[] = [];
  const take = (path: string, key: string, v: unknown) => {
    if (typeof v === "string") out.push({ path, key, text: v });
  };
  const data = cardData(doc, kind);
  if (data) {
    const holders: [string[], JsonObject][] = [[["data"], data]];
    for (const [tag, loc] of Object.entries(dictOf(data.localizations))) if (isObject(loc)) holders.push([["data", "localizations", tag], loc]);
    for (const [at, holder] of holders) {
      for (const key of MACRO_TEXTS) take(pointer(...at, key), key, holder[key]);
      for (const key of INDEXED_LISTS) {
        const list = holder[key];
        if (Array.isArray(list)) list.forEach((g, i) => take(pointer(...at, key, i), key, g));
      }
      if (isObject(holder.depth_prompt)) take(pointer(...at, "depth_prompt", "prompt"), "depth_prompt", holder.depth_prompt.prompt);
    }
  }
  for (const { entry, path } of entriesOf(doc, kind)) {
    take(`${path}/content`, "content", entry.content);
    for (const [tag, loc] of Object.entries(dictOf(entry.localizations))) {
      if (isObject(loc)) take(`${path}${pointer("localizations", tag, "content")}`, "content", loc.content);
    }
  }
  return out;
}

/** The card's name (for `{{Name}}` → {{char}}), or undefined for a lorebook or a card without one. */
export const cardNameOf = (doc: JsonObject, kind: "card" | "lorebook"): string | undefined => {
  const name = cardData(doc, kind)?.name;
  return typeof name === "string" && name.trim() !== "" ? name : undefined;
};

/** Writes `value` at `path` (an existing string in `doc`). */
function put(doc: JsonObject, path: string, value: string): void {
  const segs = parsePointer(path);
  const parent = getAt(doc, pointer(...segs.slice(0, -1))) as JsonObject | string[];
  (parent as Record<string, unknown>)[segs.at(-1)!] = value;
}

/** Texts creators write about macros in: only case spellings are fixed or reported there (phase 9 §2.3, §2.5). */
export const CASE_ONLY: ReadonlySet<string> = new Set(["system_prompt", "post_history_instructions"]);

/** The fix kinds that apply to a text held under `key`. */
export const kindsFor = (key: string): MacroFixKind[] => (CASE_ONLY.has(key) ? ["case"] : ["case", "broken"]);

/**
 * Writes the case fixes of every macro text of `doc` in place and records them (phase 9 §2.3, §2.4): one mechanical
 * change per text, step macro-tidy.case ("lift") or write.tidy-macros ("write"). The lift's broken fixes are
 * tidyBrokenMacros, run after Appendix F.
 */
export function tidyDocMacros(doc: JsonObject, kind: "card" | "lorebook", rec: Recorder, mode: "lift" | "write"): void {
  const name = cardNameOf(doc, kind);
  for (const { path, text } of macroTextsOf(doc, kind)) {
    const cased = tidyMacros(text, name, ["case"]);
    if (!cased.fixes.length) continue;
    put(doc, path, cased.text);
    rec.add({ step: mode === "lift" ? "macro-tidy.case" : "write.tidy-macros", kind: "mechanical", path, before: text,
      after: cased.text, specRef: mode === "lift" ? "phase 9 §2.3" : "phase 9 §2.4",
      message: `Macros were written in their usual form: ${describeFixes(cased.fixes)}.` });
  }
}

/**
 * The lift's broken fixes (phase 9 §2.3): one judgement per text (step macro-tidy.broken) whose alternative restores
 * the text. Texts under CASE_ONLY keys are left alone, and so is any text at, inside or above a path an earlier
 * judgement of `rec` patches (Appendix F's entry conversion), so no two judgements patch overlapping paths.
 */
export function tidyBrokenMacros(doc: JsonObject, kind: "card" | "lorebook", rec: Recorder): void {
  // The paths judgements patch, and every proper ancestor of them: a text overlaps when it or one of its ancestors
  // is owned, or when it is an ancestor of an owned path. O(depth) per text.
  const ancestors = (path: string): string[] => {
    const segs = parsePointer(path);
    return segs.slice(0, -1).map((_, i) => pointer(...segs.slice(0, i + 1)));
  };
  const owned = new Set<string>();
  const ownedAncestors = new Set<string>();
  for (const c of rec.changes) {
    if (c.kind !== "judgement") continue;
    for (const op of (c.alternatives ?? []).flatMap((a) => a.apply)) {
      owned.add(op.path);
      for (const a of ancestors(op.path)) ownedAncestors.add(a);
    }
  }
  const overlaps = (path: string) =>
    owned.has(path) || ownedAncestors.has(path) || ancestors(path).some((a) => owned.has(a));
  const name = cardNameOf(doc, kind);
  for (const { path, key, text } of macroTextsOf(doc, kind)) {
    if (!kindsFor(key).includes("broken") || overlaps(path)) continue;
    const broken = tidyMacros(text, name, ["broken"]);
    if (!broken.fixes.length) continue;
    put(doc, path, broken.text);
    rec.add({ step: "macro-tidy.broken", kind: "judgement", path, before: text, after: broken.text,
      specRef: "phase 9 §2.3", message: `These look like misspelt macros and were changed: ${describeFixes(broken.fixes)}.`,
      alternatives: [{ label: "Keep them as written", apply: [{ op: "replace", path, value: text }] }] });
  }
}
