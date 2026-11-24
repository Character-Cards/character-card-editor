import { parseRun } from "../../decorator-run.ts";
import type { Diagnostic } from "../../model.ts";
import type { LintRule } from "../rule.ts";
import { entriesOf } from "../walk.ts";

const ID = "decorator-unknown-no-fallback";

/** V4 §9.2: an application that doesn't know a decorator treats the entry as if it weren't there, unless a `@@@`
 * fallback after it says what to do instead. */
export const decoratorUnknownNoFallback: LintRule = {
  id: ID,
  maxSeverity: "info",
  check(doc, kind) {
    const out: Diagnostic[] = [];
    for (const { entry, path } of entriesOf(doc, kind)) {
      if (typeof entry.content !== "string") continue;
      for (const line of parseRun(entry.content).lines) {
        if (line.kind !== "unknown" || line.fallbacks.length > 0) continue;
        out.push({ rule: ID, severity: "info", path: `${path}/content`, specRef: "§9.2",
          message: `@@${line.name} is not a V4 decorator and has no @@@ fallback; applications that don't know it ignore it.` });
      }
    }
    return out;
  },
};
