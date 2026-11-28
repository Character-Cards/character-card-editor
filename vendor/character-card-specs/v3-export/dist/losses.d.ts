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
 * The most items a loss report holds, and the most UTF-16 units its pointers hold in all (CHOICES.md, "Loss reports").
 * A pointer repeats every token above it, and the author picks them (an entry's key, a folder's name, a locale tag),
 * so a report's size doesn't follow the input's: 216 KB gave 2.4 G characters of pointers (RESULT.audit6 H1).
 */
export declare const MAX_LOSSES = 1000000;
export declare const MAX_LOSS_POINTER_CHARS = 16000000;
export declare const TOO_MANY_LOSSES = "more than 1000000 losses, or more than 16000000 characters of loss pointers";
/** Thrown by `Losses.add` past the budget. Each never-throw function turns it into a result with this `error`. */
export declare class TooManyLossesError extends Error {
    constructor();
}
/**
 * Whether a caught value is a `TooManyLossesError`. Never throws: `instanceof` reads the thrown value's prototype,
 * which throws for a revoked Proxy (RESULT.audit7 V6).
 */
export declare function isTooManyLosses(e: unknown): boolean;
/**
 * Refuses a report that is to get `n` items of its own, each at a different pointer, when `n` alone is more than a
 * report holds: `add` would throw at the last of them, after the others were built (RESULT.audit7 P4).
 */
export declare function refuseLosses(n: number): void;
/**
 * The loss report of a conversion (fixtures/README.md, "Conversion cases"): items of exactly
 * `{pointer, kind, rule}`, with pointers into the input card, sorted by pointer. It holds each item once, and at most
 * `MAX_LOSSES` items and `MAX_LOSS_POINTER_CHARS` UTF-16 units of pointers: `add` throws `TooManyLossesError` past
 * either.
 */
export declare class Losses {
    private readonly runs;
    private count;
    private chars;
    /** `pointer` is a JSON Pointer already escaped, or a path of tokens to escape. */
    add(pointer: string | Path, kind: Loss["kind"], rule: string): void;
    /** Adds every item of an earlier report (as from `toV3`). */
    addAll(losses: readonly Loss[]): void;
    sorted(): Loss[];
}
