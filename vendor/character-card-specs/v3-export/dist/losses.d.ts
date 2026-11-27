/**
 * Copied from packages/ts/core/src/losses.ts (not part of the core's public API), unchanged in behaviour;
 * the `Loss` type comes from the core's public API.
 */
import type { Loss } from "character-card-specs";
export type Path = readonly (string | number)[];
/** RFC 6901: `~` is written `~0` and `/` is written `~1` in each token. */
export declare function pointerOf(path: Path): string;
/**
 * Compares by Unicode code point, as the fixture checker (Python) sorts strings. Walks UTF-16 units and reads code
 * points only where the two first differ, so a comparison costs the common prefix, not two arrays of the strings
 * (RESULT.audit5 F1). A lone surrogate is its own code point, as in Python.
 */
export declare function compareCodePoints(a: string, b: string): number;
/**
 * The loss report of a conversion (fixtures/README.md, "Conversion cases"): items of exactly
 * `{pointer, kind, rule}`, with pointers into the input card, sorted by pointer.
 */
export declare class Losses {
    private readonly items;
    /** `pointer` is a JSON Pointer already escaped, or a path of tokens to escape. */
    add(pointer: string | Path, kind: Loss["kind"], rule: string): void;
    /** Adds every item of an earlier report (as from `toV3`). */
    addAll(losses: readonly Loss[]): void;
    sorted(): Loss[];
}
