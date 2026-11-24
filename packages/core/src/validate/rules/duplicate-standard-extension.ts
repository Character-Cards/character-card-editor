import { deepEqual, dictOf, type Json } from "../../json.ts";
import { V4_STANDARD } from "../../lift/card.ts";
import type { Diagnostic } from "../../model.ts";
import { pointer } from "../../patch.ts";
import { parseNumber } from "../../text.ts";
import type { LintRule } from "../rule.ts";
import { cardData } from "../walk.ts";

const ID = "duplicate-standard-extension";

/** The same value, reading a number written as text as that number (V3.1's `talkativeness: "0.5"`). */
const same = (field: Json, ext: Json): boolean =>
  deepEqual(field, ext) || (typeof field === "number" && typeof ext === "string" && parseNumber(ext) === field);

/** The `data.extensions` keys that repeat the card's own field of that name (§3.5). */
function repeats(data: { [k: string]: Json }): string[] {
  const ext = dictOf(data.extensions);
  return V4_STANDARD.filter((k) => Object.hasOwn(ext, k) && data[k] !== undefined && same(data[k]!, ext[k]!));
}

/** V4 §3.5: a writer SHOULD NOT repeat in `extensions` a value that has a field; only the field counts. */
export const duplicateStandardExtension: LintRule = {
  id: ID,
  maxSeverity: "info",
  check(doc, kind) {
    const data = cardData(doc, kind);
    if (!data) return [];
    return repeats(data).map((k): Diagnostic => ({ rule: ID, severity: "info", path: pointer("data", "extensions", k), specRef: "§3.5",
      message: `extensions.${k} repeats the card's ${k} field; only the field counts, and the two copies can come to disagree.` }));
  },
  /** Removes the copy from `extensions`. */
  fix(doc, kind, d) {
    const data = cardData(doc, kind);
    const key = data && repeats(data).find((k) => pointer("data", "extensions", k) === d.path);
    return key ? [{ op: "remove", path: d.path }] : undefined;
  },
};
