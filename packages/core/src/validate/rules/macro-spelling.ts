import { cardNameOf, macroFixes, macroTextsOf, tidyMacros, type MacroFix, type MacroFixKind } from "../../macro-tidy.ts";
import type { Diagnostic } from "../../model.ts";
import { getAt } from "../../patch.ts";
import type { LintRule } from "../rule.ts";

const ID = "macro-spelling";
/** Creators write about macros here, so only case spellings are reported (phase 9 §2.5). */
const CASE_ONLY = new Set(["system_prompt", "post_history_instructions"]);

const more = (fixes: readonly MacroFix[]): string => (fixes.length > 1 ? ` (and ${fixes.length - 1} more)` : "");

/** The kinds this rule reports for a text held under `key`. */
const kindsFor = (key: string): MacroFixKind[] => (CASE_ONLY.has(key) ? ["case"] : ["case", "broken"]);

/** {{User}}-style spellings (info) and broken ones such as {user} or {{char_name}} (warning) in the texts V4 replaces
 * macros in (phase 9 §2.5). Each has a quick fix that rewrites that kind in that text. */
export const macroSpelling: LintRule = {
  id: ID,
  maxSeverity: "warning",
  check(doc, kind) {
    const name = cardNameOf(doc, kind);
    const out: Diagnostic[] = [];
    for (const { path, key, text } of macroTextsOf(doc, kind)) {
      const fixes = macroFixes(text, name).filter((f) => kindsFor(key).includes(f.kind));
      const broken = fixes.filter((f) => f.kind === "broken");
      const cased = fixes.filter((f) => f.kind === "case");
      if (broken.length) {
        out.push({ rule: ID, severity: "warning", path,
          message: `${broken[0]!.before} isn't a macro; frontends show it as written. Did you mean ${broken[0]!.after}?${more(broken)}` });
      }
      if (cased.length) {
        out.push({ rule: ID, severity: "info", path, message: `${cased[0]!.before} works, but is usually written ${cased[0]!.after}.${more(cased)}` });
      }
    }
    return out;
  },
  fix(doc, kind, d) {
    const place = macroTextsOf(doc, kind).find((t) => t.path === d.path);
    const text = getAt(doc, d.path);
    if (!place || typeof text !== "string") return undefined;
    const wanted: MacroFixKind = d.severity === "warning" ? "broken" : "case";
    if (!kindsFor(place.key).includes(wanted)) return undefined;
    const tidied = tidyMacros(text, cardNameOf(doc, kind), [wanted]);
    return tidied.fixes.length ? [{ op: "replace", path: d.path, value: tidied.text }] : undefined;
  },
};
