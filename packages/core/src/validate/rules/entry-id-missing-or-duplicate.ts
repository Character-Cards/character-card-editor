import { clone, isIdLike, isObject, listed, type JsonObject } from "../../json.ts";
import { freshEntryId } from "../../lift/entry.ts";
import type { Diagnostic } from "../../model.ts";
import { pointer, type PatchOp } from "../../patch.ts";
import { keepOriginal } from "../../recorder.ts";
import type { LintRule } from "../rule.ts";
import { bookOf, entriesAt } from "../walk.ts";

const ID = "entry-id-missing-or-duplicate";

/** §8.2: every entry has an id, and no two entries of a book share one (compared as text). */
export const entryIdMissingOrDuplicate: LintRule = {
  id: ID,
  maxSeverity: "error",
  check(doc, kind) {
    const base = pointer(...entriesAt(kind));
    const entries = listed(bookOf(doc, kind).entries);
    const seen = new Map<string, number[]>();
    const out: Diagnostic[] = [];
    entries.forEach((e, i) => {
      const id = isObject(e) ? e.id : undefined;
      if (!isIdLike(id)) {
        const message = id === undefined ? "This lorebook entry has no id." : `This lorebook entry has an invalid id (${JSON.stringify(id)}).`;
        out.push({ rule: ID, severity: "error", path: `${base}/${i}/id`, specRef: "§8.2", message });
        return;
      }
      seen.set(String(id), [...(seen.get(String(id)) ?? []), i]);
    });
    for (const [id, at] of seen) {
      if (at.length < 2) continue;
      for (const i of at) {
        out.push({ rule: ID, severity: "error", path: `${base}/${i}/id`, specRef: "§8.2", message: `The id ${JSON.stringify(id)} is used by ${at.length} entries.` });
      }
    }
    return out.sort((a, b) => a.path.localeCompare(b.path, "en", { numeric: true }));
  },
  /** Gives the entry a fresh id from its comment or name, else `entry-<n>`, unique among the book's ids. (The lift's
   * §13.4 step 2 gives a whole number from the entry's place instead; this fix names an entry a person is editing.) */
  fix(doc, kind, d) {
    const at = entriesAt(kind);
    const match = new RegExp(`^${pointer(...at)}/(\\d+)/id$`).exec(d.path);
    if (!match) return undefined;
    const i = Number(match[1]);
    const entries = listed(bookOf(doc, kind).entries);
    const e = entries[i];
    if (!isObject(e)) return undefined;
    const taken = new Set(entries.flatMap((x) => (isObject(x) && isIdLike(x.id) ? [String(x.id)] : [])));
    const ops: PatchOp[] = [{ op: "add", path: pointer(...at, i, "id"), value: freshEntryId(e, i + 1, (c) => taken.has(c)) }];
    // An id that is present but not an id (1.5, {}, true) is kept under extensions.ccedit.original, as the lift does.
    if (e.id !== undefined && !isIdLike(e.id)) {
      const holder: JsonObject = { extensions: clone(e.extensions ?? {}) };
      keepOriginal(holder, "/id", e.id);
      ops.push({ op: "add", path: pointer(...at, i, "extensions"), value: holder.extensions! });
    }
    return ops;
  },
};
