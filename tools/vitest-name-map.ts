// A NameMap (packages/core/src/name-map.ts) is the map the readers give for `Binaries.assets` (phase 19). It keeps its
// entries under derived keys, so toEqual would compare those, and never find it equal to a Map. Here a NameMap equals
// a Map or another NameMap with the same entries, as toEqual compares two Maps (the order not counted: a test of the
// order compares the keys).
import { expect } from "vitest";
import { NameMap } from "../packages/core/src/name-map.ts";

type MapLike = ReadonlyMap<unknown, unknown>;
const mapLike = (x: unknown): x is MapLike => x instanceof NameMap || x instanceof Map;

expect.addEqualityTesters([
  function nameMapEquals(this: { equals: (a: unknown, b: unknown) => boolean }, a: unknown, b: unknown): boolean | undefined {
    if (!(a instanceof NameMap) && !(b instanceof NameMap)) return undefined;
    if (!mapLike(a) || !mapLike(b) || a.size !== b.size) return false;
    for (const [key, value] of a) if (!b.has(key) || !this.equals(value, b.get(key))) return false;
    return true;
  },
]);
