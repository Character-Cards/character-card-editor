import { dictOf, isObject } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import { pointer } from "../../patch.ts";
import { PICTURE_FAMILIES } from "../../pictures.ts";
import type { LintRule } from "../rule.ts";
import { cardData } from "../walk.ts";

const ID = "picture-engine-key";
const FILE = /\.(?:safetensors|ckpt|pt|pth|gguf|bin)$/i;
const KNOWN = new Set(PICTURE_FAMILIES.map((f) => f.key));

/** V4 §5.6 and Appendix G: an engine key names a family, in lowercase; the file goes in the entry's `model`. */
export const pictureEngineKey: LintRule = {
  id: ID,
  maxSeverity: "info",
  check(doc, kind) {
    const pp = cardData(doc, kind)?.picture_prompt;
    if (!isObject(pp)) return [];
    const out: Diagnostic[] = [];
    for (const key of Object.keys(dictOf(pp.engines))) {
      const path = pointer("data", "picture_prompt", "engines", key);
      const lower = key.toLowerCase();
      if (FILE.test(key)) {
        out.push({ rule: ID, severity: "info", path, specRef: "§5.6, App. G",
          message: `"${key}" names a file. A key names a family of models, such as sdxl (Appendix G); the file goes in the entry's model.` });
      } else if (key !== lower) {
        out.push({ rule: ID, severity: "info", path, specRef: "§5.6, App. G",
          message: KNOWN.has(lower) ? `Engine keys are lowercase: "${key}" should be "${lower}", the Appendix G name.` : `Engine keys are lowercase: "${key}" should be "${lower}".` });
      }
    }
    return out;
  },
};
