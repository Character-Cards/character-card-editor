import type { Converted } from "character-card-specs";
/**
 * The most lorebook entries and the most assets of a card that is exported, and the errors past them: the numbers and
 * texts of the core's `toV3` and `toV4`, which the core doesn't export. The four lines are copied from
 * packages/ts/core/src/v3.ts, and test/drift.test.ts compares them.
 */
export declare const MAX_LOREBOOK_ENTRIES = 50000;
export declare const MAX_ASSETS = 50000;
export declare const TOO_MANY_ENTRIES = "more than 50000 lorebook entries";
export declare const TOO_MANY_ASSETS = "more than 50000 assets";
/**
 * V4 to V3 with 3.1's keys (references/v3-export.md). Never throws on a bad input. A card with more lorebook entries
 * or assets than `MAX_LOREBOOK_ENTRIES` or `MAX_ASSETS` is refused, as one nested too deeply is.
 */
export declare function exportV3(input: unknown): Converted;
