import { isObject } from "../json.ts";
import type { Diagnostic } from "../model.ts";
import { RULES } from "./lint.ts";
import { schemaDiagnostics } from "./schema.ts";

/** Schema errors, then lint diagnostics, for a V4 card or lorebook document. */
export function validate(doc: unknown, kind: "card" | "lorebook"): Diagnostic[] {
  const lint = isObject(doc) ? RULES.flatMap((r) => r.check(doc, kind)) : [];
  return [...schemaDiagnostics(doc, kind), ...lint];
}
export { quickFix, RULES, type LintRule } from "./lint.ts";
