import type { Converted } from "character-card-specs";
import { type Obj } from "./json.js";
import { type Parsed } from "./input.js";
import type { Losses } from "./losses.js";
/** A reader's result: the core's `Converted`, with `warnings` when invalid UTF-8 was replaced (CHOICES.md, "Warnings"). */
export interface AppResult extends Converted {
    warnings?: string[];
}
/**
 * A refused input (Convention 9): the input as the card, unchanged and not copied, and no losses. Input nested too
 * deeply is refused with the core's error text; input that is no JSON gives an empty card.
 */
export declare function refusal(parsed: Parsed, error: string): AppResult;
/** An object without a `spec` key (a `null` `spec` is no key, Convention 1). */
export declare const noSpec: (o: Obj) => boolean;
export declare const isAgnaiCharacter: (o: Obj) => boolean;
export declare const isWorldInfo: (o: Obj) => boolean;
/** JavaScript truthiness of a parsed JSON value. */
export declare const truthy: (v: unknown) => boolean;
export type { Losses };
/**
 * The refusal of an input whose card would be nested too deeply (Convention 9): `{}` when the input was text or
 * bytes, the input as given when it was a parsed value.
 */
export declare function tooDeepRefusal(input: unknown): AppResult;
