import type { JsonObject } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import { getAt } from "../../patch.ts";
import type { LintRule } from "../rule.ts";

const ID = "unresolved-judgement";

/** The Recorder's repeat suffix: `#2`, `#3`, … (the first change at a path has none, so never `#0` or `#1`). */
const REPEAT = /#(?:[2-9]|[1-9]\d+)$/;

/** An id split as `step:path`, and the path's repeat suffix when it has one. */
function parts(id: string): { step: string; full: string; base: string | undefined } {
  const colon = id.indexOf(":");
  const full = colon < 0 ? "" : id.slice(colon + 1);
  const repeat = REPEAT.exec(full);
  return { step: colon < 0 ? id : id.slice(0, colon), full, base: repeat ? full.slice(0, repeat.index) : undefined };
}

/**
 * The V4 pointer a change id names: ids are `step:path`, with `#n` (n ≥ 2) added for repeats (core Recorder). A path
 * the document has is the change's own, even when it ends in `#n` (a variable named `turn#3`). A missing path ending
 * in `#n` is read as a repeat of its base path only when another pending change of the same step names that base
 * (the Recorder made it); otherwise it may be a deleted key of that name, so the warning goes on the object that
 * held it, never on a sibling key (phase 8 §4.1). An id without a path names the whole document: "".
 */
function changePath(id: string, doc: JsonObject, pending: readonly string[]): string {
  const { step, full, base } = parts(id);
  if (!full.startsWith("/")) return "";
  if (base === undefined || getAt(doc, full) !== undefined) return full;
  const sameBase = pending.some((other) => {
    if (other === id) return false;
    const p = parts(other);
    return p.step === step && (p.full === base || p.base === base);
  });
  return sameBase ? base : full.slice(0, full.lastIndexOf("/"));
}

/** main §8 (V4 §2.6): an upgrade judgement still awaiting a decision (the sidecar's `pending`, passed as
 * `validate(doc, kind, { pending })`). */
export const unresolvedJudgement: LintRule = {
  id: ID,
  maxSeverity: "warning",
  check(doc, _kind, options) {
    const pending = options.pending ?? [];
    return pending.map((id): Diagnostic => ({ rule: ID, severity: "warning", path: changePath(id, doc, pending), specRef: "§2.6",
      message: `An upgrade judgement still awaits a decision (${id}); accept, reject or edit it in Review.` }));
  },
};
