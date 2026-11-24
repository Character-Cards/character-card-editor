import { isObject, listed } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import { patternProblem } from "../pattern.ts";
import type { LintRule } from "../rule.ts";
import { cardData } from "../walk.ts";

const ID = "script-pattern-invalid";

/** V4 §11.1, §11.3: a script's `find` is an ECMAScript `/pattern/flags`. Compiled here, never run. */
export const scriptPatternInvalid: LintRule = {
  id: ID,
  maxSeverity: "error",
  check(doc, kind) {
    const data = cardData(doc, kind);
    if (!data) return [];
    return listed(data.scripts).flatMap((s, i): Diagnostic[] => {
      if (!isObject(s) || typeof s.find !== "string") return [];
      const problem = patternProblem(s.find);
      return problem === undefined ? [] : [{ rule: ID, severity: "error", path: `/data/scripts/${i}/find`, specRef: "§11",
        message: `This script's find is not a valid /pattern/flags: ${problem}` }];
    });
  },
};
