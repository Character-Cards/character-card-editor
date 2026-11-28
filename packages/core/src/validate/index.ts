import { isObject } from "../json.ts";
import type { Diagnostic } from "../model.ts";
import { compareCodePoints } from "../recorder.ts";
import { finiteCopy, TOO_MANY_NON_FINITE } from "../finite.ts";
import { RULES } from "./lint.ts";
import type { ValidateOptions } from "./rule.ts";
import { schemaDiagnostics } from "./schema.ts";

/** The reference's message for a number that is not finite (packages/CHOICES.md, "Validation, numbers"). */
export const NON_FINITE = "a number that is not finite: JSON has none";

/** packages/CHOICES.md, "Validation, numbers": no schema type tells a finite number from NaN or an infinity, so each
 * is a schema error of its own at its pointer, in code point order, and the schema's errors are not listed beside
 * them; past 1,000, or past 1,000,000 characters of pointers, one error at the root. Undefined when the document has
 * none. The root is "/", ccedit's path for it (the reference's pointer ""). */
function nonFinite(doc: unknown): Diagnostic[] | undefined {
  const at: string[] = [];
  const read = finiteCopy(doc, (p) => at.push(p));
  const error = (path: string, message: string): Diagnostic => ({ rule: "schema", severity: "error", path: path || "/", message, specRef: "§2.3" });
  if (read === undefined) return [error("/", TOO_MANY_NON_FINITE)];
  return at.length ? at.sort(compareCodePoints).map((p) => error(p, NON_FINITE)) : undefined;
}

/** Schema errors, then lint diagnostics, for a V4 card or lorebook document. `options.pending` lists the upgrade
 * changes still awaiting a decision (for `unresolved-judgement`); `options.only: "errors"` runs only the rules that
 * can report an error, so it finds exactly the errors a full run finds (phase 8 §3). `null` options are no options. */
export function validate(doc: unknown, kind: "card" | "lorebook", options: ValidateOptions | null = {}): Diagnostic[] {
  const o = options ?? {};
  const rules = o.only === "errors" ? RULES.filter((r) => r.maxSeverity === "error") : RULES;
  const lint = isObject(doc) ? rules.flatMap((r) => r.check(doc, kind, o)) : [];
  return [...(nonFinite(doc) ?? schemaDiagnostics(doc, kind)), ...lint];
}
export { quickFix, RULES, type LintRule, type ValidateOptions } from "./lint.ts";
