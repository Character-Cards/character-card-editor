import { parseRun, type DecoratorLine } from "../../decorator-run.ts";
import { argProblem, knownDecorator } from "../../decorator-table.ts";
import type { Diagnostic } from "../../model.ts";
import type { LintRule } from "../rule.ts";
import { entriesOf } from "../walk.ts";

const ID = "decorator-bad-value";
const allLines = (lines: DecoratorLine[]): DecoratorLine[] => lines.flatMap((l) => [l, ...allLines(l.fallbacks)]);

/** V4 §9.3: a known decorator (or fallback) whose value has the wrong shape can't be applied. */
export const decoratorBadValue: LintRule = {
  id: ID,
  maxSeverity: "error",
  check(doc, kind) {
    const out: Diagnostic[] = [];
    for (const { entry, path } of entriesOf(doc, kind)) {
      if (typeof entry.content !== "string") continue;
      for (const line of allLines(parseRun(entry.content).lines)) {
        const known = line.kind === "known" ? knownDecorator(line.name) : undefined;
        const problem = known && argProblem(known, line.args);
        if (problem) out.push({ rule: ID, severity: "error", path: `${path}/content`, specRef: known.specRef, message: problem });
      }
    }
    return out;
  },
};
