import type { JsonObject } from "../json.ts";
import type { Diagnostic } from "../model.ts";
import type { PatchOp } from "../patch.ts";
import type { LintRule } from "./rule.ts";
import { decoratorAfterBody } from "./rules/decorator-after-body.ts";
import { decoratorBadValue } from "./rules/decorator-bad-value.ts";
import { decoratorInTranslation } from "./rules/decorator-in-translation.ts";
import { decoratorUnescapedComma } from "./rules/decorator-unescaped-comma.ts";
import { decoratorUnknownNoFallback } from "./rules/decorator-unknown-no-fallback.ts";
import { entryIdMissingOrDuplicate } from "./rules/entry-id-missing-or-duplicate.ts";

export type { LintRule, ValidateOptions } from "./rule.ts";

/** Every lint rule (main §8), one file each under rules/. */
export const RULES: readonly LintRule[] = [
  entryIdMissingOrDuplicate,
  decoratorAfterBody,
  decoratorUnescapedComma,
  decoratorUnknownNoFallback,
  decoratorBadValue,
  decoratorInTranslation,
];

/** The quick fix for diagnostic `d` of `doc`: the ops its rule's `fix` gives, or undefined when the rule has none. */
export function quickFix(doc: JsonObject, kind: "card" | "lorebook", d: Diagnostic): PatchOp[] | undefined {
  return RULES.find((r) => r.id === d.rule)?.fix?.(doc, kind, d);
}
