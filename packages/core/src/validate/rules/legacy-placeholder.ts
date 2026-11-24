import type { JsonObject } from "../../json.ts";
import { macroTextsOf } from "../../macro-tidy.ts";
import type { Diagnostic } from "../../model.ts";
import { getAt } from "../../patch.ts";
import { macros } from "../../text.ts";
import type { LintRule } from "../rule.ts";

const ID = "legacy-placeholder";
const LEGACY = /<(?:bot|char|user)>/i;

/** Every text V4 replaces macros in (§10.2) that still holds `<BOT>`, `<CHAR>` or `<USER>`: [pointer, text]. */
function texts(doc: JsonObject, kind: "card" | "lorebook"): [string, string][] {
  return macroTextsOf(doc, kind).filter((t) => LEGACY.test(t.text)).map((t) => [t.path, t.text]);
}

/** V4 §13.2 step 7: `<BOT>`, `<CHAR>` and `<USER>` are V1/V3 placeholders; V4 writes `{{char}}` and `{{user}}`. */
export const legacyPlaceholder: LintRule = {
  id: ID,
  maxSeverity: "warning",
  check(doc, kind) {
    return texts(doc, kind).map(([path]): Diagnostic => ({ rule: ID, severity: "warning", path, specRef: "§13.2",
      message: "This text uses <BOT>, <CHAR> or <USER>; V4 writes {{char}} and {{user}}." }));
  },
  /** Rewrites them as the upgrade does. */
  fix(doc, kind, d) {
    const text = getAt(doc, d.path);
    if (typeof text !== "string" || !texts(doc, kind).some(([p]) => p === d.path)) return undefined;
    return [{ op: "replace", path: d.path, value: macros(text) }];
  },
};
