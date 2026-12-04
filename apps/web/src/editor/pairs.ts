import { dictOf, own, type Json, type JsonObject } from "@ccedit/core";

export type Pairs = [string, Json][];

/** An object's entries in order (JavaScript, like JSON.parse, puts integer-like keys first); [] for a non-object. */
export const pairsOf = (v: Json | undefined): Pairs => Object.entries(dictOf(v));

/** The object of `pairs` in their order, or undefined when there are none (an emptied container is removed). */
export function objectOf(pairs: readonly (readonly [string, Json])[]): JsonObject | undefined {
  if (pairs.length === 0) return undefined;
  const o: JsonObject = {};
  for (const [k, v] of pairs) own(o, k, v);
  return o;
}

/** `pairs` with the key at `index` renamed to `to`, in place. */
export const renamed = (pairs: Pairs, index: number, to: string): Pairs => pairs.map(([k, v], i) => [i === index ? to : k, v]);

/** A free key: `base`, `base_2`, `base_3`, … */
export function freshKey(base: string, taken: readonly string[]): string {
  if (!taken.includes(base)) return base;
  for (let n = 2; ; n++) if (!taken.includes(`${base}_${n}`)) return `${base}_${n}`;
}

/** The settings of an engine entry: its keys that are not `reserved`, in order. */
export const settingsOf = (entry: JsonObject, reserved: ReadonlySet<string>): Pairs => Object.entries(entry).filter(([k]) => !reserved.has(k));

/** `entry` with its settings replaced by `next`: reserved keys keep their places, and the settings fill the places
 * settings had, in order, with any extra ones after. */
export function withSettings(entry: JsonObject, reserved: ReadonlySet<string>, next: Pairs): JsonObject {
  const out: JsonObject = {};
  const queue = [...next];
  for (const [k, v] of Object.entries(entry)) {
    if (reserved.has(k)) own(out, k, v);
    else {
      const n = queue.shift();
      if (n) own(out, n[0], n[1]);
    }
  }
  for (const [k, v] of queue) own(out, k, v);
  return out;
}

/** A value as text in a field: a string as itself, nothing as "", anything else as JSON. */
export const shown = (v: Json | undefined): string => (typeof v === "string" ? v : v === undefined ? "" : JSON.stringify(v));
