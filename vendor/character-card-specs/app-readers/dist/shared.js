import { hasKey, isObject, TOO_DEEP } from "./json.js";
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
export const noSpec = (o) => o.spec === undefined || o.spec === null;
export const isAgnaiCharacter = (o) => noSpec(o) && (o.kind === "character" || ["name", "persona", "greeting", "scenario", "sampleChat"].every(k => hasKey(o, k)));
export const isWorldInfo = (o) => noSpec(o) && isObject(o.entries);
/** JavaScript truthiness of a parsed JSON value. */
export const truthy = (v) => !(v === undefined || v === null || v === false || v === 0 || v === "");
