import { isObject, type Json, type JsonObject } from "./json.ts";
import type { Change } from "./model.ts";

/** Collects the changes a lift makes. Ids are stable within a report: `step:path`, then `#2`, `#3`. */
export class Recorder {
  readonly changes: Change[] = [];
  #seen = new Map<string, number>();

  add(change: Omit<Change, "id">): Change {
    const base = `${change.step}:${change.path}`;
    const n = (this.#seen.get(base) ?? 0) + 1;
    this.#seen.set(base, n);
    const full: Change = { id: n === 1 ? base : `${base}#${n}`, ...change };
    this.changes.push(full);
    return full;
  }
}

/** Keep a value the conversion drops, under the holder's own `extensions.ccedit.original` (spec §4.3, "loss").
 * Key rule: a card's map (data.extensions.ccedit.original) is keyed from the SOURCE ROOT ("/data/name", "/name",
 * "/data/extensions/talkativeness"; a V1 card has no data, so "/name"). A lorebook's or an entry's map is keyed
 * relative to that source book or entry. */
export function keepOriginal(holder: JsonObject, sourcePointer: string, value: Json): void {
  const own = ownNamespace(holder);
  if (!isObject(own.original)) own.original = {};
  (own.original as JsonObject)[sourcePointer] = value;
}

/** The holder's `extensions.ccedit` object (spec §4.3), created when absent. */
export function ownNamespace(holder: JsonObject): JsonObject {
  if (!isObject(holder.extensions)) holder.extensions = {};
  const ext = holder.extensions as JsonObject;
  if (!isObject(ext.ccedit)) ext.ccedit = {};
  return ext.ccedit as JsonObject;
}
