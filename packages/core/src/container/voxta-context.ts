import type { JsonObject } from "../json.ts";

/** What the container hands the Voxta lift steps beside an item's JSON (phase 7 §5): the package, the linked books
 * (with their ids), the scenarios and collections, the card's asset list and the asset names that had to change.
 * It is kept in a WeakMap keyed by the JSON object, never in the JSON, so no file can supply it. A caller that lifts
 * a package member's JSON with `liftJson` directly (not through `voxtaItems`, or on a copy of what it returned) gets
 * no context: the member is then read as a bare character.json or book.json. In a module of its own, so that the item
 * limits (safe.ts) can count a character's linked books without importing the package reader. */
const contexts = new WeakMap<JsonObject, JsonObject>();

/** The container's data for an item's JSON (empty for a bare character.json or book.json). */
export function voxtaContext(json: JsonObject): JsonObject {
  return contexts.get(json) ?? {};
}

/** Attaches container data to a JSON object (what `voxtaItems` does for its items; for tests and tools). */
export function setVoxtaContext(json: JsonObject, context: JsonObject): void {
  contexts.set(json, context);
}
