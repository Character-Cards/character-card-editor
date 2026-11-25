/** JSON values and the shape helpers the V4 converter needs. Each helper mirrors one in card_v4.py. */
export type Json = null | boolean | number | string | Json[] | JsonObject;
export type JsonObject = { [key: string]: Json };

export const isObject = (v: unknown): v is JsonObject => typeof v === "object" && v !== null && !Array.isArray(v);
/** dict_of: the value if it is an object, else a new empty one. */
export const dictOf = (v: unknown): JsonObject => (isObject(v) ? v : {});
/** listed: the value if it is an array, else a new empty one. */
export const listed = (v: unknown): Json[] => (Array.isArray(v) ? (v as Json[]) : []);
/** string(): a string trimmed; anything else "". */
export const string = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
export const clone = <T>(v: T): T => structuredClone(v);
/** An id V3 and V4 accept: a string, or a whole number (Python's int, not bool). `nonEmpty` (phase 13,
 * extras): the empty string is no id. */
export const isIdLike = (v: unknown, nonEmpty = false): v is string | number =>
  (typeof v === "string" && !(nonEmpty && v === "")) || (typeof v === "number" && Number.isInteger(v));

/** Python truthiness of a JSON value (for `a or b`). */
export function pyTruthy(v: unknown): boolean {
  if (v === null || v === undefined || v === false || v === 0 || v === "") return false;
  if (Array.isArray(v)) return v.length > 0;
  if (isObject(v)) return Object.keys(v).length > 0;
  return true;
}

/** Set an own data property, even for the key `__proto__` (a plain assignment would set the prototype instead). */
export function own(target: JsonObject, key: string, value: Json): void {
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
}

/** without_nulls (§2.3): nulls dropped at any depth; an `extensions` value is another application's, left as is. */
export function withoutNulls(value: Json): Json {
  if (Array.isArray(value)) return value.filter((v) => v !== null).map(withoutNulls);
  if (isObject(value)) {
    const out: JsonObject = {};
    for (const [k, v] of Object.entries(value)) {
      if (k === "extensions") own(out, k, v);
      else if (v !== null) own(out, k, withoutNulls(v));
    }
    return out;
  }
  return value;
}

export const INDEXED_LISTS = ["alternate_greetings", "group_only_greetings"] as const;
const isIndexed = (k: string): boolean => (INDEXED_LISTS as readonly string[]).includes(k);
const nullsToEmpty = (v: Json[]): Json[] => v.map((x) => (x === null ? "" : x));

/** indexed_nulls: in each locale, a null item of a list that follows the card's by index becomes "" (§2.3). */
export function indexedNulls(locales: Json | undefined): Json | undefined {
  if (!isObject(locales)) return locales;
  const out: JsonObject = {};
  for (const [tag, found] of Object.entries(locales)) {
    if (!isObject(found)) {
      own(out, tag, found);
      continue;
    }
    const loc: JsonObject = { ...found };
    for (const key of INDEXED_LISTS) {
      const v = loc[key];
      if (Array.isArray(v)) loc[key] = nullsToEmpty(v);
    }
    const meta = loc.meta;
    if (isObject(meta) && isObject(meta.base_hashes)) {
      const hashes: JsonObject = {};
      for (const [k, v] of Object.entries(meta.base_hashes)) own(hashes, k, isIndexed(k) && Array.isArray(v) ? nullsToEmpty(v) : v);
      loc.meta = { ...meta, base_hashes: hashes };
    }
    own(out, tag, loc);
  }
  return out;
}

/** Structural equality of JSON values; object key order and undefined-valued keys are ignored. */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((x, i) => deepEqual(x, b[i]));
  }
  if (isObject(a) && isObject(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) if (!deepEqual(a[k], b[k])) return false;
    return true;
  }
  return false;
}
