import { isObject, listed } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import type { LintRule } from "../rule.ts";
import { cardData } from "../walk.ts";

const ID = "inline-missing-alt";

/** V4 §7.8, §10.3: in the prompt `{{asset::name}}` is the asset's `alt` text, and nothing when it has none. */
export const inlineMissingAlt: LintRule = {
  id: ID,
  maxSeverity: "info",
  check(doc, kind) {
    const data = cardData(doc, kind);
    if (!data) return [];
    return listed(data.assets).flatMap((a, i): Diagnostic[] => {
      if (!isObject(a) || (a.type !== "inline" && a.type !== "x-risu-asset")) return [];
      if (typeof a.alt === "string" && a.alt.trim() !== "") return [];
      const name = typeof a.name === "string" ? a.name : "";
      return [{ rule: ID, severity: "info", path: `/data/assets/${i}/alt`, specRef: "§7.8, §10.3",
        message: `The inline asset ${JSON.stringify(name)} has no alt text, so {{asset::${name}}} adds nothing to the prompt.` }];
    });
  },
};
