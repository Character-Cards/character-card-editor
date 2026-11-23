import { deepEqual, isObject, type Json, type JsonObject } from "../json.ts";
import { parseDefaultVariables, stScript } from "../lift/appendix-f-card.ts";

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
