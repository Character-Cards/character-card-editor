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
        const reading = EMOTION_NAMES.get(name.trim().toLowerCase()) ?? (EIGHT.has(name.trim().toLowerCase()) ? name.trim().toLowerCase() : undefined);
        out.push({ rule: ID, severity: "info", path: pointer("data", ...segs, name), specRef: "§5.6, §7.5",
          message: reading
            ? `"${name}" isn't one of the eight expression names; applications read it as "${reading}" (Appendix B). Use "${reading}" unless you mean something else.`
            : `"${name}" isn't one of the eight expression names; an application that shows only those eight draws "neutral" for it.` });
      }
    }
    return out;
  },
};
