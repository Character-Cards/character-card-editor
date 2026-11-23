import type { Diagnostic } from "../../model.ts";
import type { LintRule } from "../rule.ts";

const ID = "unresolved-judgement";

/** The V4 pointer a change id names: ids are `step:path`, with `#n` added for repeats (core Recorder). */
function changePath(id: string): string {
  const path = id.slice(id.indexOf(":") + 1).replace(/#\d+$/, "");
  return path.startsWith("/") ? path : "/";
}

/** main §8 (V4 §2.6): an upgrade judgement still awaiting a decision (the sidecar's `pending`, passed as
 * `validate(doc, kind, { pending })`). */
export const unresolvedJudgement: LintRule = {
  id: ID,
  check(_doc, _kind, options) {
    return (options.pending ?? []).map((id): Diagnostic => ({ rule: ID, severity: "warning", path: changePath(id), specRef: "§2.6",
      message: `An upgrade judgement still awaits a decision (${id}); accept, reject or edit it in Review.` }));
  },
};
