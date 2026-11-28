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
/** The deepest nesting ccedit takes (the reference's MAX_DEPTH): the value is level 1, and each array or object inside
 * it adds one. The walks below walk a value as a tree only this deep. */
export const MAX_DEPTH = 1000;

/**
 * Whether JSON text nests brackets deeper than `max` (the reference's textTooDeep, cbab27a json.ts; packages/CHOICES.md,
 * "Nesting"; RESULT.audit5 M10): a scan that skips strings and their escapes, so it decides before any parse and
 * whether or not the text is valid JSON. A key given twice whose first value nests too deeply is too deep, though
 * JSON.parse keeps only the last. A string starts at a `"` and takes a backslash with the character after it until an
 * unescaped `"` closes it; one that reaches the end of the text runs to the end, so no bracket after its quote counts.
 * Linear time, with no regular expression (V8's matcher overflows on a string of about 10 million characters).
 */
export function textTooDeep(text: string, max: number = MAX_DEPTH): boolean {
  const n = text.length;
  let d = 0, i = 0;
  while (i < n) {
    const c = text.charCodeAt(i);
    if (c === 0x22) { // "
      let k = i + 1;
      while (k < n) {
        const ch = text.charCodeAt(k);
        if (ch === 0x5c) k += 2; // a backslash and the character after it (at the end, k passes n: unterminated)
        else if (ch === 0x22) break;
        else k++;
      }
      if (k >= n) return false; // unterminated: the rest of the text is the string
      i = k + 1;
      continue;
    } else if (c === 0x5b || c === 0x7b) { // [ {
      if (++d > max) return true;
    } else if (c === 0x5d || c === 0x7d) { // ] }
      d--;
    }
    i++;
  }
  return false;
}

/**
 * The most values a walk looks at while it takes its value for a tree (the reference's TREE_WALK_VISITS, cbab27a): the
 * items and values of every array and object it enters, counted each time it enters one. A value parsed from JSON is
 * a tree, and such a walk keeps one frame for each level and nothing for each array or object (phase 18 §2.5). Only a
 * value built in code holds one array or object in two places, and a walk that knows nothing of what it has seen then
 * reads it once for each place: a time that doubles with each level, or a large array's size times the places that
 * hold it. So a tree walk counts what it looks at and, past this number, starts again as the walk that remembers each
 * array or object. A card within ccedit's size limit holds fewer values, so its walks never remember.
 */
export const TREE_WALK_VISITS = 2 ** 22;

const isNested = (c: unknown): c is object => typeof c === "object" && c !== null;
const children = (x: object): ArrayLike<unknown> => (Array.isArray(x) ? x : Object.values(x));

/**
 * Whether a value nests arrays and objects deeper than `max` levels (the value itself is level 1). Iterative, so it
 * never overflows the stack; a cycle counts as too deep. It walks the value as a tree, with one frame for each level
 * (at most `max` of them) and nothing kept for each array or object. A value that holds one in two places gets the
 * same answer, since the depth is that of the longest path; past TREE_WALK_VISITS, tooDeepShared answers.
 */
export function tooDeep(v: unknown, max: number = MAX_DEPTH): boolean {
  if (!isNested(v)) return false;
  if (1 > max) return true;
  const lists: ArrayLike<unknown>[] = [children(v)];
  const at: number[] = [0];
  let looked = lists[0]!.length;
  if (looked > TREE_WALK_VISITS) return tooDeepShared(v, max);
  while (lists.length > 0) {
    const top = lists.length - 1;
    const list = lists[top]!;
    const n = list.length;
    let i = at[top]!;
    let child: object | undefined;
    while (i < n) {
      const c = list[i++];
      if (isNested(c)) {
        child = c;
        break;
      }
    }
    if (child === undefined) {
      lists.pop();
      at.pop();
      continue;
    }
    at[top] = i;
    if (lists.length + 1 > max) return true; // the child's level
    const inside = children(child);
    if (inside.length === 0) continue;
    if ((looked += inside.length) > TREE_WALK_VISITS) return tooDeepShared(v, max);
    lists.push(inside);
    at.push(0);
  }
  return false;
}

/**
 * tooDeep for a value that may hold one array or object in many places: one reached again is walked again only when
 * reached deeper than before, so a shared part costs no more than `max` visits. It keeps an entry for each.
 */
export function tooDeepShared(v: unknown, max: number = MAX_DEPTH): boolean {
  if (!isNested(v)) return false;
  const seen = new Map<object, number>();
  const stack: [object, number][] = [[v, 1]];
  while (stack.length > 0) {
    const [x, d] = stack.pop()!;
    if (d > max) return true;
    if ((seen.get(x) ?? 0) >= d) continue;
    seen.set(x, d);
    for (const c of Array.isArray(x) ? x : Object.values(x)) if (isNested(c)) stack.push([c, d + 1]);
  }
  return false;
}

/** An array or object clone copies itself: an array of the realm's Array, or an object whose prototype is
 * Object.prototype or null. Anything else (a Date, a Map, a typed array, a boxed value, a class's instance, an array
 * or object of another realm) is left to structuredClone. */
const plainArray = (x: object): x is unknown[] => Array.isArray(x) && Object.getPrototypeOf(x) === Array.prototype;
function plainObject(x: object): x is Record<string, unknown> {
  const proto = Object.getPrototypeOf(x);
  return proto === Object.prototype || proto === null;
}
const GIVE_UP = Symbol("give up");

/**
 * A deep copy, as structuredClone makes it (ccedit's clone was structuredClone): own enumerable string keys in their
 * order, an undefined value kept, a hole kept, `__proto__` an ordinary key, a getter's value read once. Iterative,
 * with one frame for each level and nothing for each array or object; a copied array is made at its length and filled
 * by index (one grown by `push` keeps room for 17 items: 150 bytes for an array of one).
 *
 * It copies a tree. A value built in code that holds one array or object in two places gets two copies of it (the
 * same value, as JSON writes it; structuredClone gave one). structuredClone copies the value instead, and throws as it
 * throws, when it holds what JSON has no form for (a function, a symbol, an object other than a plain one), when it
 * is nested deeper than MAX_DEPTH (a cycle is), or past TREE_WALK_VISITS values looked at (one array or object held
 * in many places). An array's own keys that are no index are not copied (structuredClone copied them).
 */
export function clone<T>(v: T): T {
  if (!isNested(v)) {
    if (typeof v === "function" || typeof v === "symbol") return structuredClone(v);
    return v;
  }
  const out = treeClone(v);
  return out === GIVE_UP ? structuredClone(v) : (out as T);
}

function treeClone(v: object): unknown {
  // One frame for each level: the array or object, its keys (null for an array), the copy being filled and the next
  // index. The frames are written by index, so no array is grown by `push`.
  const srcs: object[] = [];
  const names: (string[] | null)[] = [];
  const dsts: object[] = [];
  const at: number[] = [];
  let depth = 0;
  let looked = 0;
  /** A copy of `x` with nothing in it yet, put on the stack; GIVE_UP for what structuredClone must copy. */
  const open = (x: object): object | typeof GIVE_UP => {
    if (depth >= MAX_DEPTH) return GIVE_UP;
    let keys: string[] | null;
    let dst: object;
    if (plainArray(x)) {
      keys = null;
      dst = new Array<unknown>(x.length);
      looked += x.length;
    } else if (!Array.isArray(x) && plainObject(x)) {
      keys = Object.keys(x);
      dst = {};
      looked += keys.length;
    } else return GIVE_UP;
    if (looked > TREE_WALK_VISITS) return GIVE_UP;
    srcs[depth] = x;
    names[depth] = keys;
    dsts[depth] = dst;
    at[depth] = 0;
    depth++;
    return dst;
  };
  const root = open(v);
  if (root === GIVE_UP) return GIVE_UP;
  while (depth > 0) {
    const top = depth - 1;
    const src = srcs[top]!;
    const keys = names[top]!;
    const dst = dsts[top]!;
    const n = keys === null ? (src as unknown[]).length : keys.length;
    let i = at[top]!;
    let opened = false;
    while (i < n && !opened) {
      let x: unknown;
      let k: string | number;
      if (keys === null) {
        k = i++;
        x = (src as unknown[])[k];
        if (x === undefined && !(k in src)) continue; // a hole stays a hole
      } else {
        k = keys[i++]!;
        x = (src as Record<string, unknown>)[k];
      }
      let c: unknown = x;
      if (isNested(x)) {
        at[top] = i;
        const made = open(x);
        if (made === GIVE_UP) return GIVE_UP;
        c = made;
        opened = true;
      } else if (typeof x === "function" || typeof x === "symbol") return GIVE_UP;
      if (keys === null) (dst as unknown[])[k as number] = c;
      else if (k === "__proto__") Object.defineProperty(dst, k, { value: c, enumerable: true, writable: true, configurable: true });
      else (dst as Record<string, unknown>)[k] = c;
    }
    if (!opened) {
      depth--;
      srcs[depth] = dsts[depth] = undefined as unknown as object; // let go of what is done
    }
  }
  return root;
}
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

/**
 * Structural equality of JSON values; object key order and undefined-valued keys are ignored. Two arrays are equal
 * when they have one length and each item of the first that is not a hole equals the second's item there; two
 * objects when each key of either names equal values in both (a key one of them lacks reads as that object reads it).
 *
 * Iterative, with one frame for each level and nothing for each array or object. Past MAX_DEPTH levels (a pair of
 * cycles goes on for ever) deepEqualByRecursion, the walk it replaced, answers from the start, as it answered.
 */
export function deepEqual(a: unknown, b: unknown): boolean {
  // One frame for each level: the two arrays or objects, the keys to compare (null for arrays), and the next index.
  const xs: unknown[] = [];
  const ys: unknown[] = [];
  const names: (string[] | null)[] = [];
  const at: number[] = [];
  let deep = false;
  /** Whether two values can still be equal: a pair of arrays or of objects is put on the stack to be compared. */
  const open = (x: unknown, y: unknown): boolean => {
    if (x === y) return true;
    let keys: string[] | null;
    if (Array.isArray(x) || Array.isArray(y)) {
      if (!Array.isArray(x) || !Array.isArray(y) || x.length !== y.length) return false;
      keys = null;
    } else if (isObject(x) && isObject(y)) {
      // The keys of the first, then those of the second that the first has not (as a Set of both kept them).
      keys = Object.keys(x);
      for (const k of Object.keys(y)) if (!Object.prototype.propertyIsEnumerable.call(x, k)) keys.push(k);
    } else return false;
    if (xs.length >= MAX_DEPTH) {
      deep = true;
      return false;
    }
    xs.push(x);
    ys.push(y);
    names.push(keys);
    at.push(0);
    return true;
  };
  if (!open(a, b)) return deep ? deepEqualByRecursion(a, b) : false;
  while (xs.length > 0) {
    const top = xs.length - 1;
    const keys = names[top]!;
    const x = xs[top] as Record<string | number, unknown>;
    const n = keys === null ? (x as unknown as unknown[]).length : keys.length;
    let i = at[top]!;
    if (keys === null) while (i < n && x[i] === undefined && !(i in x)) i++; // a hole in the first is not compared
    if (i >= n) {
      xs.pop();
      ys.pop();
      names.pop();
      at.pop();
      continue;
    }
    at[top] = i + 1;
    const k = keys === null ? i : keys[i]!;
    if (!open(x[k], (ys[top] as Record<string | number, unknown>)[k])) return deep ? deepEqualByRecursion(a, b) : false;
  }
  return true;
}

/** deepEqual as it was (f39132f), recursive; kept for values nested deeper than MAX_DEPTH. */
export function deepEqualByRecursion(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((x, i) => deepEqualByRecursion(x, b[i]));
  }
  if (isObject(a) && isObject(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) if (!deepEqualByRecursion(a[k], b[k])) return false;
    return true;
  }
  return false;
}
