import { dictOf, getAt, pointer, type Json, type JsonObject, type PatchOp } from "@ccedit/core";
import { setIn } from "./ops.ts";
import { objectOf, pairsOf } from "./pairs.ts";

/** What to make of the fresh value at a place (undefined: remove it). */
export type Build = (fresh: Json | undefined) => Json | undefined;
type Run = (action: () => Promise<unknown>) => Promise<boolean>;
type Commit = (build: (card: JsonObject) => PatchOp[], label: string) => Promise<void>;

/**
 * One place in the card, written from the fresh card. `edit` is a buffered field's commit (it never flushes); `act`
 * is a click's or a select's (it commits pending typing first). `at(key)` is the place of `key` inside this one: an
 * edit there rewrites this object in place, and an object it leaves empty is removed, up the chain.
 */
export interface Writer {
  readonly path: string;
  readonly run: Run;
  edit(build: Build, label: string): Promise<unknown>;
  act(build: Build, label: string): Promise<unknown>;
  at(key: string): Writer;
}

/** `fresh` (an object, or anything else read as {}) with `key` set to what `build` makes of its value, in place.
 * Undefined removes the key; an object left empty is undefined. When there is nothing to remove or add, `fresh` is
 * returned unchanged. */
export function setKey(fresh: Json | undefined, key: string, build: Build): Json | undefined {
  const o = dictOf(fresh);
  const has = Object.hasOwn(o, key);
  const next = build(has ? o[key] : undefined);
  if (!has && next === undefined) return fresh; // nothing to remove or add: a no-op edit removes nothing
  const pairs: [string, Json][] = [];
  for (const [k, v] of Object.entries(o)) {
    if (k !== key) pairs.push([k, v]);
    else if (next !== undefined) pairs.push([k, next]);
  }
  if (!has && next !== undefined) pairs.push([key, next]);
  return objectOf(pairs);
}

/** A writer at `path` whose edits go through `edit`. Exported for tests; tabs use writerFor. */
export function writerFromEdit(path: string, edit: (build: Build, label: string) => Promise<unknown>, run: Run): Writer {
  return {
    path, run, edit,
    act: (build, label) => run(() => edit(build, label)),
    at: (key) => writerFromEdit(path + pointer(key), (build, label) => edit((fresh) => setKey(fresh, key, build), label), run),
  };
}

/** The writer of `segs` (from the card root, e.g. ["data", "picture_prompt"]). */
export function writerFor(commit: Commit, run: Run, segs: readonly string[]): Writer {
  const at = pointer(...segs);
  return writerFromEdit(at, (build, label) => commit((card) => setIn(card, segs, build(getAt(card, at))), label), run);
}

/** The `index`th entry (shown as `name`) of the object `parent` writes, found by position in the fresh card, so a
 * rename in the same flush can't send an edit to the old key. Its edits never remove it: emptied, it is {}. */
export function atIndex(parent: Writer, index: number, name: string): Writer {
  return writerFromEdit(parent.path + pointer(name), (build, label) => parent.edit((fresh) => {
    const pairs = pairsOf(fresh);
    if (index >= pairs.length) return fresh;
    return objectOf(pairs.map(([k, v], j) => [k, j === index ? build(v) ?? {} : v]));
  }, label), parent.run);
}

/** The `index`th item of the list `parent` writes. Its edits never remove it: emptied, it is {}. */
export function atItem(parent: Writer, index: number): Writer {
  return writerFromEdit(parent.path + pointer(index), (build, label) => parent.edit((fresh) => {
    if (!Array.isArray(fresh) || index >= fresh.length) return fresh;
    return fresh.map((v, j) => (j === index ? build(v) ?? {} : v));
  }, label), parent.run);
}
