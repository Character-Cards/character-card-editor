// Numbers that are not finite (packages/CHOICES.md, "Conversion, numbers", "Validation, numbers"). NaN and the
// infinities have no JSON form: JSON text such as `1e400` parses to Infinity, and code can hand in NaN. A converter
// reads each as absent (`null`), reports it at its own pointer and keeps the original; validate reports each; a
// writer refuses them (write.ts).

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
 * the order found. Returns the input itself (no copy) when it holds none; otherwise only the containers on the way to
 * one are copied, so the input is never changed. Returns undefined, and reports nothing, when it holds more than
 * MAX_NON_FINITE, or their pointers more than MAX_NON_FINITE_CHARS characters in all: the caller refuses the input.
 * The characters are counted as the walk goes, from each container's own count, so no pointer is built before the
 * whole count is known.
 *
 * One walk, iterative: each container is visited once and kept with a link to its parent, and a pointer is built
 * only for a number that is found, so memory follows the value's size, not its size times its depth. A container
 * shared by two parents (a value built in code) is reported at the first pointer that reaches it, and every parent
 * gets the same copy, so no such number is left anywhere; a cycle stays a cycle.
 */
export function finiteCopy<T>(value: T, report: (pointer: string, original: number) => void): T | undefined {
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
 * Iterative; each container is visited once.
 */
export function unwritable(value: unknown): "not-finite" | "bigint" | null {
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
