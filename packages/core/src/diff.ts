import { clone, deepEqual, isIdLike, isObject, type Json } from "./json.ts";
import { getAt, parsePointer, pointer, type PatchOp } from "./patch.ts";

/** One difference: the value at `path` (a JSON Pointer into the first document) is `before` there and `after` in
 * the second. `undefined` means the key or item is absent on that side. */
export interface DiffEntry {
  path: string;
  before: Json | undefined;
  after: Json | undefined;
}

/** The arrays whose items are lorebook entries, matched by `id` instead of by index (card and standalone book). */
const ENTRY_ARRAYS = new Set(["/data/character_book/entries", "/data/entries"]);

/** The differences from `a` to `b` at the deepest differing object key or array index. Lorebook entries are matched
 * by `id`, so an inserted entry shows as one added entry, not as every later entry changed.
 *
 * The entries come in an order that can be taken one after another (see takeDiff): within an array, changed items
 * first, then removed items from the end backwards, then added items from the front. */
export function diff(a: Json, b: Json): DiffEntry[] {
  const out: DiffEntry[] = [];
  walk("", a, b, out);
  return out;
}

function walk(path: string, a: Json, b: Json, out: DiffEntry[]): void {
  if (deepEqual(a, b)) return;
  if (isObject(a) && isObject(b)) {
    for (const key of Object.keys(a)) {
      const at = path + pointer(key);
      if (!Object.hasOwn(b, key)) out.push({ path: at, before: a[key], after: undefined });
      else walk(at, a[key]!, b[key]!, out);
    }
    for (const key of Object.keys(b)) if (!Object.hasOwn(a, key)) out.push({ path: path + pointer(key), before: undefined, after: b[key] });
    return;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (ENTRY_ARRAYS.has(path) && byId(path, a, b, out)) return;
    const common = Math.min(a.length, b.length);
    for (let i = 0; i < common; i++) walk(path + pointer(i), a[i]!, b[i]!, out);
    for (let i = a.length - 1; i >= common; i--) out.push({ path: path + pointer(i), before: a[i], after: undefined });
    for (let i = common; i < b.length; i++) out.push({ path: path + pointer(i), before: undefined, after: b[i] });
    return;
  }
  out.push({ path, before: a, after: b });
}

/** A key for an entry's id, keeping 1 and "1" apart; undefined when the item has no usable id. */
const idKey = (item: Json): string | undefined => (isObject(item) && isIdLike(item.id) ? `${typeof item.id}:${String(item.id)}` : undefined);

function ids(items: Json[]): string[] | undefined {
  const keys = items.map(idKey);
  if (keys.some((k) => k === undefined)) return undefined;
  const list = keys as string[];
  return new Set(list).size === list.length ? list : undefined;
}

/** Lorebook entries matched by id. Returns false (so the caller diffs by index) when an id is missing or repeated on
 * either side; when the entries both sides share are in another order, the whole array is one difference. */
function byId(path: string, a: Json[], b: Json[], out: DiffEntry[]): boolean {
  const ka = ids(a);
  const kb = ids(b);
  if (!ka || !kb) return false;
  const inB = new Map(kb.map((k, i) => [k, i]));
  const inA = new Set(ka);
  const sharedA = ka.filter((k) => inB.has(k));
  const sharedB = kb.filter((k) => inA.has(k));
  if (sharedA.some((k, i) => k !== sharedB[i])) {
    out.push({ path, before: a, after: b });
    return true;
  }
  ka.forEach((k, i) => {
    const j = inB.get(k);
    if (j !== undefined) walk(path + pointer(i), a[i]!, b[j]!, out);
  });
  for (let i = ka.length - 1; i >= 0; i--) if (!inB.has(ka[i]!)) out.push({ path: path + pointer(i), before: a[i], after: undefined });
  kb.forEach((k, j) => {
    if (!inA.has(k)) out.push({ path: path + pointer(j), before: undefined, after: b[j] });
  });
  return true;
}

/** The ops that make `base` hold `entry.after` at `entry.path` (or not hold it, when `after` is undefined).
 * An item added to an array is inserted at its index, or appended when the array has become shorter.
 *
 * To take several entries of one diff, compute each one's ops against the document with the earlier entries' ops
 * already applied, in the order diff gave them: paths are positions in the first document as it is changed in
 * that order. Taking a single entry is always safe; after it, diff again for the rest. */
export function takeDiff(base: Json, entry: DiffEntry): PatchOp[] {
  const segs = parsePointer(entry.path);
  const last = segs.at(-1);
  if (last === undefined) throw new Error("takeDiff cannot replace the whole document");
  const parent = getAt(base, pointer(...segs.slice(0, -1)));
  if (Array.isArray(parent)) {
    const index = Number(last);
    if (entry.after === undefined) return index < parent.length ? [{ op: "remove", path: entry.path }] : [];
    if (entry.before !== undefined && index < parent.length) return [{ op: "replace", path: entry.path, value: clone(entry.after) }];
    const at = index <= parent.length ? entry.path : pointer(...segs.slice(0, -1), "-");
    return [{ op: "add", path: at, value: clone(entry.after) }];
  }
  if (entry.after === undefined) return [{ op: "remove", path: entry.path }];
  return [{ op: "add", path: entry.path, value: clone(entry.after) }];
}
