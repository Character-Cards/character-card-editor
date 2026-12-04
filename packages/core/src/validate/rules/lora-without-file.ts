import { dictOf, isObject, listed } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import { pointer } from "../../patch.ts";
import type { LintRule } from "../rule.ts";
import { cardData } from "../walk.ts";

const ID = "lora-without-file";

/** V4 §5.6: a LoRA is named as a model file is; a weight with no name, sha256 or url names no file. */
export const loraWithoutFile: LintRule = {
  id: ID,
  maxSeverity: "info",
  check(doc, kind) {
    const pp = cardData(doc, kind)?.picture_prompt;
    if (!isObject(pp)) return [];
    const out: Diagnostic[] = [];
    for (const [key, entry] of Object.entries(dictOf(pp.engines))) {
      if (!isObject(entry)) continue;
      listed(entry.loras).forEach((lora, i) => {
        if (!isObject(lora) || !Object.hasOwn(lora, "weight")) return;
        if (["name", "sha256", "url"].some((k) => Object.hasOwn(lora, k))) return;
        out.push({ rule: ID, severity: "info", path: pointer("data", "picture_prompt", "engines", key, "loras", i), specRef: "§5.6",
          message: "This LoRA has a weight but no name, sha256 or url, so nothing says which file it is." });
      });
    }
    return out;
  },
};
