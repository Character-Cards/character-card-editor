import { clone, deepEqual, getAt, isObject, pointer, type Json, type JsonObject, type PatchOp } from "@ccedit/core";

/**
 * The op that sets the value at `segs` (from the card root, e.g. ["data", "license", "url"]) to `value`, or removes it
 * when `value` is undefined, as ONE op on the top-level field (`segs[0]/segs[1]`): objects on the way are created
 * when missing, and an object the removal leaves empty is removed with it. No op when nothing changes.
 */
export function setIn(card: JsonObject, segs: readonly string[], value: Json | undefined): PatchOp[] {
  if (segs.length < 2) throw new Error("setIn needs at least a field under the card's root object.");
  const top = pointer(...segs.slice(0, 2));
  const current = getAt(card, top);
  let next: Json | undefined;
  if (segs.length === 2) next = value;
  else {
    const root: JsonObject = isObject(current) ? clone(current) : {};
    const chain: JsonObject[] = [root];
    for (const seg of segs.slice(2, -1)) {
      const holder = chain[chain.length - 1]!;
      const child = holder[seg];
      const obj: JsonObject = isObject(child) ? child : {};
      holder[seg] = obj;
      chain.push(obj);
    }
    const last = segs[segs.length - 1]!;
    if (value === undefined) delete chain[chain.length - 1]![last];
    else chain[chain.length - 1]![last] = value;
    // Prune objects emptied along the path, leaf first.
    for (let i = chain.length - 1; i > 0; i--) {
      if (Object.keys(chain[i]!).length > 0) break;
      delete chain[i - 1]![segs[i + 1]!];
    }
    next = Object.keys(root).length === 0 ? undefined : root;
  }
  if (next === undefined) return current === undefined ? [] : [{ op: "remove", path: top }];
  return current !== undefined && deepEqual(current, next) ? [] : [{ op: "add", path: top, value: next }];
}

/**
 * The op that sets the value at `segs` to `value` (undefined removes it), touching as little as it can: the leaf
 * itself when its object exists, else the first missing object (made with the value inside). A removal takes with it
 * the objects it leaves empty, but never the first `keep` levels (["data", "localizations", tag] with keep 3 keeps
 * the locale, even empty). No op when nothing changes.
 */
export function setDeep(card: JsonObject, segs: readonly (string | number)[], value: Json | undefined, keep: number): PatchOp[] {
  const at = (n: number) => getAt(card, pointer(...segs.slice(0, n)));
  if (value === undefined) {
    if (at(segs.length) === undefined) return [];
    let t = segs.length;
    while (t - 1 > keep) {
      const holder = at(t - 1);
      if (!isObject(holder) || Object.keys(holder).length !== 1) break;
      t--;
    }
    return [{ op: "remove", path: pointer(...segs.slice(0, t)) }];
  }
  // The deepest container that exists: segs[k] is written into at(k).
  let k = segs.length - 1;
  const isContainer = (v: Json | undefined) => isObject(v) || Array.isArray(v);
  while (k > 0 && !isContainer(at(k))) k--;
  if (k === segs.length - 1) {
    const current = at(segs.length);
    return current !== undefined && deepEqual(current, value) ? [] : [{ op: "add", path: pointer(...segs), value }];
  }
  let nested: Json = value;
  for (let i = segs.length - 1; i > k; i--) nested = { [String(segs[i])]: nested };
  return [{ op: "add", path: pointer(...segs.slice(0, k + 1)), value: nested }];
}
