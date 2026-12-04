import type { JsonObject } from "../json.ts";
import type { Diagnostic } from "../model.ts";
import type { PatchOp } from "../patch.ts";
import type { LintRule } from "./rule.ts";
import { assetRatingExceedsCard } from "./rules/asset-rating-exceeds-card.ts";
import { decoratorAfterBody } from "./rules/decorator-after-body.ts";
import { decoratorBadValue } from "./rules/decorator-bad-value.ts";
import { decoratorEmptyListItem } from "./rules/decorator-empty-list-item.ts";
import { decoratorInTranslation } from "./rules/decorator-in-translation.ts";
import { decoratorUnescapedComma } from "./rules/decorator-unescaped-comma.ts";
import { decoratorUnknownNoFallback } from "./rules/decorator-unknown-no-fallback.ts";
import { duplicateStandardExtension } from "./rules/duplicate-standard-extension.ts";
import { expressionName } from "./rules/expression-name.ts";
import { loraWithoutFile } from "./rules/lora-without-file.ts";
import { pictureEngineKey } from "./rules/picture-engine-key.ts";
import { pictureTopLevelSyntax } from "./rules/picture-top-level-syntax.ts";
import { greetingHoldsDefinitions } from "./rules/greeting-holds-definitions.ts";
import { entryEmpty } from "./rules/entry-empty.ts";
import { entryKeyTooCommon } from "./rules/entry-key-too-common.ts";
import { entryNeverTriggers } from "./rules/entry-never-triggers.ts";
import { examplesWithoutStart } from "./rules/examples-without-start.ts";
import { greetingEmpty } from "./rules/greeting-empty.ts";
import { macroSpelling } from "./rules/macro-spelling.ts";
import { entryIdMissingOrDuplicate } from "./rules/entry-id-missing-or-duplicate.ts";
import { inlineMissingAlt } from "./rules/inline-missing-alt.ts";
import { legacyPlaceholder } from "./rules/legacy-placeholder.ts";
import { mainIconCount } from "./rules/main-icon-count.ts";
import { regexKeyInvalid } from "./rules/regex-key-invalid.ts";
import { remoteImageLink } from "./rules/remote-image-link.ts";
import { repeatedText } from "./rules/repeated-text.ts";
import { scriptPatternInvalid } from "./rules/script-pattern-invalid.ts";
import { staleTranslation } from "./rules/stale-translation.ts";
import { unresolvedJudgement } from "./rules/unresolved-judgement.ts";

export type { LintRule, ValidateOptions } from "./rule.ts";

/** Every lint rule (main §8), one file each under rules/. */
export const RULES: readonly LintRule[] = [
  entryIdMissingOrDuplicate,
  decoratorAfterBody,
  decoratorUnescapedComma,
  decoratorUnknownNoFallback,
  decoratorBadValue,
  decoratorEmptyListItem,
  decoratorInTranslation,
  staleTranslation,
  legacyPlaceholder,
  duplicateStandardExtension,
  mainIconCount,
  assetRatingExceedsCard,
  inlineMissingAlt,
  scriptPatternInvalid,
  regexKeyInvalid,
  repeatedText,
  greetingHoldsDefinitions,
  macroSpelling,
  entryNeverTriggers,
  entryKeyTooCommon,
  examplesWithoutStart,
  greetingEmpty,
  entryEmpty,
  remoteImageLink,
  pictureTopLevelSyntax,
  pictureEngineKey,
  expressionName,
  loraWithoutFile,
  unresolvedJudgement,
];

/** The quick fix for diagnostic `d` of `doc`: the ops its rule's `fix` gives, or undefined when the rule has none. */
export function quickFix(doc: JsonObject, kind: "card" | "lorebook", d: Diagnostic): PatchOp[] | undefined {
  return RULES.find((r) => r.id === d.rule)?.fix?.(doc, kind, d);
}
