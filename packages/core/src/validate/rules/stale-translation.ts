import { baseField, entryBaseHash } from "../../base-hash.ts";
import { dictOf, INDEXED_LISTS, isObject, listed, type JsonObject } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import { pointer } from "../../patch.ts";
import { fingerprint } from "../../text.ts";
import type { LintRule } from "../rule.ts";
import { cardData, entriesOf } from "../walk.ts";

const ID = "stale-translation";
const stale = (path: string, message: string): Diagnostic => ({ rule: ID, severity: "warning", path, specRef: "§6.5, §8.6", message });

/** The card's locales whose `meta.base_hashes` no longer match their base fields (§6.5). */
function cardLocales(data: JsonObject): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const [tag, loc] of Object.entries(dictOf(data.localizations))) {
    const hashes = isObject(loc) && isObject(loc.meta) ? dictOf(loc.meta.base_hashes) : {};
    for (const [key, hash] of Object.entries(hashes)) {
      const at = pointer("data", "localizations", tag, ...key.split("."));
      if ((INDEXED_LISTS as readonly string[]).includes(key)) {
        const base = listed(baseField(data, key));
        listed(hash).forEach((h, i) => {
          if (typeof h === "string" && h !== "" && h !== fingerprint(base[i])) {
            out.push(stale(`${at}/${i}`, `The ${tag} translation of ${key}[${i}] was made from an older text.`));
          }
        });
      } else if (typeof hash === "string" && hash !== "" && hash !== fingerprint(baseField(data, key))) {
        out.push(stale(at, `The ${tag} translation of ${key} was made from an older text.`));
      }
    }
  }
  return out;
}

/** V4 §6.5, §8.6: a translation is out of date when its recorded fingerprint differs from the base text's now.
 * "Mark as up to date" (re-hashing) is an editor action, not a quick fix. */
export const staleTranslation: LintRule = {
  id: ID,
  maxSeverity: "warning",
  check(doc, kind) {
    const data = cardData(doc, kind);
    const out = data ? cardLocales(data) : [];
    for (const { entry, path } of entriesOf(doc, kind)) {
      const now = entryBaseHash(entry);
      for (const [tag, loc] of Object.entries(dictOf(entry.localizations))) {
        const hash = isObject(loc) ? loc.base_hash : undefined;
        if (typeof hash === "string" && hash !== "" && hash !== now) {
          out.push(stale(`${path}${pointer("localizations", tag)}`, `The ${tag} translation of this entry was made from an older text.`));
        }
      }
    }
    return out;
  },
};
