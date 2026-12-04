import { dictOf, isObject } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import { pointer } from "../../patch.ts";
import { EMOTION_NAMES, STANDARD_EMOTIONS } from "../../pictures.ts";
import type { LintRule } from "../rule.ts";
import { cardData } from "../walk.ts";

const ID = "expression-name";
const EIGHT = new Set<string>(STANDARD_EMOTIONS);

/** V4 §5.6 and §7.5: an expression name in `picture_prompt` SHOULD be one of the eight where one fits. */
export const expressionName: LintRule = {
  id: ID,
  maxSeverity: "info",
  check(doc, kind) {
    const pp = cardData(doc, kind)?.picture_prompt;
    if (!isObject(pp)) return [];
    const maps: (readonly [readonly string[], unknown])[] = [
      [["picture_prompt", "emotions"], pp.emotions],
      ...Object.entries(dictOf(pp.engines)).filter(([, e]) => isObject(e)).map(([k, e]) => [["picture_prompt", "engines", k, "emotions"], dictOf(e).emotions] as const),
    ];
    const out: Diagnostic[] = [];
    for (const [segs, map] of maps) {
      for (const name of Object.keys(dictOf(map))) {
        if (EIGHT.has(name)) continue;
        const lower = name.trim().toLowerCase();
        const reading = EMOTION_NAMES.get(lower) ?? (EIGHT.has(lower) ? lower : undefined);
        const base = { rule: ID, severity: "info" as const, path: pointer("data", ...segs, name), specRef: "§5.6, §7.5" };
        if (name !== lower) {
          // Names are matched in lowercase, so a name with capitals or spaces around it is never found.
          const alias = reading !== undefined && reading !== lower ? ` (an Appendix B name for "${reading}")` : "";
          out.push({ ...base, message: `"${name}" is never found: expression names are matched in lowercase. Use "${lower}"${alias}.` });
          continue;
        }
        out.push({ ...base,
          message: reading
            ? `"${name}" isn't one of the eight expression names; applications read it as "${reading}" (Appendix B). Use "${reading}" unless you mean something else.`
            : `"${name}" isn't one of the eight expression names; an application that shows only those eight draws "neutral" for it.` });
      }
    }
    return out;
  },
};
