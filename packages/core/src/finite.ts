// Numbers that are not finite (packages/CHOICES.md, "Conversion, numbers", "Validation, numbers"). NaN and the
// infinities have no JSON form: JSON text such as `1e400` parses to Infinity, and code can hand in NaN. A converter
// reads each as absent (`null`), reports it at its own pointer and keeps the original; validate reports each; a
// writer refuses them (write.ts).
import { MAX_DEPTH, TREE_WALK_VISITS } from "./json.ts";

/** At most this many are read; past it the input is refused (the reference's MAX_NON_FINITE): each reported pointer
 * costs as much as the value is deep. */
export const MAX_NON_FINITE = 1000;
/** At most this many characters of pointers to them, in UTF-16 units, each token counting its length and one (the
 * reference's MAX_NON_FINITE_CHARS, dcf1632): a long key repeats in every pointer below it. */
export const MAX_NON_FINITE_CHARS = 1_000_000;
/** The reference's refusal text, which ccedit's messages quote. */
export const TOO_MANY_NON_FINITE = `more than ${MAX_NON_FINITE} numbers that are not finite, or more than ${MAX_NON_FINITE_CHARS} characters of paths to them`;

type Container = { [key: string]: unknown } | unknown[];
/** A container met by the walk: its parent's index (-1 for the root), its key there, and the characters its pointer's
 * tokens count (each token's length and one; the key unescaped, as the reference counts). */
interface Node { parent: number; key: string; value: Container; chars: number }
/** A second way to reach a container already met (a value built in code shares or cycles; JSON text can't). */
interface Alias { parent: number; key: string; target: number }

const isBad = (v: unknown): v is number => typeof v === "number" && !Number.isFinite(v);
const isContainer = (v: unknown): v is Container => typeof v === "object" && v !== null;
const escape = (k: string): string => k.replaceAll("~", "~0").replaceAll("/", "~1");

/** Sets an own property, even `__proto__`. */
function put(target: Container, key: string, v: unknown): void {
  if (Array.isArray(target)) target[Number(key)] = v;
  else Object.defineProperty(target, key, { value: v, enumerable: true, writable: true, configurable: true });
}

/**
 * The value with each number that is not finite read as `null`, and `report(pointer, original)` called for each, in
 * the order found: the numbers directly in an array or object, in its order, then what its arrays and objects hold,
 * the last of them first. Returns the input itself (no copy) when it holds none; otherwise only the containers on the
 * way to one are copied, so the input is never changed. Returns undefined, and reports nothing, when it holds more
 * than MAX_NON_FINITE, or their pointers more than MAX_NON_FINITE_CHARS characters in all: the caller refuses the
 * input. A container shared by two parents (a value built in code) is reported at the first pointer that reaches it,
 * and every parent gets the same copy, so no such number is left anywhere; a cycle stays a cycle.
 *
 * The value is first walked as a tree (the reference's treePaths, cbab27a), with one frame for each level and nothing
 * kept for each array or object but those above a number that is not finite. Where that walk can't tell that its
 * answer is the one finiteCopyShared gives (deeper than MAX_DEPTH, past TREE_WALK_VISITS values looked at, or an array
 * or object above such a number reached a second time), finiteCopyShared, the walk it replaced, answers.
 */
export function finiteCopy<T>(value: T, report: (pointer: string, original: number) => void): T | undefined {
  if (isBad(value)) {
    report("", value);
    return null as T;
  }
  if (!isContainer(value)) return value;
  const found = treeFound(value);
  if (found === NOT_A_TREE) return finiteCopyShared(value, report);
  if (found === null) return undefined;
  if (found.length === 0) return value;
  // In a tree each array or object above such a number has one place, so a copy is told from the original by
  // identity: the copy of a parent first holds the original child, which is copied the first time it is passed.
  const root: Container = Array.isArray(value) ? value.slice() : { ...value };
  for (const { keys, original } of found) {
    let src: Container = value;
    let dst = root;
    for (let i = 0; i < keys.length - 1; i++) {
      const k = keys[i]!;
      const s = (src as Record<string, unknown>)[k] as Container;
      let d = (dst as Record<string, unknown>)[k] as Container;
      if (d === s) {
        d = Array.isArray(s) ? s.slice() : { ...s };
        put(dst, k, d);
      }
      src = s;
      dst = d;
    }
    put(dst, keys[keys.length - 1]!, null);
    report(keys.map((k) => `/${escape(k)}`).join(""), original);
  }
  return root as T;
}

const NOT_A_TREE = Symbol("not a tree");

/**
 * The numbers that are not finite in a tree, each with the keys of its path, in finiteCopy's order; null past the
 * limits; NOT_A_TREE when finiteCopyShared must answer. One frame for each level: the array or object, its keys (null
 * for an array), the next index to look at (going down from the last), the visit's number, the characters of its
 * pointer, and the key it was reached by. Only the arrays and objects above such a number are remembered (`owner`),
 * at most MAX_NON_FINITE paths of them. Past the limit of characters it walks on without keeping paths: the answer is
 * null only if no array or object above one is reached again, since a shorter path to it could count for less.
 */
function treeFound(v: Container): { keys: string[]; original: number }[] | null | typeof NOT_A_TREE {
  const objs: Container[] = [];
  const names: (string[] | null)[] = [];
  const next: number[] = [];
  const ids: number[] = [];
  const lens: number[] = [];
  const via: string[] = [];
  const owner = new Map<Container, number>();
  let found: { keys: string[]; original: number }[] = [];
  let count = 0;
  let chars = 0;
  let visits = 0;
  let looked = 0;
  let over = false;
  const item = (x: Container, keys: string[] | null, i: number): unknown =>
    keys === null ? (x as unknown[])[i] : (x as Record<string, unknown>)[keys[i]!];

  /** Notes the numbers directly in `x` and puts it on the stack. Returns what ends the walk, if anything does. */
  const enter = (x: Container, key: string, len: number): null | typeof NOT_A_TREE | undefined => {
    if (objs.length >= MAX_DEPTH) return NOT_A_TREE;
    const keys = Array.isArray(x) ? null : Object.keys(x);
    const n = keys === null ? (x as unknown[]).length : keys.length;
    if ((looked += n) > TREE_WALK_VISITS) return NOT_A_TREE;
    if (n === 0) return undefined;
    visits++;
    const top = objs.length;
    objs.push(x);
    names.push(keys);
    ids.push(visits);
    lens.push(len);
    via.push(key);
    let last = -1;
    for (let i = 0; i < n; i++) {
      const y = item(x, keys, i);
      if (isContainer(y)) last = i;
      else if (isBad(y)) {
        // Each array or object above the number belongs to this visit of it, or the value is no tree.
        for (let f = top; f >= 0; f--) {
          const id = owner.get(objs[f]!);
          if (id === ids[f]) break; // and so do the ones above it
          if (id !== undefined) return NOT_A_TREE;
          owner.set(objs[f]!, ids[f]!);
        }
        const k = keys === null ? String(i) : keys[i]!;
        chars += len + k.length + 1;
        if (++count > MAX_NON_FINITE) return null; // each is a different number, so any walk finds as many
        if (chars > MAX_NON_FINITE_CHARS) {
          over = true;
          found = [];
        } else if (!over) {
          const path = via.slice(1);
          path.push(k);
          found.push({ keys: path, original: y });
        }
      }
    }
    next.push(last);
    return undefined;
  };

  let end = enter(v, "", 0);
  if (end !== undefined) return end;
  while (objs.length > 0) {
    const top = objs.length - 1;
    const x = objs[top]!;
    const keys = names[top]!;
    let i = next[top]!;
    while (i >= 0 && !isContainer(item(x, keys, i))) i--;
    if (i < 0) {
      objs.pop();
      names.pop();
      next.pop();
      ids.pop();
      lens.pop();
      via.pop();
      continue;
    }
    next[top] = i - 1;
    const k = keys === null ? String(i) : keys[i]!;
    end = enter(item(x, keys, i) as Container, k, lens[top]! + k.length + 1);
    if (end !== undefined) return end;
  }
  return over ? null : found;
}

/**
 * finiteCopy as it was (f39132f), for any value: each container is visited once and kept with a link to its parent,
 * and a pointer is built only for a number that is found, so memory follows the value's size, not its size times its
 * depth. The characters are counted as the walk goes, from each container's own count.
 */
export function finiteCopyShared<T>(value: T, report: (pointer: string, original: number) => void): T | undefined {
  if (isBad(value)) {
    report("", value);
    return null as T;
  }
  if (!isContainer(value)) return value;

  const nodes: Node[] = [{ parent: -1, key: "", value, chars: 0 }];
  const index = new Map<Container, number>([[value, 0]]);
  const aliases: Alias[] = [];
  const bad: { node: number; key: string; value: number }[] = [];
  const stack: number[] = [0];
  let chars = 0;
  const visit = (parent: number, key: string, y: unknown): boolean => {
    if (isBad(y)) {
      bad.push({ node: parent, key, value: y });
      chars += nodes[parent]!.chars + key.length + 1;
      return bad.length <= MAX_NON_FINITE && chars <= MAX_NON_FINITE_CHARS;
    }
    if (!isContainer(y)) return true;
    const seen = index.get(y);
    if (seen !== undefined) aliases.push({ parent, key, target: seen });
    else {
      index.set(y, nodes.length);
      nodes.push({ parent, key, value: y, chars: nodes[parent]!.chars + key.length + 1 });
      stack.push(nodes.length - 1);
    }
    return true;
  };
  while (stack.length) {
    const n = stack.pop()!;
    const x = nodes[n]!.value;
    if (Array.isArray(x)) {
      for (let i = 0; i < x.length; i++) if (!visit(n, String(i), x[i])) return undefined;
    } else {
      for (const k of Object.keys(x)) if (!visit(n, k, x[k])) return undefined;
    }
  }
  if (!bad.length) return value;

  // Copy on write: a container is copied when a number or a copied container below it changes, and linked into its
  // parent's copy; an alias to a copied container, or from one, is relinked to the copy.
  const copies = new Map<number, Container>();
  const toTarget = new Map<number, Alias[]>();
  const fromParent = new Map<number, Alias[]>();
  const add = (m: Map<number, Alias[]>, k: number, a: Alias): void => {
    const list = m.get(k);
    if (list) list.push(a);
    else m.set(k, [a]);
  };
  for (const a of aliases) {
    add(toTarget, a.target, a);
    add(fromParent, a.parent, a);
  }
  const done: number[] = [];
  const ensure = (start: number): Container => {
    const chain: number[] = [];
    for (let n = start; n >= 0 && !copies.has(n); n = nodes[n]!.parent) chain.push(n);
    for (let i = chain.length - 1; i >= 0; i--) {
      const n = chain[i]!;
      const { parent, key, value: x } = nodes[n]!;
      const c: Container = Array.isArray(x) ? x.slice() : { ...x };
      copies.set(n, c);
      if (parent >= 0) put(copies.get(parent)!, key, c);
      done.push(n);
    }
    return copies.get(start)!;
  };
  const relink = (): void => {
    while (done.length) {
      const n = done.pop()!;
      for (const a of toTarget.get(n) ?? []) put(ensure(a.parent), a.key, copies.get(n));
      for (const a of fromParent.get(n) ?? []) if (copies.has(a.target)) put(copies.get(n)!, a.key, copies.get(a.target));
    }
  };
  for (const b of bad) {
    put(ensure(b.node), b.key, null);
    relink();
    const keys = [b.key];
    for (let n = b.node; n > 0; n = nodes[n]!.parent) keys.push(nodes[n]!.key);
    report(keys.reverse().map((k) => `/${escape(k)}`).join(""), b.value);
  }
  return copies.get(0) as T;
}

/** Whether a value is an object with the internal slot that this `valueOf` reads (a boxed number or BigInt), told as
 * JSON.stringify tells it, so one from another realm is not missed. */
function boxed(value: unknown, valueOf: () => unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  // Plain objects (the usual case) are not probed: a boxed value's prototype is never Object.prototype or null.
  const proto = Object.getPrototypeOf(value);
  if (proto === Object.prototype || proto === null) return false;
  try {
    valueOf.call(value);
    return true;
  } catch {
    return false;
  }
}

/** The writers' refusals (packages/CHOICES.md, "Writing, numbers"), with the reference's messages. */
export const NOT_FINITE_WRITE = "cannot write a number that is not finite";
export const BIGINT_WRITE = "cannot write a BigInt";

/**
 * What in a value no writer writes: a number that is not finite (JSON.stringify would write `null`), boxed or not
 * (JSON.stringify unboxes `new Number(NaN)`), or a BigInt, boxed or not (JSON.stringify throws a TypeError). The first
 * one found in the order JSON.stringify meets them, as the reference's writers report it; null when there is none.
 *
 * Iterative, with one frame for each level and nothing for each array or object: a value held in two places is
 * looked at in each, which finds nothing more. Deeper than MAX_DEPTH (a cycle is) or past TREE_WALK_VISITS values
 * looked at, unwritableShared, the walk it replaced, answers from the start.
 */
export function unwritable(value: unknown): "not-finite" | "bigint" | null {
  // One frame for each level: the array or object, its keys (null for an array) and the next index.
  const objs: Container[] = [];
  const names: (string[] | null)[] = [];
  const at: number[] = [];
  let looked = 0;
  /** What `x` itself makes of the answer; "entered" for an array or object put on the stack. */
  const look = (x: unknown): "not-finite" | "bigint" | null | "entered" | "give up" => {
    if (typeof x === "number" || boxed(x, Number.prototype.valueOf)) return Number.isFinite(Number(x)) ? null : "not-finite";
    if (typeof x === "bigint" || boxed(x, BigInt.prototype.valueOf)) return "bigint";
    if (!isContainer(x)) return null;
    if (objs.length >= MAX_DEPTH) return "give up";
    const keys = Array.isArray(x) ? null : Object.keys(x);
    if ((looked += keys === null ? (x as unknown[]).length : keys.length) > TREE_WALK_VISITS) return "give up";
    objs.push(x);
    names.push(keys);
    at.push(0);
    return "entered";
  };
  let r = look(value);
  for (;;) {
    if (r === "give up") return unwritableShared(value);
    if (r === "not-finite" || r === "bigint") return r;
    if (objs.length === 0) return null;
    const top = objs.length - 1;
    const x = objs[top]!;
    const keys = names[top]!;
    const i = at[top]!;
    if (i >= (keys === null ? (x as unknown[]).length : keys.length)) {
      objs.pop();
      names.pop();
      at.pop();
      r = null;
      continue;
    }
    at[top] = i + 1;
    r = look(keys === null ? (x as unknown[])[i] : (x as Record<string, unknown>)[keys[i]!]);
  }
}

/** unwritable as it was (f39132f), for any value: each container is visited once. */
export function unwritableShared(value: unknown): "not-finite" | "bigint" | null {
  const seen = new Set<Container>();
  const stack: unknown[] = [value];
  while (stack.length) {
    const x = stack.pop();
    if (typeof x === "number" || boxed(x, Number.prototype.valueOf)) {
      if (!Number.isFinite(Number(x))) return "not-finite";
      continue;
    }
    if (typeof x === "bigint" || boxed(x, BigInt.prototype.valueOf)) return "bigint";
    if (!isContainer(x) || seen.has(x)) continue;
    seen.add(x);
    if (Array.isArray(x)) for (let i = x.length - 1; i >= 0; i--) stack.push(x[i]);
    else {
      const keys = Object.keys(x);
      for (let i = keys.length - 1; i >= 0; i--) stack.push(x[keys[i]!]);
    }
  }
  return null;
}

/** The text ccedit keeps for such a number under `extensions.ccedit.original` (JSON can hold no NaN): "NaN",
 * "Infinity" or "-Infinity". */
export const keptText = (n: number): string => String(n);
