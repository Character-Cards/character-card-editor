import { dictOf, INDEXED_LISTS, isObject, type JsonObject } from "../../json.ts";
import { MACRO_TEXTS } from "../../lift/card.ts";
import type { Diagnostic } from "../../model.ts";
import { getAt, pointer } from "../../patch.ts";
import { macros } from "../../text.ts";
import type { LintRule } from "../rule.ts";
import { cardData, entriesOf } from "../walk.ts";

const ID = "legacy-placeholder";
const LEGACY = /<(?:bot|char|user)>/i;

/** Every text V4 replaces macros in (§10.2) that still holds `<BOT>`, `<CHAR>` or `<USER>`: [pointer, text]. */
function texts(doc: JsonObject, kind: "card" | "lorebook"): [string, string][] {
  const out: [string, string][] = [];
  const take = (path: string, v: unknown) => {
    if (typeof v === "string" && LEGACY.test(v)) out.push([path, v]);
  };
  const data = cardData(doc, kind);
  if (data) {
    const holders: [string[], JsonObject][] = [[["data"], data]];
    for (const [tag, loc] of Object.entries(dictOf(data.localizations))) if (isObject(loc)) holders.push([["data", "localizations", tag], loc]);
    for (const [at, holder] of holders) {
      for (const key of MACRO_TEXTS) take(pointer(...at, key), holder[key]);
      for (const key of INDEXED_LISTS) {
        const list = holder[key];
        if (Array.isArray(list)) list.forEach((g, i) => take(pointer(...at, key, i), g));
      }
      if (isObject(holder.depth_prompt)) take(pointer(...at, "depth_prompt", "prompt"), holder.depth_prompt.prompt);
    }
  }
  for (const { entry, path } of entriesOf(doc, kind)) {
    take(`${path}/content`, entry.content);
    for (const [tag, loc] of Object.entries(dictOf(entry.localizations))) {
      if (isObject(loc)) take(`${path}${pointer("localizations", tag, "content")}`, loc.content);
    }
  }
  return out;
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
