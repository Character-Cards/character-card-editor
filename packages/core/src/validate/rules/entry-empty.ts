import { splitV4 } from "../../decorators.ts";
import type { Diagnostic } from "../../model.ts";
import type { LintRule } from "../rule.ts";
import { entriesOf } from "../walk.ts";

const ID = "entry-empty";

/** An enabled entry whose content after its decorator run is blank (phase 9 §3.5). */
export const entryEmpty: LintRule = {
  id: ID,
  maxSeverity: "info",
  check(doc, kind) {
    const out: Diagnostic[] = [];
    for (const { entry, path } of entriesOf(doc, kind)) {
      if (entry.enabled === false || typeof entry.content !== "string") continue;
      if (splitV4(entry.content).body.trim() === "") out.push({ rule: ID, severity: "info", path: `${path}/content`, message: "This entry adds no text when it fires." });
    }
    return out;
  },
};
