import { clone, dictOf, isObject, own, type Json, type JsonObject } from "../json.ts";
import { pointer, setOrRemove, type PatchOp } from "../patch.ts";
import { keepOriginal, markDerived, type Recorder } from "../recorder.ts";
import { decoratorName, escapeItem, gatherV3, joinContent, joinList, splitV4 } from "../decorators.ts";
import { readSecondary } from "./entry.ts";

/** Decorators that place an entry (`end` is RisuAI's, which §13.4 step 7 turns into `depth`). */
export const PLACEMENT: ReadonlySet<string> = new Set(["position", "depth", "reverse_depth", "instruct_depth", "reverse_instruct_depth", "end"]);
export const ROLES: readonly string[] = ["system", "user", "assistant"];

/** A whole number from a number or a numeric string (SillyTavern writes both). */
export function wholeNumber(v: Json | undefined): number | undefined {
  if (typeof v === "number" && Number.isInteger(v)) return v;
  if (typeof v === "string" && /^\s*-?\d+\s*$/.test(v)) return Number(v);
  return undefined;
}

/** One F.1 setting an entry's own SillyTavern extension fields give as decorators (second keys aside: they come
 * from the entry's V3 fields): the decorator names it covers, the extension keys it reads, and the lines those keys
 * give (none when they give none). Phase 8 §2: the lift records `derived: ["decorators"]` on an entry when any of
 * them gives a line, and v4AsV3 (down/appendix-f.ts) writes the keys back from the entry's run. */
export interface StSetting {
  names: readonly string[];
  keys: readonly string[];
  lines(ext: JsonObject): string[];
}
export const ST_SETTINGS: readonly StSetting[] = [
  { names: [...PLACEMENT, "role"], keys: ["position", "depth", "role"], lines: (ext) => {
    const at = wholeNumber(ext.position);
    if (at === 0 || at === 1) return [`@@position ${at === 0 ? "before_char" : "after_char"}`];
    if (at === 4) return [`@@depth ${Math.max(0, wholeNumber(ext.depth) ?? 4)}`, `@@role ${ROLES[wholeNumber(ext.role) ?? 0] ?? "system"}`];
    return [];
  } },
  { names: ["probability"], keys: ["useProbability", "probability"], lines: (ext) => {
    const p = wholeNumber(ext.probability);
    return ext.useProbability === true && p !== undefined && p < 100 ? [`@@probability ${Math.max(0, p)}`] : [];
  } },
  { names: ["no_recursive_search"], keys: ["exclude_recursion"], lines: (ext) => (ext.exclude_recursion === true ? ["@@no_recursive_search"] : []) },
  { names: ["unrecursive", "recursive"], keys: ["prevent_recursion"], lines: (ext) => (ext.prevent_recursion === true ? ["@@unrecursive"] : []) },
  { names: ["match_full_word", "match_partial_word"], keys: ["match_whole_words"], lines: (ext) =>
    (typeof ext.match_whole_words === "boolean" ? [`@@${ext.match_whole_words ? "match_full_word" : "match_partial_word"}`] : []) },
  { names: ["activate_only_after"], keys: ["delay"], lines: (ext) => {
    const d = wholeNumber(ext.delay);
    return d !== undefined && d > 0 ? [`@@activate_only_after ${d}`] : [];
  } },
];

/** Appendix F.1: SillyTavern's own settings of each entry, as decorators. `rows` are the source entries (objects
 * only, in the order convertBook kept them); `entries` the converted ones, changed in place (they are the
 * conversion's own copies). Each changed entry gets one judgement; rejecting it restores the plain §13 entry. */
export function applySillyTavernEntries(rows: readonly JsonObject[], entries: JsonObject[], entriesPath: string, rec: Recorder): void {
  rows.forEach((raw, i) => {
    const entry = entries[i];
    if (!entry || typeof entry.content !== "string") return;
    const path = `${entriesPath}/${i}`;
    const ext = dictOf(raw.extensions);
    const plain = entry.content;
    const before = { localizations: clone(entry.localizations), extensions: clone(entry.extensions) };
    const { run, body } = splitV4(plain);
    const next = [...run];
    const notes: string[] = [];
    const info: string[] = [];
    let moved = false;
    const has = (...names: string[]) => next.some((l) => names.includes(decoratorName(l) ?? ""));
    const authorRun = gatherV3(typeof raw.content === "string" ? raw.content : "").run;
    const authorPlaces = authorRun.some((l) => PLACEMENT.has(decoratorName(l) ?? ""));

    // Second keys by selectiveLogic.
    const secondary = readSecondary(raw.secondary_keys);
    const logic = wholeNumber(ext.selectiveLogic);
    if (raw.selective === true && raw.use_regex !== true && secondary.length && (logic === 1 || logic === 2 || logic === 3)) {
      const at = next.indexOf(`@@additional_keys ${joinList(secondary)}`);
      if (at >= 0) {
        const lines =
          logic === 1 ? [`@@exclude_keys_all ${joinList(secondary)}`]
          : logic === 2 ? [`@@exclude_keys ${joinList(secondary)}`]
          : secondary.map((k) => `@@additional_keys ${escapeItem(k)}`);
        if (lines.length !== 1 || lines[0] !== next[at]) {
          next.splice(at, 1, ...lines);
          notes.push(`selectiveLogic ${logic} became ${logic === 3 ? "one @@additional_keys line per key" : lines[0]!.split(" ")[0]}`);
        }
        if ((logic === 1 || logic === 2) && isObject(entry.localizations)) {
          const locales: JsonObject = {};
          const sourceLocales = dictOf(ext.localizations);
          for (const [tag, loc] of Object.entries(entry.localizations)) {
            if (isObject(loc) && "additional_keys" in loc) {
              const { additional_keys: keys, ...rest } = loc;
              // The pointer the value came from: the entry's extensions.localizations (under either name, the
              // later one wins as in §13.4 step 5), else the entry's own localizations.
              const found = sourceLocales[tag];
              const name = isObject(found)
                ? Object.keys(found).filter((k) => k === "secondary_keys" || k === "additional_keys").at(-1)
                : undefined;
              keepOriginal(entry, name ? pointer("extensions", "localizations", tag, name) : pointer("localizations", tag, "additional_keys"), keys!);
              own(locales, tag, rest);
              moved = true;
            } else own(locales, tag, loc);
          }
          if (moved) {
            entry.localizations = locales;
            notes.push("its translations' second keys have no V4 place for this logic and were kept aside");
          }
        }
      }
    }

    // Placement.
    const field = raw.position;
    const fieldLine = field === "before_char" || field === "after_char" ? `@@position ${field}` : undefined;
    const stPosition = wholeNumber(ext.position);
    if (!authorPlaces && stPosition !== undefined) {
      const place = stPosition === 0 ? "before_char" : "after_char";
      const agrees = (stPosition === 0 || stPosition === 1) && fieldLine === `@@position ${place}` && next.includes(fieldLine);
      const at = fieldLine && !agrees ? next.indexOf(fieldLine) : -1;
      if (at >= 0) next.splice(at, 1);
      if (agrees) {
        // §13 already wrote this line from the field: nothing to change.
      } else if (stPosition === 0 || stPosition === 1) {
        next.push(`@@position ${place}`);
        notes.push(`extensions.position ${stPosition} became @@position ${place}`);
      } else if (stPosition === 4) {
        const depth = Math.max(0, wholeNumber(ext.depth) ?? 4);
        const role = ROLES[wholeNumber(ext.role) ?? 0] ?? "system";
        next.push(`@@depth ${depth}`);
        if (has("role")) notes.push(`extensions.position 4 became @@depth ${depth} (the entry's own @@role stays)`);
        else {
          next.push(`@@role ${role}`);
          notes.push(`extensions.position 4 became @@depth ${depth} and @@role ${role}`);
        }
      } else {
        info.push(`extensions.position ${stPosition} has no V4 equivalent; the entry goes where the application places lorebook text by default`);
      }
    } else if (!authorPlaces && stPosition === undefined && fieldLine === undefined && (typeof field === "number" || typeof field === "string")) {
      next.push("@@position after_char");
      notes.push(`position ${JSON.stringify(field)} is read as SillyTavern reads it: after the character's definitions`);
    }

    // Other settings (F.1 table).
    const add = (line: string, note: string, ...names: string[]) => {
      if (has(...names)) return;
      next.push(line);
      notes.push(note);
    };
    const probability = wholeNumber(ext.probability);
    if (ext.useProbability === true && probability !== undefined && probability < 100) {
      const p = Math.max(0, probability);
      add(`@@probability ${p}`, `useProbability became @@probability ${p}`, "probability");
    }
    if (ext.exclude_recursion === true) add("@@no_recursive_search", "exclude_recursion became @@no_recursive_search", "no_recursive_search");
    if (ext.prevent_recursion === true) add("@@unrecursive", "prevent_recursion became @@unrecursive", "unrecursive", "recursive");
    if (typeof ext.match_whole_words === "boolean") {
      const name = ext.match_whole_words ? "match_full_word" : "match_partial_word";
      add(`@@${name}`, `match_whole_words ${String(ext.match_whole_words)} became @@${name}`, "match_full_word", "match_partial_word");
    }
    const delay = wholeNumber(ext.delay);
    if (delay !== undefined && delay > 0) add(`@@activate_only_after ${delay}`, `delay became @@activate_only_after ${delay}`, "activate_only_after");

    const content = joinContent(next, body);
    // §2 (phase 8): the run is built from these settings (now, or already when the content came from a V3.1
    // export), so v4AsV3 writes them from it. The record is made before any return below; a rejected judgement
    // takes it away again.
    const cceditBefore = isObject(entry.extensions) && Object.hasOwn(entry.extensions, "ccedit") ? clone(entry.extensions.ccedit!) : undefined;
    // Only when the run carries every setting's lines: a setting the author's own run overrode was not derived.
    const builtRun = splitV4(content).run;
    const derives = ST_SETTINGS.some((s) => s.lines(ext).length > 0) && ST_SETTINGS.every((s) => {
      const want = s.lines(ext);
      if (!want.length) return true;
      const have = builtRun.filter((l) => s.names.includes(decoratorName(l) ?? ""));
      return JSON.stringify([...have].sort()) === JSON.stringify([...want].sort());
    });
    if (derives) markDerived(entry, "decorators");
    if (content === plain && !moved) {
      // Nothing changed (SillyTavern's settings agree with §13): say only what has no V4 place.
      if (info.length) {
        rec.add({ step: "appendix-f.sillytavern-entry", kind: "info", path, before: undefined, after: undefined, specRef: "App. F.1",
          message: `SillyTavern's settings of this entry: ${info.join("; ")}.` });
      }
      return;
    }
    entry.content = content;
    // The judgement owns only the paths it changed.
    const apply: PatchOp[] = [{ op: "add", path: `${path}/content`, value: plain }];
    if (moved) apply.push(setOrRemove(`${path}/localizations`, before.localizations), setOrRemove(`${path}/extensions`, before.extensions));
    // (a reject leaves `extensions: {}` on an entry that had none: the §13 conversion always creates extensions)
    else if (derives) apply.push(setOrRemove(`${path}/extensions/ccedit`, cceditBefore));
    rec.add({
      step: "appendix-f.sillytavern-entry", kind: "judgement", path, before: plain, after: entry.content, specRef: "App. F.1",
      message: `SillyTavern's settings of this entry were read: ${[...notes, ...info].join("; ")}.`,
      alternatives: [{ label: "Use the plain V4 conversion (§13.4)", apply }],
    });
  });
}
