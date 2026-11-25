/**
 * Copied from packages/ts/core/src/losses.ts (not part of the core's public API), unchanged in behaviour;
 * the `Loss` type comes from the core's public API.
 */
import type { Loss } from "character-card-specs";
export type Path = readonly (string | number)[];
/** RFC 6901: `~` is written `~0` and `/` is written `~1` in each token. */
export declare function pointerOf(path: Path): string;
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
