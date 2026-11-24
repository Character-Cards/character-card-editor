import { isObject } from "../json.ts";
import type { Diagnostic } from "../model.ts";
import { RULES } from "./lint.ts";
import type { ValidateOptions } from "./rule.ts";
import { schemaDiagnostics } from "./schema.ts";

/** Schema errors, then lint diagnostics, for a V4 card or lorebook document. `options.pending` lists the upgrade
 * changes still awaiting a decision (for `unresolved-judgement`); `options.only: "errors"` runs only the rules that
 * can report an error, so it finds exactly the errors a full run finds (phase 8 §3). */
export function validate(doc: unknown, kind: "card" | "lorebook", options: ValidateOptions = {}): Diagnostic[] {
  const rules = options.only === "errors" ? RULES.filter((r) => r.maxSeverity === "error") : RULES;
  const lint = isObject(doc) ? rules.flatMap((r) => r.check(doc, kind, options)) : [];
  return [...schemaDiagnostics(doc, kind), ...lint];
}
export { quickFix, RULES, type LintRule, type ValidateOptions } from "./lint.ts";
