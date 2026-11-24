import { isObject, listed, type JsonObject } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import type { LintRule } from "../rule.ts";
import { cardData } from "../walk.ts";

const ID = "main-icon-count";
/** A language variant (§7.6) has both `lang` and `variant_of`; §7.4 does not count variants. */
const isVariant = (a: JsonObject) => a.lang !== undefined && a.variant_of !== undefined;

/** V4 §7.4: with more than one icon exactly one is named `main`; no more than one background is named `main`. */
export const mainIconCount: LintRule = {
  id: ID,
  maxSeverity: "error",
  check(doc, kind) {
    const data = cardData(doc, kind);
    if (!data) return [];
    const assets = listed(data.assets).filter(isObject).filter((a) => !isVariant(a));
    const of = (type: string) => assets.filter((a) => a.type === type);
    const mains = (list: JsonObject[]) => list.filter((a) => a.name === "main").length;
    const out: Diagnostic[] = [];
    const icons = of("icon");
    const iconMains = mains(icons);
    if (icons.length > 1 && iconMains !== 1) {
      out.push({ rule: ID, severity: "error", path: "/data/assets", specRef: "§7.4",
        message: iconMains === 0 ? `The card has ${icons.length} icons and none is named "main"; exactly one must be.`
        : `The card has ${iconMains} icons named "main"; exactly one must be.` });
    }
    const backgroundMains = mains(of("background"));
    if (backgroundMains > 1) {
      out.push({ rule: ID, severity: "error", path: "/data/assets", specRef: "§7.4",
        message: `The card has ${backgroundMains} backgrounds named "main"; at most one may be.` });
    }
    return out;
  },
};
