import { hasKey, isObject, TOO_DEEP } from "./json.js";
import { bytesOf } from "./input.js";
/**
 * A refused input (Convention 9): the input as the card, unchanged and not copied, and no losses. Input nested too
 * deeply is refused with the core's error text; input that is no JSON gives an empty card.
 */
export function refusal(parsed, error) {
    const value = parsed.kind === "bad" ? undefined : parsed.value;
    return { card: (typeof value === "object" && value !== null ? value : {}), losses: [],
        error: parsed.kind === "deep" ? TOO_DEEP : error };
}
/** An object without a `spec` key (a `null` `spec` is no key, Convention 1). */
/**
 * The most lorebook entries a world info file or an Agnai character may hold: each becomes a V3 entry of about 730
 * bytes even when empty, so a bigger book would expand many times past the card size limit (CHOICES.md, "App
 * readers, entry limit"; RESULT.kimi C4).
 */
export const MAX_ENTRIES = 50_000;
export const TOO_MANY_ENTRIES = `more than ${MAX_ENTRIES} lorebook entries`;
/**
 * The most assets a card `readByaf` gives may hold, with the core's number and error text (its `MAX_ASSETS`, which
 * `toV4` and the V3 export refuse a card past; CHOICES.md, "Conversion, item limits").
 */
export const MAX_ASSETS = 50_000;
export const TOO_MANY_ASSETS = `more than ${MAX_ASSETS} assets`;
export const noSpec = (o) => o.spec === undefined || o.spec === null;
export const isAgnaiCharacter = (o) => noSpec(o) && (o.kind === "character" || ["name", "persona", "greeting", "scenario", "sampleChat"].every(k => hasKey(o, k)));
export const isWorldInfo = (o) => noSpec(o) && isObject(o.entries);
/** JavaScript truthiness of a parsed JSON value. */
export const truthy = (v) => !(v === undefined || v === null || v === false || v === 0 || v === "");
/**
 * The refusal of an input whose card would be nested too deeply (Convention 9): `{}` when the input was text or
 * bytes, the input as given when it was a parsed value.
 */
export function tooDeepRefusal(input) {
    const text = typeof input === "string" || bytesOf(input) !== undefined;
    return refusal({ kind: "deep", value: text ? {} : input }, TOO_DEEP);
}
