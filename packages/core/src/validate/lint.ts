import { dictOf, isIdLike, isObject, listed, type JsonObject } from "../json.ts";
import { freshEntryId } from "../lift/entry.ts";
import type { Diagnostic } from "../model.ts";
import { pointer, type PatchOp } from "../patch.ts";

/** A lint rule: one check over a V4 document, and optionally a quick fix for what it found. Add a rule by adding an
 * object to RULES. `fix` returns the ops that resolve diagnostic `d` (one this rule reported for `doc`), or
 * undefined when it has none for it. */
export interface LintRule {
  id: string;
  check(doc: JsonObject, kind: "card" | "lorebook"): Diagnostic[];
  fix?(doc: JsonObject, kind: "card" | "lorebook", d: Diagnostic): PatchOp[] | undefined;
}

const entriesAt = (kind: "card" | "lorebook"): string[] => (kind === "lorebook" ? ["data", "entries"] : ["data", "character_book", "entries"]);

const entryIds: LintRule = {
  id: "entry-id-missing-or-duplicate",
  check(doc, kind) {
    const book = kind === "lorebook" ? dictOf(doc.data) : dictOf(dictOf(doc.data).character_book);
    const base = pointer(...entriesAt(kind));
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
  /** Gives the entry a fresh id the way the lift does (§13.4 step 2): from its comment or name, else `entry-<n>`,
   * unique among the book's ids. */
  fix(doc, kind, d) {
    const at = entriesAt(kind);
    const match = new RegExp(`^${pointer(...at)}/(\\d+)/id$`).exec(d.path);
    if (!match) return undefined;
    const i = Number(match[1]);
    const book = kind === "lorebook" ? dictOf(doc.data) : dictOf(dictOf(doc.data).character_book);
    const entries = listed(book.entries);
    const e = entries[i];
    if (!isObject(e)) return undefined;
    const taken = new Set(entries.flatMap((x) => (isObject(x) && isIdLike(x.id) ? [String(x.id)] : [])));
    return [{ op: "add", path: pointer(...at, i, "id"), value: freshEntryId(e, i + 1, (c) => taken.has(c)) }];
  },
};

export const RULES: readonly LintRule[] = [entryIds];

/** The quick fix for diagnostic `d` of `doc`: the ops its rule's `fix` gives, or undefined when the rule has none. */
export function quickFix(doc: JsonObject, kind: "card" | "lorebook", d: Diagnostic): PatchOp[] | undefined {
  return RULES.find((r) => r.id === d.rule)?.fix?.(doc, kind, d);
}
