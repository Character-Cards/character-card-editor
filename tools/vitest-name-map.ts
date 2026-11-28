// A NameMap (packages/core/src/name-map.ts) is the map the readers give for `Binaries.assets` (phase 19). It keeps its
// entries under derived keys, so toEqual would compare those, and never find it equal to a Map. Here a NameMap equals
// a Map or another NameMap with the same entries, as toEqual compares two Maps (the order not counted: a test of the
// order compares the keys). The values are compared with the testers given; under toStrictEqual (whose testers
// include typeEquality) strictly, so a Buffer is no Uint8Array there, and both maps must be of one class.
import { expect } from "vitest";
import { NameMap } from "../packages/core/src/name-map.ts";

type Tester = (this: Context, a: unknown, b: unknown, customTesters: Tester[]) => boolean | undefined;
interface Context { equals: (a: unknown, b: unknown, customTesters?: Tester[], strictCheck?: boolean) => boolean }
type MapLike = ReadonlyMap<unknown, unknown>;
const mapLike = (x: unknown): x is MapLike => x instanceof NameMap || x instanceof Map;

const nameMapEquals: Tester = function (a, b, customTesters) {
  if (!(a instanceof NameMap) && !(b instanceof NameMap)) return undefined;
  if (!mapLike(a) || !mapLike(b) || a.size !== b.size) return false;
  // A tester isn't told the strict flag; toStrictEqual is the matcher that adds typeEquality to the testers.
  const strict = customTesters.some((t) => t.name === "typeEquality");
  if (strict && Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  for (const [key, value] of a) if (!b.has(key) || !this.equals(value, b.get(key), customTesters, strict)) return false;
  return true;
};

expect.addEqualityTesters([nameMapEquals as never]);
