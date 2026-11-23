import { dictOf, isIdLike, isObject, listed, type JsonObject } from "../json.ts";
import type { Diagnostic } from "../model.ts";

/** A lint rule: one check over a V4 document. Add a rule by adding an object to RULES. */
export interface LintRule {
  id: string;
  check(doc: JsonObject, kind: "card" | "lorebook"): Diagnostic[];
}

const entryIds: LintRule = {
  id: "entry-id-missing-or-duplicate",
  check(doc, kind) {
    const book = kind === "lorebook" ? dictOf(doc.data) : dictOf(dictOf(doc.data).character_book);
    const base = kind === "lorebook" ? "/data/entries" : "/data/character_book/entries";
    const entries = listed(book.entries);
    const seen = new Map<string, number[]>();
    const out: Diagnostic[] = [];
    entries.forEach((e, i) => {
      const id = isObject(e) ? e.id : undefined;
      if (!isIdLike(id)) {
        out.push({ rule: this.id, severity: "error", path: `${base}/${i}/id`, specRef: "§8.2", message: "This lorebook entry has no id." });
        return;
      }
      seen.set(String(id), [...(seen.get(String(id)) ?? []), i]);
    });
    for (const [id, at] of seen) {
      if (at.length < 2) continue;
      for (const i of at) {
        out.push({ rule: this.id, severity: "error", path: `${base}/${i}/id`, specRef: "§8.2", message: `The id ${JSON.stringify(id)} is used by ${at.length} entries.` });
      }
    }
    return out.sort((a, b) => a.path.localeCompare(b.path, "en", { numeric: true }));
  },
};

export const RULES: readonly LintRule[] = [entryIds];
