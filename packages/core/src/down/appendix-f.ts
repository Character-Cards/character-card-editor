import { deepEqual, isObject, type Json, type JsonObject } from "../json.ts";
import { decoratorName, decoratorValue, splitV4 } from "../decorators.ts";
import { parseDefaultVariables, stScript } from "../lift/appendix-f-card.ts";
import { PLACEMENT, ROLES, ST_SETTINGS, wholeNumber, type StSetting } from "../lift/appendix-f-entries.ts";

/** App. F.3 read backwards: the SillyTavern placements of V4's targets, and the flags of its modes. */
const PLACEMENTS: Record<string, number> = { user_input: 1, ai_output: 2, lorebook: 5, reasoning: 6 };
const MODES: Record<string, JsonObject> = { save: {}, display: { markdownOnly: true }, prompt: { promptOnly: true } };
const SCRIPT_KEYS = new Set(["id", "name", "find", "replace", "targets", "mode", "enabled", "min_depth", "max_depth", "trim"]);
const DEPTHS: [string, string][] = [["min_depth", "minDepth"], ["max_depth", "maxDepth"], ["trim", "trimStrings"]];

/** A V4 replacement in SillyTavern's form: `$&` is its `$0`; a written `$$&`, `$$$`, `` $$` `` or `$$'` loses
 * the second `$` F.3 adds when reading. */
const stReplace = (replace: string): string => replace.replace(/\$\$([&$`'])|\$&/g, (_m, x: string | undefined) => (x === undefined ? "$0" : `$${x}`));

/**
 * One V4 script as a SillyTavern `regex_scripts` item (App. F.3), or undefined when that form can't carry it.
 * A form is only given when the lift's own F.3 reading (stScript) turns it back into exactly this script, so a
 * script never changes on its way through V3. `$&` before a digit is refused: SillyTavern would read `$0` and the
 * digit as a group number. `enabled: true` is the default and is not written.
 */
export function stForm(script: Json): JsonObject | undefined {
  if (!isObject(script)) return undefined;
  if (Object.keys(script).some((k) => !SCRIPT_KEYS.has(k))) return undefined;
  const { find, replace, targets, mode } = script;
  if (typeof find !== "string" || typeof replace !== "string" || typeof mode !== "string" || !Object.hasOwn(MODES, mode)) return undefined;
  if (!Array.isArray(targets) || /\$&\d/.test(replace)) return undefined;
  const placement: number[] = [];
  for (const t of targets) {
    if (typeof t !== "string" || !Object.hasOwn(PLACEMENTS, t)) return undefined;
    placement.push(PLACEMENTS[t]!);
  }
  const form: JsonObject = {};
  if (script.id !== undefined) form.id = script.id;
  if (script.name !== undefined) form.scriptName = script.name;
  Object.assign(form, { findRegex: find, replaceString: stReplace(replace), placement });
  if (script.enabled === false) form.disabled = true;
  Object.assign(form, MODES[mode]);
  for (const [v4, st] of DEPTHS) if (script[v4] !== undefined) form[st] = script[v4]!;
  const back = stScript(form);
  const { enabled, ...rest } = script;
  const want = enabled === true ? rest : script;
  return "scripts" in back && back.scripts.length === 1 && deepEqual(back.scripts[0], want) ? form : undefined;
}

/** Whether one variable can be a line of RisuAI's `defaultVariables` (App. F.2) and read back as itself. */
export function risuVariableFits(name: string, value: Json): value is string {
  if (typeof value !== "string") return false;
  return deepEqual(parseDefaultVariables(`${name}=${value}`), Object.fromEntries([[name, value]]));
}

const WHOLE = /^\d+$/;

/** The extension values one F.1 setting takes from its lines of a V4 run, or undefined when SillyTavern's fields
 * can't say what those lines say. */
function fromRun(setting: StSetting, lines: readonly string[]): JsonObject | undefined {
  const named = (...names: string[]) => lines.filter((l) => names.includes(decoratorName(l) ?? ""));
  const value = (line: string) => decoratorValue(line)?.trim() ?? "";
  if (setting.keys.includes("position")) {
    const place = lines.filter((l) => PLACEMENT.has(decoratorName(l) ?? ""));
    const roles = named("role");
    if (place.length !== 1 || roles.length > 1) return undefined;
    const [line] = place as [string];
    if (decoratorName(line) === "position") {
      const v = value(line);
      return v === "before_char" ? { position: 0 } : v === "after_char" ? { position: 1 } : undefined;
    }
    if (decoratorName(line) !== "depth" || !WHOLE.test(value(line))) return undefined;
    const out: JsonObject = { position: 4, depth: Number(value(line)) };
    if (roles.length) {
      const role = ROLES.indexOf(value(roles[0]!));
      if (role < 0) return undefined;
      out.role = role;
    }
    return out;
  }
  if (lines.length !== 1) return undefined;
  const line = lines[0]!;
  switch (decoratorName(line)) {
    case "probability": return WHOLE.test(value(line)) ? { useProbability: true, probability: Number(value(line)) } : undefined;
    case "no_recursive_search": return { exclude_recursion: true };
    case "unrecursive": return { prevent_recursion: true };
    case "recursive": return { prevent_recursion: false };
    case "match_full_word": return { match_whole_words: true };
    case "match_partial_word": return { match_whole_words: false };
    case "activate_only_after": return WHOLE.test(value(line)) ? { delay: Number(value(line)) } : undefined;
    default: return undefined;
  }
}

/** Whether an extension value already says `want` (SillyTavern writes numbers as numbers or numeric strings). */
const says = (have: Json | undefined, want: Json): boolean => deepEqual(have, want) || (typeof want === "number" && wholeNumber(have) === want);

/**
 * Phase 8 §2, an entry the lift recorded `derived: ["decorators"]` on: its SillyTavern settings (App. F.1) written
 * from its current leading run, changing `ext` in place. Only a setting the fields give lines for is touched: lines
 * that agree leave it as it is; a setting whose decorators are gone, or that SillyTavern's fields can't say, has its
 * keys removed; otherwise its keys are written from the run. Returns the keys written and the values removed.
 */
export function writeStSettings(ext: JsonObject, content: string): { written: string[]; dropped: JsonObject } {
  const { run } = splitV4(content);
  const written: string[] = [];
  const dropped: JsonObject = {};
  for (const setting of ST_SETTINGS) {
    const want = setting.lines(ext);
    if (!want.length) continue;
    const have = run.filter((l) => setting.names.includes(decoratorName(l) ?? ""));
    if (deepEqual([...have].sort(), [...want].sort())) continue;
    const values = have.length ? fromRun(setting, have) : undefined;
    if (values) {
      for (const [k, v] of Object.entries(values)) {
        if (says(ext[k], v)) continue;
        ext[k] = v;
        written.push(k);
      }
      // A run that places at a depth without a @@role reads as role 0 (the lift's default): a stale role goes.
      if (values.position === 4 && !("role" in values) && Object.hasOwn(ext, "role") && wholeNumber(ext.role) !== 0) {
        dropped.role = ext.role!;
        delete ext.role;
      }
      continue;
    }
    for (const k of setting.keys) {
      if (!Object.hasOwn(ext, k)) continue;
      dropped[k] = ext[k]!;
      delete ext[k];
    }
  }
  return { written, dropped };
}
