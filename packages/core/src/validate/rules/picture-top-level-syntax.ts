import { dictOf, isObject } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import { pointer } from "../../patch.ts";
import type { LintRule } from "../rule.ts";
import { cardData } from "../walk.ts";

const ID = "picture-top-level-syntax";
const MAX_CHARS = 200_000;
/** What makes a prompt one family's (§5.6, Appendix G), in the order they are named. Each pattern is linear: no
 * nested quantifier, and the digit runs start at a word boundary. */
const FAMILY_SYNTAX: readonly (readonly [RegExp, string])[] = [
  [/<lora:[^>\n]*>/i, "a LoRA tag"],
  [/\([^()\n]*:\s*-?\d+(?:\.\d+)?\s*\)/, "a weight such as (tag:1.2)"],
  [/\b\d+(?:\.\d+)?::[^:\n]+::/, "a weight such as 1.2::tag::"],
  [/(?<!\{)\{[^{}\n]+\}(?!\})|\[[^[\]\n]+\]/, "a weight in { } or [ ]"],
  [/\bscore_\d(?:_up)?\b/i, "a score tag"],
  [/\b(?:masterpiece|best quality|high quality|worst quality|low quality|highres|absurdres|ultra[- ]detailed)\b/i, "a quality tag"],
];

/** V4 §5.6: the top-level prompts are for any model, so they SHOULD hold plain words, with no weights, quality tags
 * or trigger words. Advice only; one diagnostic per text, naming the first thing found. */
export const pictureTopLevelSyntax: LintRule = {
  id: ID,
  maxSeverity: "info",
  check(doc, kind) {
    const pp = cardData(doc, kind)?.picture_prompt;
    if (!isObject(pp)) return [];
    const texts: (readonly [readonly string[], unknown])[] = [
      [["positive"], pp.positive], [["negative"], pp.negative],
      ...Object.entries(dictOf(pp.emotions)).map(([k, v]) => [["emotions", k], v] as const),
    ];
    const out: Diagnostic[] = [];
    for (const [segs, v] of texts) {
      if (typeof v !== "string" || v.length > MAX_CHARS) continue;
      const hit = FAMILY_SYNTAX.find(([re]) => re.test(v));
      if (hit) out.push({ rule: ID, severity: "info", path: pointer("data", "picture_prompt", ...segs), specRef: "§5.6",
        message: `This prompt is for any picture model, but it holds ${hit[1]}, which only some models read. Put that in the engine entry for the family it's written for, and keep plain words here.` });
    }
    return out;
  },
};
