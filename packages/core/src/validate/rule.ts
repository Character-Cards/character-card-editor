import type { JsonObject } from "../json.ts";
import type { Diagnostic, Severity } from "../model.ts";
import type { PatchOp } from "../patch.ts";

/** What validate() knows beyond the document. `pending`: ids of the upgrade changes still awaiting a decision (the
 * sidecar's `pending`), for `unresolved-judgement`. */
export interface ValidateOptions {
  pending?: readonly string[];
  /** "errors": the schema plus only the rules whose maxSeverity is "error" (the autosave summary). */
  only?: "errors";
}

/** A lint rule: one check over a V4 document, and optionally a quick fix for what it found. Add a rule by adding a
 * file under validate/rules/ and registering it in RULES (lint.ts). `fix` returns the ops that resolve diagnostic
 * `d` (one this rule reported for `doc`), or undefined when it has none for it. */
export interface LintRule {
  id: string;
  /** The highest severity check() can report; a test checks every rule against its fixtures. */
  maxSeverity: Severity;
  check(doc: JsonObject, kind: "card" | "lorebook", options: ValidateOptions): Diagnostic[];
  fix?(doc: JsonObject, kind: "card" | "lorebook", d: Diagnostic): PatchOp[] | undefined;
}
