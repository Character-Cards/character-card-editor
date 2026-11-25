import type { ValidationResult, Version } from "./types.js";
/**
 * Validates a card against its version's schema (the version comes from `versionOf` when not given). A card nested
 * deeper than `MAX_DEPTH` is invalid, with the one error "nested deeper than 1000 levels" at pointer "". Never throws.
 */
export declare function validate(card: unknown, version?: Version): ValidationResult;
/**
 * §3.6, §7.3: a reader accepts a card that is valid, or invalid only because of an asset type `x-risu-asset`
 * (read as `inline`). With `version` the card is checked against that version's schema; without it the version
 * comes from `versionOf`, as in `validate`. A card nested deeper than `MAX_DEPTH` is not accepted. Never throws.
 */
export declare function accepts(card: unknown, version?: Version): boolean;
