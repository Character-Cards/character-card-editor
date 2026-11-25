import { deepEqual, isObject, type Json, type JsonObject } from "../json.ts";
import { getAt, parsePointer, pointer } from "../patch.ts";
import { keepOriginal, type Recorder } from "../recorder.ts";
import { REWRITTEN_ON_EXPORT } from "../written-v3.ts";

/** Containers made as lists when a kept value's container is missing (any other is made as an object). */
const ARRAYS = new Set(["scripts"]);

/** Pointers in document order: array indexes compared as numbers, so kept script 1 goes in before kept script 3. */
function byPlace(a: string, b: string): number {
  const x = parsePointer(a);
  const y = parsePointer(b);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    if (x[i] === y[i]) continue;
    const m = Number(x[i]);
    const n = Number(y[i]);
    return /^\d+$/.test(x[i]!) && /^\d+$/.test(y[i]!) ? m - n : x[i]! < y[i]! ? -1 : 1;
  }
  return x.length - y.length;
}

/** Where a holder's own `extensions.ccedit` sits (recorder.ts ownNamespace): the card's (or a standalone lorebook's)
 * data, the card's book, and an entry of either. "*" is an entry index: a list index only (`/^\d+$/`), so an object
 * keyed like one (`/data/entries/foo/…`) is not an entry. */
const OWN_ROOTS: readonly (readonly string[])[] = [
  ["data", "extensions", "ccedit"],
  ["data", "character_book", "extensions", "ccedit"],
  ["data", "character_book", "entries", "*", "extensions", "ccedit"],
  ["data", "entries", "*", "extensions", "ccedit"],
];
/** Whether the pointer's segments lead into one of those namespaces. An `extensions`/`ccedit` pair deeper in a
 * third-party extension (`/data/extensions/myapp/extensions/ccedit`) is that application's, not the editor's. */
const inOwnNamespace = (segs: readonly string[]) =>
  OWN_ROOTS.some((root) => segs.length >= root.length && root.every((r, i) => (r === "*" ? /^\d+$/.test(segs[i]!) : r === segs[i])));

/** Put `value` at `at` (a V4 pointer into `doc`), making its container when only that is missing.
 * An array item is inserted at its index. "same": the value is already there. */
function place(doc: JsonObject, at: string, value: Json): "placed" | "same" | "no" {
  const segs = parsePointer(at);
  if (segs[0] !== "data" || segs.length < 2) return "no";
  // The editor's own namespace is not a V4 place; only an input's own ccedit.v4 is kept there (and comes back).
  // Any holder's (the book's, an entry's) own namespace counts, not only the card's.
  if (inOwnNamespace(segs) && !(segs.length === 4 && segs[1] === "extensions" && segs[2] === "ccedit" && segs[3] === "v4")) return "no";
  const last = segs.pop()!;
  let pending: { holder: JsonObject; key: string; made: Json } | undefined;
  let parent: Json = doc;
  for (const [i, seg] of segs.entries()) {
    const next: Json | undefined = Array.isArray(parent) ? parent[Number(seg)] : isObject(parent) ? (Object.hasOwn(parent, seg) ? parent[seg] : undefined) : undefined;
    if (next !== undefined) {
      parent = next;
      continue;
    }
    // Only the value's own container is made (a card whose variables or scripts all had to be kept has none).
    if (!isObject(parent) || seg === "__proto__" || i !== segs.length - 1) return "no";
    const made: Json = ARRAYS.has(seg) ? [] : {};
    pending = { holder: parent, key: seg, made };
    parent = made;
  }
  if (Array.isArray(parent)) {
    const index = Number(last);
    // Only a kept-script list takes an insert; any other array is the V3 card's own field, so its place is taken.
    if (segs.length !== 2 || !ARRAYS.has(segs[1]!) || !/^\d+$/.test(last) || index > parent.length) return "no";
    parent.splice(index, 0, value);
    if (pending) pending.holder[pending.key] = pending.made;
    return "placed";
  }
  if (!isObject(parent) || last === "__proto__") return "no";
  if (Object.hasOwn(parent, last)) return deepEqual(parent[last], value) ? "same" : "no";
  parent[last] = value;
  if (pending) pending.holder[pending.key] = pending.made;
  return "placed";
}

/** A `talkativeness` or `depth_prompt.depth` the export clamped or floored, kept as it was: put back over the written
 * value when that is exactly what the export writes for it (so a V3 application's own edit is not overwritten). */
function unclamped(doc: JsonObject, at: string, value: Json): "placed" | undefined {
  const written = REWRITTEN_ON_EXPORT[at];
  if (written === undefined || typeof value !== "number" || !Number.isFinite(value)) return undefined;
  const segs = parsePointer(at);
  const key = segs.pop()!;
  const parent = getAt(doc, pointer(...segs));
  if (!isObject(parent) || !Object.hasOwn(parent, key) || parent[key] !== written(value)) return undefined;
  parent[key] = value;
  return "placed";
}

/**
 * The values a V3 export kept under `data.extensions.ccedit.v4` (by V4 pointer; down/down.ts) put back into the
 * lifted document, and the map removed. A value that can't go back (its place is gone, or a V3 application wrote
 * something else there) is kept in extensions.ccedit.original as a loss. `kind` decides the key base of that map.
 */
export function restoreKeptV4(doc: JsonObject, kind: "card" | "lorebook", rec: Recorder): void {
  const data = doc.data;
  if (!isObject(data) || !isObject(data.extensions)) return;
  const own = data.extensions.ccedit;
  if (!isObject(own) || !Object.hasOwn(own, "v4")) return;
  const kept = own.v4!;
  delete own.v4;
  if (!Object.keys(own).length) delete data.extensions.ccedit;
  const keptPath = `/data${pointer("extensions", "ccedit", "v4")}`;
  const base = kind === "card" ? keptPath : keptPath.slice("/data".length);
  if (!isObject(kept)) {
    keepOriginal(data, base, kept);
    rec.add({ step: "kept-v4", kind: "loss", path: keptPath, before: kept, after: undefined, specRef: "§4.3",
      message: "extensions.ccedit.v4 wasn't an object; it is kept in extensions.ccedit.original." });
    return;
  }
  for (const at of Object.keys(kept).sort(byPlace)) {
    const value = kept[at]!;
    const done = unclamped(doc, at, value) ?? place(doc, at, structuredClone(value));
    if (done === "no") {
      keepOriginal(data, `${base}${pointer(at)}`, value);
      rec.add({ step: "kept-v4", kind: "loss", path: at, before: value, after: getAt(doc, at),
        specRef: "§4.3", message: "A value a V3 export kept for V4 has no place to go back to (or something else is there now); it is kept in extensions.ccedit.original." });
    } else if (done === "placed") {
      rec.add({ step: "kept-v4", kind: "mechanical", path: at, before: undefined, after: value, specRef: "CHANGES_V4 §12",
        message: "A value V3 has no place for came back from extensions.ccedit.v4, where the V3 export kept it." });
    }
  }
}
