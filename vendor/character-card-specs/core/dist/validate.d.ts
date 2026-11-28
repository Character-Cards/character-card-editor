import type { ValidationResult, Version } from "./types.js";
/** A language tag longer than this many UTF-16 units is no language tag (CHOICES.md, "Validation, patterns"). */
export declare const MAX_LANGUAGE_TAG = 255;
/** The schema at `path` with each `$ref` replaced by a copy of what it names, and so on down; without its `$defs`. */
export declare function inlined(path: string): object;
/**
 * Whether a value is valid against one part of the V4 card schema, named by a JSON pointer into it (such as
 * `#/$defs/CardData/properties/user_pov`). `toV4` drops what would make its output invalid (CHOICES.md, "Step 3,
 * schema"). A pointer the schema doesn't have throws: that is a bug here, not bad input.
 */
export declare function v4Valid(pointer: string, value: unknown): boolean;
/**
 * Whether a value is valid against one part of the V3 card schema, named by a JSON pointer into it. `toV3` checks by
 * hand (src/v3.ts); the tests hold those checks to this.
 */
export declare function v3Valid(pointer: string, value: unknown): boolean;
/** The fields one V4 definition (`CardData`, `Asset`, `Lorebook`, `LorebookEntry`) names, and those it requires. */
export declare function v4Fields(def: string): {
    fields: string[];
    required: Set<string>;
};
/**
 * Drops from an object each field of a V4 definition whose value that definition refuses, and reports it `dropped`
 * at `at` and the field (packages/CHOICES.md, "Step 3, schema"). Returns false when a required field is refused: the
 * caller drops the whole object. `skip` names fields the caller checks itself.
 */
export declare function dropRefusedFields(o: Record<string, unknown>, def: string, at: readonly (string | number)[], report: (at: (string | number)[]) => void, skip?: readonly string[]): boolean;
/**
 * Validates a card against its version's schema (the version comes from `versionOf` when not given). A card nested
 * deeper than `MAX_DEPTH` is invalid, with the one error "nested deeper than 1000 levels" at pointer "". Never throws.
 */
/** The message for a number that isn't finite (packages/CHOICES.md, "Validation, numbers"). */
export declare const NON_FINITE = "a number that is not finite: JSON has none";
export declare function validate(card: unknown, version?: Version): ValidationResult;
/**
 * §3.6, §7.3: a reader accepts a card that is valid, or invalid only because of an asset type `x-risu-asset`
 * (read as `inline`). With `version` the card is checked against that version's schema; without it the version
 * comes from `versionOf`, as in `validate`. A card nested deeper than `MAX_DEPTH` is not accepted. Never throws.
 */
export declare function accepts(card: unknown, version?: Version): boolean;
