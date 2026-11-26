import type { Json, JsonObject } from "../json.ts";
import { decoratorName } from "../decorators.ts";

/** Decorators that place an entry (§13.4 steps 3 and 6; `end` is RisuAI's, which step 9 turns into `depth`). */
export const PLACEMENT: ReadonlySet<string> = new Set(["position", "depth", "reverse_depth", "instruct_depth", "reverse_instruct_depth", "end"]);
export const ROLES: readonly string[] = ["system", "user", "assistant"];

/** A whole number from a number or a numeric string (SillyTavern writes both). */
export function wholeNumber(v: Json | undefined): number | undefined {
  if (typeof v === "number" && Number.isInteger(v)) return v;
  if (typeof v === "string" && /^\s*-?\d+\s*$/.test(v)) return Number(v);
  return undefined;
}

/** §13.4 step 6: the `@@depth` and `@@role` lines of SillyTavern's "at depth" (`extensions.position` 4). The depth is
 * rounded down, a negative one becomes 0, and a value that is not a number gives 4; a role of 0, 1 or 2 names
 * `system`, `user` or `assistant`, an absent or null one `system`, and any other value gives no line. */
export function atDepthLines(ext: JsonObject): string[] {
  const d = ext.depth;
  const depth = typeof d === "number" && Number.isFinite(d) ? Math.max(0, Math.floor(d)) : 4;
  const r = ext.role;
  const role = r === undefined || r === null ? "system" : typeof r === "number" && Number.isInteger(r) ? ROLES[r] : undefined;
  return [`@@depth ${wholeText(depth)}`, ...(role === undefined ? [] : [`@@role ${role}`])];
}

/** A whole number as decimal digits, as §9.1 wants a decorator's number: String(n) writes 1e+21 from 10^21 up, which
 * is no whole number to a V4 reader (the reference's wholeText). */
export const wholeText = (n: number): string => (Math.abs(n) < 1e21 ? String(n) : BigInt(n).toString());

/** §13.4 step 6: `@@probability N` when `useProbability` is true and `probability` a whole number below 100 (one
 * below 0 gives 0). */
export function probabilityLines(ext: JsonObject): string[] {
  const p = ext.probability;
  return ext.useProbability === true && typeof p === "number" && Number.isInteger(p) && p < 100 ? [`@@probability ${Math.max(0, p)}`] : [];
}

/** §13.4 step 6: `@@match_full_word` or `@@match_partial_word` from `match_whole_words` true or false. */
export function wordMatchLines(ext: JsonObject): string[] {
  const m = ext.match_whole_words;
  return typeof m === "boolean" ? [m ? "@@match_full_word" : "@@match_partial_word"] : [];
}

/** One F.1 setting an entry's own SillyTavern extension fields give as decorators (second keys aside: they come
 * from the entry's V3 fields): the decorator names it covers, the extension keys it reads, and the lines those keys
 * give (none when they give none). Phase 8 §2: the lift records `derived: ["decorators"]` on an entry whose run
 * carries every line these give, and v4AsV3 (down/appendix-f.ts) writes the keys back from the entry's run. The
 * lines of `extensions.position` 4, probability and word matching are §13.4 step 6's; the others Appendix F.1's. */
export interface StSetting {
  names: readonly string[];
  keys: readonly string[];
  lines(ext: JsonObject): string[];
}
export const ST_SETTINGS: readonly StSetting[] = [
  { names: [...PLACEMENT, "role"], keys: ["position", "depth", "role"], lines: (ext) => {
    if (ext.position === 4) return atDepthLines(ext);
    const at = wholeNumber(ext.position);
    if (at === 0 || at === 1) return [`@@position ${at === 0 ? "before_char" : "after_char"}`];
    return [];
  } },
  { names: ["probability"], keys: ["useProbability", "probability"], lines: probabilityLines },
  { names: ["no_recursive_search"], keys: ["exclude_recursion"], lines: (ext) => (ext.exclude_recursion === true ? ["@@no_recursive_search"] : []) },
  { names: ["unrecursive", "recursive"], keys: ["prevent_recursion"], lines: (ext) => (ext.prevent_recursion === true ? ["@@unrecursive"] : []) },
  { names: ["match_full_word", "match_partial_word"], keys: ["match_whole_words"], lines: wordMatchLines },
  { names: ["activate_only_after"], keys: ["delay"], lines: (ext) => {
    const d = wholeNumber(ext.delay);
    return d !== undefined && d > 0 ? [`@@activate_only_after ${wholeText(d)}`] : [];
  } },
];

/** Whether a run is built from the settings `ext` holds (phase 8 §2): some setting gives lines, and the run carries
 * exactly every setting's lines (a setting the author's own run overrode was not derived). */
export function derivesDecorators(ext: JsonObject, run: readonly string[]): boolean {
  return ST_SETTINGS.some((s) => s.lines(ext).length > 0) && ST_SETTINGS.every((s) => {
    const want = s.lines(ext);
    if (!want.length) return true;
    const have = run.filter((l) => s.names.includes(decoratorName(l) ?? ""));
    return JSON.stringify([...have].sort()) === JSON.stringify([...want].sort());
  });
}
