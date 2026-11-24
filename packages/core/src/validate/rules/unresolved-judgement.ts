import type { JsonObject } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import { getAt } from "../../patch.ts";
import type { LintRule } from "../rule.ts";

const ID = "unresolved-judgement";

/** The Recorder's repeat suffix: `#2`, `#3`, … (the first change at a path has none, so never `#1` or `#0`). */
const REPEAT = /#[1-9]\d*$/;

/** The V4 pointer a change id names: ids are `step:path`, with `#n` (n ≥ 2) added for repeats (core Recorder). A path
 * that really ends in `#n` (a variable named `turn#3`) keeps it while the document has that path. An id without a
 * path names the whole document: "". */
function changePath(id: string, doc: JsonObject): string {
  const colon = id.indexOf(":");
  const full = colon < 0 ? "" : id.slice(colon + 1);
  const repeat = REPEAT.exec(full);
  const isRepeat = repeat !== null && repeat[0] !== "#1" && (!full.startsWith("/") || getAt(doc, full) === undefined);
  const path = isRepeat ? full.slice(0, repeat.index) : full;
  return path.startsWith("/") ? path : "";
}

/** main §8 (V4 §2.6): an upgrade judgement still awaiting a decision (the sidecar's `pending`, passed as
 * `validate(doc, kind, { pending })`). */
export const unresolvedJudgement: LintRule = {
  id: ID,
  maxSeverity: "warning",
  check(doc, _kind, options) {
    return (options.pending ?? []).map((id): Diagnostic => ({ rule: ID, severity: "warning", path: changePath(id, doc), specRef: "§2.6",
      message: `An upgrade judgement still awaits a decision (${id}); accept, reject or edit it in Review.` }));
  },
};
