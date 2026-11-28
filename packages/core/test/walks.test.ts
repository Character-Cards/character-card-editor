// Phase 18 Task 4 (design §2.5): ccedit's walks over nested values keep a frame for each level and nothing for each
// array or object, as the reference's json.ts walks do (cbab27a, CHANGELOG "Sixth audit … the cost of the walks"),
// with the same answers. Each is pinned here against a copy of the walk it replaced, on generated values: trees,
// values built in code that hold one array or object in several places, and cycles. A walk falls back to the walk
// that remembers each object past TREE_WALK_VISITS values looked at, deeper than MAX_DEPTH, or (finiteCopy) when an
// array or object above a number that is not finite is reached a second time.
import { afterEach, describe, expect, it, vi } from "vitest";
import { clone, deepEqual, isObject, MAX_DEPTH, tooDeep, tooDeepShared, TREE_WALK_VISITS } from "../src/json.ts";
import { finiteCopy, MAX_NON_FINITE, MAX_NON_FINITE_CHARS, TOO_MANY_NON_FINITE, unwritable } from "../src/finite.ts";
import { checkDepth, MAX_JSON_DEPTH, nestedTooDeep } from "../src/container/safe.ts";
import { expectCostGrowth } from "./helpers/cost.ts";

type Obj = Record<string, unknown>;
type Container = Obj | unknown[];

// ---- The walks as they were (f39132f): each keeps an entry for every array or object. ----

function oldNestedTooDeep(value: unknown): boolean {
  const stack: [unknown, number][] = [[value, 1]];
  while (stack.length) {
    const [v, depth] = stack.pop()!;
    if (typeof v !== "object" || v === null) continue;
    if (depth > MAX_JSON_DEPTH) return true;
    for (const child of Object.values(v)) if (typeof child === "object" && child !== null) stack.push([child, depth + 1]);
  }
  return false;
}

function oldFiniteCopy<T>(value: T, report: (pointer: string, original: number) => void): T | undefined {
  interface Node { parent: number; key: string; value: Container; chars: number }
  interface Alias { parent: number; key: string; target: number }
  const isBad = (v: unknown): v is number => typeof v === "number" && !Number.isFinite(v);
  const isContainer = (v: unknown): v is Container => typeof v === "object" && v !== null;
  const escape = (k: string): string => k.replaceAll("~", "~0").replaceAll("/", "~1");
  const put = (target: Container, key: string, v: unknown): void => {
    if (Array.isArray(target)) target[Number(key)] = v;
    else Object.defineProperty(target, key, { value: v, enumerable: true, writable: true, configurable: true });
  };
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

function oldUnwritable(value: unknown): "not-finite" | "bigint" | null {
  const boxed = (v: unknown, valueOf: () => unknown): boolean => {
    if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
    const proto = Object.getPrototypeOf(v);
    if (proto === Object.prototype || proto === null) return false;
    try {
      valueOf.call(v);
      return true;
    } catch {
      return false;
    }
  };
  const seen = new Set<Container>();
  const stack: unknown[] = [value];
  while (stack.length) {
    const x = stack.pop();
    if (typeof x === "number" || boxed(x, Number.prototype.valueOf)) {
      if (!Number.isFinite(Number(x))) return "not-finite";
      continue;
    }
    if (typeof x === "bigint" || boxed(x, BigInt.prototype.valueOf)) return "bigint";
    if (typeof x !== "object" || x === null || seen.has(x as Container)) continue;
    seen.add(x as Container);
    if (Array.isArray(x)) for (let i = x.length - 1; i >= 0; i--) stack.push(x[i]);
    else {
      const keys = Object.keys(x);
      for (let i = keys.length - 1; i >= 0; i--) stack.push((x as Obj)[keys[i]!]);
    }
  }
  return null;
}

const oldClone = <T>(v: T): T => structuredClone(v);

function oldDeepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((x, i) => oldDeepEqual(x, b[i]));
  }
  if (isObject(a) && isObject(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) if (!oldDeepEqual(a[k], b[k])) return false;
    return true;
  }
  return false;
}

// ---- Values. ----

/** A generator of the same numbers in every run. */
function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}
const SCALARS: unknown[] = [0, 1.5, "s", "", null, true, false, NaN, Infinity, -Infinity, undefined, 1e308, -0];
const KEYS = ["a", "b", "0", "1", "key", "k".repeat(40), "é", "😀", "", "~", "/", "a/b~c", "__proto__"];
/** A value of arrays and objects. With `share`, some are held in more than one place; with `cycle`, some hold an
 * array or object they are inside. `bad` is about how often a number is not finite. Some arrays have holes. */
function value(rnd: () => number, share: boolean, cycle = false, bad = 0.08): unknown {
  const pool: Container[] = [];
  const make = (depth: number): unknown => {
    const r = rnd();
    if (depth > 6 || r < 0.35) {
      const s = SCALARS[Math.floor(rnd() * SCALARS.length)];
      return typeof s === "number" && !Number.isFinite(s) && rnd() > bad * 4 ? 7 : s;
    }
    if (share && pool.length > 0 && r < 0.55) return pool[Math.floor(rnd() * pool.length)];
    const n = Math.floor(rnd() * 5);
    let out: Container;
    if (r < 0.8) {
      out = Array.from({ length: n }, () => make(depth + 1));
      if (n > 1 && rnd() < 0.05) delete out[Math.floor(rnd() * n)];
    } else {
      out = {};
      for (let i = 0; i < n; i++) {
        const k = KEYS[Math.floor(rnd() * KEYS.length)]!;
        Object.defineProperty(out, k, { value: make(depth + 1), enumerable: true, writable: true, configurable: true });
      }
    }
    pool.push(out);
    return out;
  };
  const root = make(0);
  if (cycle && pool.length > 0) {
    // A later array or object (an ancestor, or the value itself) put into an earlier one.
    const at = pool[Math.floor(rnd() * pool.length)]!;
    const target = rnd() < 0.5 ? root : pool[Math.floor(rnd() * pool.length)]!;
    if (Array.isArray(at)) at.push(target);
    else (at as Obj)["c" + Math.floor(rnd() * 3)] = target;
  }
  return root;
}
const nest = (levels: number, inner: unknown = 0, object = false): unknown => {
  let v = inner;
  for (let i = 0; i < levels; i++) v = object ? { k: v } : [v];
  return v;
};
const dag = (levels: number, inner: unknown[] = []): unknown[] => {
  let v = inner;
  for (let i = 0; i < levels; i++) v = [v, v];
  return v;
};

/** The value with its sharing written out: an array or object met again is written as the number of its first
 * meeting, so two values with the same shape answer the same, places held twice included. */
function shape(v: unknown): string {
  const ids = new Map<object, number>();
  const out: string[] = [];
  const stack: unknown[] = [v];
  while (stack.length) {
    const x = stack.pop();
    if (typeof x !== "object" || x === null) {
      out.push(typeof x === "number" ? (Object.is(x, -0) ? "-0" : String(x)) : typeof x === "string" ? JSON.stringify(x) : String(x));
      continue;
    }
    const seen = ids.get(x);
    if (seen !== undefined) {
      out.push(`#${seen}`);
      continue;
    }
    ids.set(x, ids.size);
    if (Array.isArray(x)) {
      out.push(`[${x.length}`);
      for (let i = x.length - 1; i >= 0; i--) stack.push(i in x ? x[i] : "<hole>");
    } else {
      const keys = Object.keys(x);
      out.push(`{${keys.map((k) => JSON.stringify(k)).join(",")}`);
      for (let i = keys.length - 1; i >= 0; i--) stack.push((x as Obj)[keys[i]!]);
    }
  }
  return out.join(" ");
}
/** What a call gave, or the kind of error it threw. */
function outcome<T>(f: () => T): { value: T } | { threw: string } {
  try {
    return { value: f() };
  } catch (e) {
    return { threw: e instanceof Error ? e.constructor.name : String(e) };
  }
}
const best = (runs: number, f: () => unknown): number => {
  let least = Infinity;
  for (let r = 0; r < runs; r++) {
    const t = performance.now();
    f();
    least = Math.min(least, performance.now() - t);
  }
  return least;
};

// ---- The answers. ----

describe("the depth check: the answers of the walk it replaced", () => {
  it("counts the value as level 1 and each array or object inside as one more", () => {
    expect(MAX_JSON_DEPTH).toBe(MAX_DEPTH);
    expect(MAX_DEPTH).toBe(1000);
    for (const object of [false, true]) {
      expect(nestedTooDeep(nest(MAX_DEPTH, 0, object))).toBe(false);
      expect(nestedTooDeep(nest(MAX_DEPTH + 1, 0, object))).toBe(true);
      expect(nestedTooDeep(nest(MAX_DEPTH - 1, [], object))).toBe(false);
      expect(nestedTooDeep(nest(MAX_DEPTH, [], object))).toBe(true);
      expect(nestedTooDeep(nest(MAX_DEPTH, {}, object))).toBe(true);
      expect(nestedTooDeep(nest(MAX_DEPTH - 1, [1, "x", null, {}, 2], object))).toBe(true);
      expect(nestedTooDeep(nest(MAX_DEPTH - 2, [1, "x", null, {}, 2], object))).toBe(false);
    }
    expect([tooDeep([], 1), tooDeep([[]], 1), tooDeep([], 0), tooDeep({}, 0), tooDeep(5, 0), tooDeep(null, 0), tooDeep("[[[]]]", 1)])
      .toEqual([false, true, true, true, false, false, false]);
  });
  it("finds the one deep place among many shallow ones, wherever it is; the error text is the same", () => {
    for (const at of [0, 1, 500, 998, 999]) {
      const wide: unknown[] = Array.from({ length: 1000 }, (_, i) => (i % 3 === 0 ? {} : i % 3 === 1 ? [i] : i));
      wide[at] = nest(MAX_DEPTH - 2);
      expect(nestedTooDeep({ a: 1, b: wide, c: {} })).toBe(false);
      wide[at] = nest(MAX_DEPTH - 1);
      expect(nestedTooDeep({ a: 1, b: wide, c: {} })).toBe(true);
    }
    expect(() => checkDepth(nest(MAX_DEPTH + 1))).toThrow("The file's JSON is nested deeper than 1000 levels.");
    expect(checkDepth(nest(MAX_DEPTH))).toEqual(nest(MAX_DEPTH));
  });
  it("a cycle is too deep; a shared array is as deep as its longest path", () => {
    const a: unknown[] = [1, {}];
    const o: Obj = { a };
    a.push(o);
    expect([nestedTooDeep(a), nestedTooDeep(o), nestedTooDeep({ x: [o] })]).toEqual([true, true, true]);
    const shared = nest(10);
    expect([tooDeep([shared, nest(5, shared), shared], 16), tooDeep([shared, nest(5, shared), shared], 15)]).toEqual([false, true]);
  });
  it("agrees with the walk it replaced and with the walk that remembers, on 3,000 trees, shared values and cycles", () => {
    const rnd = random(1);
    for (let i = 0; i < 3000; i++) {
      const v = value(rnd, i % 3 !== 0, i % 3 === 2);
      expect(nestedTooDeep(v)).toBe(oldNestedTooDeep(v));
      for (const max of [1, 2, 3, 5, 8]) expect(tooDeep(v, max)).toBe(tooDeepShared(v, max));
    }
  });
  it("2^60 paths through shared arrays: past TREE_WALK_VISITS the walk that remembers takes over", () => {
    expect(TREE_WALK_VISITS).toBe(4_194_304);
    expect([tooDeep(dag(60)), tooDeep(dag(60), 50), tooDeep(dag(60), 61), tooDeep(dag(60), 60)]).toEqual([false, true, false, true]);
  });
  it("one value fewer than TREE_WALK_VISITS, as many, and one more", () => {
    for (const n of [TREE_WALK_VISITS - 1, TREE_WALK_VISITS, TREE_WALK_VISITS + 1]) {
      const flat: unknown[] = new Array(n - 2).fill(0);
      flat.push([NaN], nest(3));
      expect([tooDeep(flat, 4), tooDeep(flat, 3), tooDeep(flat, 2)]).toEqual([false, true, true]);
      expect(nestedTooDeep(flat)).toBe(false);
      const reports: string[] = [];
      const copy = finiteCopy(flat, (p) => reports.push(p));
      expect(reports).toEqual([`/${n - 2}/0`]);
      expect((copy as unknown[])[n - 2]).toEqual([null]);
      expect(unwritable(flat)).toBe("not-finite");
    }
  }, 20_000);
});

describe("finiteCopy: the copy, the places and their order, as the walk it replaced", () => {
  const run = <T>(f: typeof finiteCopy, v: T) => {
    const before = shape(v);
    const reports: [string, number][] = [];
    const out = f(v, (p, n) => reports.push([p, n]));
    expect(shape(v)).toBe(before); // the input is never changed
    return { out, reports };
  };
  const same = (v: unknown): void => {
    const mine = run(finiteCopy, v);
    const theirs = run(oldFiniteCopy, v);
    expect(mine.reports).toEqual(theirs.reports);
    expect(mine.out === v).toBe(theirs.out === v);
    expect(mine.out === undefined).toBe(theirs.out === undefined);
    expect(shape(mine.out)).toBe(shape(theirs.out));
    expect(shape([v, mine.out])).toBe(shape([v, theirs.out])); // what the copy shares with the input
  };
  it("reports the numbers directly in an array or object first, then what its arrays and objects hold, the last first", () => {
    const v = { a: NaN, b: [Infinity, { c: -Infinity, d: [NaN] }, [NaN, 0, NaN], 1e308], e: { f: NaN, g: {} }, h: NaN, i: "NaN" };
    const { out, reports } = run(finiteCopy, v);
    expect(reports.map(([p]) => p)).toEqual(["/a", "/h", "/e/f", "/b/0", "/b/2/0", "/b/2/2", "/b/1/c", "/b/1/d/0"]);
    expect(out).toEqual({ a: null, b: [null, { c: null, d: [null] }, [null, 0, null], 1e308], e: { f: null, g: {} }, h: null, i: "NaN" });
    expect((out as Obj).e === v.e || (out as Obj).b === v.b).toBe(false);
    expect(((out as Obj).e as Obj).g).toBe(v.e.g); // a part with no such number is not copied
    same(v);
    for (const s of [NaN, 1, "x", null, [], {}, Infinity]) same(s);
  });
  it("agrees with the walk it replaced on 6,000 trees, values with shared parts, and cycles", () => {
    const rnd = random(2);
    let some = 0;
    for (let i = 0; i < 6000; i++) {
      const v = value(rnd, i % 3 !== 0, i % 3 === 2, i % 2 === 0 ? 0.01 : 0.08);
      same(v);
      const reports: string[] = [];
      finiteCopy(v, (p) => reports.push(p));
      if (reports.length > 1) some++;
    }
    expect(some).toBeGreaterThan(250);
  }, 20_000);
  it("keys that need escaping, and `__proto__`, are kept as keys", () => {
    const v = JSON.parse('{"__proto__":{"a/b":[1,2],"~":3},"x":1}') as Obj;
    ((v.__proto__ as Obj)["a/b"] as unknown[])[1] = NaN;
    (v.__proto__ as Obj)["~"] = Infinity;
    const { out, reports } = run(finiteCopy, v);
    expect(reports).toEqual([["/__proto__/~0", Infinity], ["/__proto__/a~1b/1", NaN]]);
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
    expect(JSON.stringify(out)).toBe('{"__proto__":{"a/b":[1,null],"~":null},"x":1}');
    same(v);
  });
  it("takes 1,000 numbers and refuses 1,001; takes 1,000,000 characters of pointers and refuses one more", () => {
    const list = (n: number) => ({ x: [Array(n - 1).fill(NaN), {}], y: Infinity });
    const ok = run(finiteCopy, list(1000));
    expect(ok.reports.map(([p]) => p)).toEqual(["/y", ...Array.from({ length: 999 }, (_, i) => `/x/0/${i}`)]);
    expect(run(finiteCopy, list(1001)).out).toBeUndefined();
    expect(run(finiteCopy, list(1001)).reports).toEqual([]);
    const one = (keyLength: number) => ({ ["k".repeat(keyLength)]: [NaN] });
    expect(run(finiteCopy, one(999_997)).reports).toHaveLength(1);
    expect(run(finiteCopy, one(999_998)).out).toBeUndefined();
    const many = (keyLength: number) => ({ a: {}, ["k".repeat(keyLength)]: Array(10).fill(NaN), z: [] });
    expect(run(finiteCopy, many(99_997)).reports).toHaveLength(10);
    expect(run(finiteCopy, many(99_998)).out).toBeUndefined();
    for (const v of [list(1000), list(1001), one(999_997), one(999_998), many(99_997), many(99_998)]) same(v);
    expect(TOO_MANY_NON_FINITE).toBe("more than 1000 numbers that are not finite, or more than 1000000 characters of paths to them");
  });
  it("a shared array is reported once, at the first pointer that reaches it, and every parent gets the one copy", () => {
    const shared = [NaN, { n: Infinity }];
    const v = { a: [shared], b: shared, c: { d: shared } };
    const { out, reports } = run(finiteCopy, v);
    expect(reports.map(([p]) => p)).toEqual(["/b/0", "/b/1/n"]);
    const o = out as { a: unknown[]; b: unknown; c: Obj };
    expect([o.a[0] === o.b, o.c.d === o.b]).toEqual([true, true]);
    same(v);
    const big = Array(600).fill(NaN);
    expect(run(finiteCopy, [big, [big]]).reports).toHaveLength(600);
    same([big, [big]]);
    const clean = dag(12, [1, "x"]);
    expect(run(finiteCopy, { a: clean, b: [NaN], c: clean }).reports.map(([p]) => p)).toEqual(["/b/0"]);
    same({ a: clean, b: [NaN], c: clean });
    // A long path to a shared array does not refuse a value whose first path to it is short, and the other way round.
    same({ s: [NaN], ["L".repeat(MAX_NON_FINITE_CHARS)]: { x: 1 } });
    const s2 = [NaN];
    same({ s: s2, ["L".repeat(MAX_NON_FINITE_CHARS)]: { x: s2 } });
    same({ ["L".repeat(MAX_NON_FINITE_CHARS)]: s2, s: { x: s2 } });
  });
  it("a value nested deeper than the limit, a cycle, and many paths through shared arrays", () => {
    const deep = nest(MAX_DEPTH + 500, NaN);
    expect(run(finiteCopy, deep).reports).toEqual([[Array(MAX_DEPTH + 500).fill("/0").join(""), NaN]]);
    same(deep);
    const loop: Obj = { a: [NaN], b: 1 };
    (loop.a as unknown[]).push(loop);
    const { out, reports } = run(finiteCopy, loop);
    expect(reports).toEqual([["/a/0", NaN]]);
    expect(((out as Obj).a as unknown[])[1]).toBe(out); // a cycle stays a cycle
    same(loop);
    same(dag(60));
    same(dag(60, [NaN]));
  });
});

describe("unwritable: the first one found, as the walk it replaced", () => {
  it("agrees on 4,000 trees, values with shared parts, and cycles, with BigInts and boxed values among them", () => {
    const rnd = random(3);
    const odd = [10n, Object(10n), Object(NaN), Object(1), Object("s")];
    for (let i = 0; i < 4000; i++) {
      const v = value(rnd, i % 3 !== 0, i % 3 === 2, i % 2 === 0 ? 0.01 : 0.08);
      expect(unwritable(v)).toBe(oldUnwritable(v));
      const w = [v, odd[i % odd.length]];
      expect(unwritable(w)).toBe(oldUnwritable(w));
      expect(unwritable([odd[i % odd.length], v])).toBe(oldUnwritable([odd[i % odd.length], v]));
    }
    for (const v of [nest(MAX_DEPTH + 10, NaN), nest(MAX_DEPTH + 10, 1n), nest(MAX_DEPTH + 10, 1), dag(60), dag(60, [1n])]) {
      expect(unwritable(v)).toBe(oldUnwritable(v));
    }
  }, 20_000);
});

describe("clone: the copy structuredClone made", () => {
  it("agrees on 3,000 trees, values with shared parts, and cycles, key order and holes included", () => {
    const rnd = random(4);
    for (let i = 0; i < 3000; i++) {
      const v = value(rnd, i % 3 !== 0, i % 3 === 2);
      const c = clone(v);
      const old = oldClone(v);
      expect(c).toStrictEqual(old);
      if (i % 3 === 0) expect(shape(c)).toBe(shape(old)); // a tree
      if (typeof v === "object" && v !== null) expect(c).not.toBe(v);
    }
  });
  it("undefined, holes, `__proto__`, prototypes, getters; and what it can't copy itself it leaves to structuredClone", () => {
    const sparse = [1, , 3]; // eslint-disable-line no-sparse-arrays
    const nul = Object.create(null) as Obj;
    nul.x = [1];
    const getter = { get g() { return [2]; } };
    const plain = { a: [1, undefined, null, sparse], b: undefined, n: nul, g: getter, "": 0, 2: [], "-0": -0 };
    const exotic = { ...plain, d: new Date(0), m: new Map([[1, 2]]), u: new Uint8Array([1, 2]), box: Object(1) };
    for (const v of [plain, exotic, [exotic], [[plain]]]) {
      const c = clone(v);
      expect(c).toStrictEqual(oldClone(v));
      expect(shape(c)).toBe(shape(oldClone(v)));
      const top = (Array.isArray(c) ? c.flat()[0] : c) as Obj;
      expect(Object.getOwnPropertyDescriptor(top.g as Obj, "g")).toEqual({ value: [2], writable: true, enumerable: true, configurable: true });
    }
    const p = clone(JSON.parse('{"__proto__":{"x":[1]},"a":{"__proto__":2}}'));
    expect(JSON.stringify(p)).toBe('{"__proto__":{"x":[1]},"a":{"__proto__":2}}');
    expect(Object.getPrototypeOf(p)).toBe(Object.prototype);
    for (const s of [0, "x", null, true, undefined, 1n, NaN]) expect(clone(s)).toBe(s);
    expect(outcome(() => clone({ f: () => 1 }))).toEqual(outcome(() => oldClone({ f: () => 1 })));
    expect(outcome(() => clone([Symbol("s")]))).toEqual(outcome(() => oldClone([Symbol("s")])));
    expect(outcome(() => clone(() => 1))).toEqual(outcome(() => oldClone(() => 1)));
    class Thing { x = [1]; }
    expect(clone({ t: new Thing() })).toStrictEqual(oldClone({ t: new Thing() }));
    const deep = nest(MAX_DEPTH + 50);
    expect(clone(deep)).toStrictEqual(deep);
    const loop: Obj = { a: [1] };
    (loop.a as unknown[]).push(loop);
    const cl = clone(loop) as Obj;
    expect(((cl.a as unknown[])[1])).toBe(cl);
  });
  it("makes no array by `push`: each copy is made at its length", () => {
    const v = { x: Array.from({ length: 2000 }, (_, i) => [i, [i], {}]), y: nest(500) };
    const push = vi.spyOn(Array.prototype, "push");
    const c = clone(v);
    const pushed = push.mock.calls.length;
    push.mockRestore();
    expect(pushed).toBe(0);
    expect(c).toStrictEqual(v);
  });
});

describe("deepEqual: the answers of the walk it replaced", () => {
  it("agrees on 4,000 pairs, trees and values with shared parts, with one change somewhere", () => {
    const rnd = random(5);
    let equal = 0;
    let different = 0;
    for (let i = 0; i < 4000; i++) {
      const a = value(rnd, i % 2 === 1, false, 0);
      const b = i % 4 < 2 ? oldClone(a) : value(rnd, false, false, 0);
      const r = deepEqual(a, b);
      expect(r).toBe(oldDeepEqual(a, b));
      expect(deepEqual(b, a)).toBe(oldDeepEqual(b, a));
      if (r) equal++;
      else different++;
      if (isObject(b) || Array.isArray(b)) {
        const c = oldClone(b) as Container;
        if (Array.isArray(c)) c.push(0);
        else c.extra = 0;
        expect(deepEqual(b, c)).toBe(oldDeepEqual(b, c));
        expect(deepEqual({ w: [b, 1] }, { w: [c, 1] })).toBe(oldDeepEqual({ w: [b, 1] }, { w: [c, 1] }));
      }
    }
    expect(Math.min(equal, different)).toBeGreaterThan(500);
  });
  it("the odd cases: undefined keys, holes, inherited names, NaN, deep values and cycles", () => {
    const pairs: [unknown, unknown][] = [
      [{ a: 1, b: 2 }, { b: 2, a: 1 }], [{ a: undefined }, { b: undefined }], [{ a: undefined }, {}], [[1], { 0: 1 }],
      [NaN, NaN], [[NaN], [NaN]], [[[[1, [2]]]], [[[1, [2]]]]], [[[[1, [2]]]], [[[1, [3]]]]],
      [[, 1], [2, 1]], [[2, 1], [, 1]], [[undefined], [,]], // eslint-disable-line no-sparse-arrays
      [{}, { constructor: Object }], [{ toString: Object.prototype.toString }, {}], [{ x: 1 }, { x: 1, toString: 1 }],
      [new Date(0), new Date(1)], [nest(MAX_DEPTH + 5), nest(MAX_DEPTH + 5)], [nest(MAX_DEPTH + 5), nest(MAX_DEPTH + 6)],
      [nest(MAX_DEPTH + 5, 1, true), nest(MAX_DEPTH + 5, 2, true)],
    ];
    for (const [a, b] of pairs) {
      expect(deepEqual(a, b)).toBe(oldDeepEqual(a, b));
      expect(deepEqual(b, a)).toBe(oldDeepEqual(b, a));
    }
    const loop = (): Obj => {
      const o: Obj = { a: [1] };
      (o.a as unknown[]).push(o);
      return o;
    };
    const l = loop();
    expect(deepEqual(l, l)).toBe(true);
    expect(outcome(() => deepEqual(loop(), loop()))).toEqual(outcome(() => oldDeepEqual(loop(), loop())));
    expect(outcome(() => deepEqual(loop(), { a: [2] }))).toEqual(outcome(() => oldDeepEqual(loop(), { a: [2] })));
  });
});

// ---- The cost. ----

describe("the walks keep nothing for each array or object", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });
  /** The Map and Set entries a call makes. */
  const remembered = (f: () => unknown): number => {
    const set = vi.spyOn(Map.prototype, "set");
    const add = vi.spyOn(Set.prototype, "add");
    f();
    const n = set.mock.calls.length + add.mock.calls.length;
    vi.restoreAllMocks();
    return n;
  };
  const wide = (item: () => unknown, n = 20_000): unknown[] => Array.from({ length: n }, item);

  it("20,000 nested and 20,000 wide objects: measured, searched, copied and compared with no entry (the old walks: one each)", () => {
    for (const item of [() => ({}), () => [], () => [0], () => ({ a: {} }), () => nest(20)]) {
      // 21 chains of 950 levels hold 19,950 nested objects.
      const v = { x: wide(item), y: { z: wide(item, 10) }, deep: Array.from({ length: 21 }, () => nest(950, 0, true)) };
      const twin = JSON.parse(JSON.stringify(v)) as unknown;
      let copy: unknown;
      const n = remembered(() => {
        expect(tooDeep(v)).toBe(false);
        expect(nestedTooDeep(v)).toBe(false);
        expect(finiteCopy(v, () => {})).toBe(v);
        expect(unwritable(v)).toBeNull();
        expect(deepEqual(v, twin)).toBe(true);
        copy = clone(v);
      });
      expect(n).toBe(0);
      expect(copy).toStrictEqual(v);
      expect(remembered(() => oldUnwritable(v))).toBeGreaterThan(39_000);
      expect(remembered(() => oldFiniteCopy(v, () => {}))).toBeGreaterThan(39_000);
      expect(remembered(() => oldDeepEqual(v, twin))).toBeGreaterThan(39_000);
    }
  }, 30_000);
  it("finiteCopy remembers only the arrays and objects above a number that is not finite", () => {
    const v = { x: wide(() => ({})), y: { z: [NaN, [Infinity]] }, w: wide(() => [0]) };
    const reports: string[] = [];
    let out: unknown;
    expect(remembered(() => { out = finiteCopy(v, (p) => reports.push(p)); })).toBe(4); // the value, y, z, z's array
    expect(reports).toEqual(["/y/z/0", "/y/z/1/0"]);
    expect((out as Obj).y).toEqual({ z: [null, [null]] });
    expect((out as Obj).x).toBe(v.x);
  });
  // n places of one n-key object (or array): a walk that read the held value once for each place would cost n
  // squared, 16 times as much at 4 times n. Past TREE_WALK_VISITS a tree walk starts again as the walk that remembers,
  // so the cost is at most that many visits and then linear: the ratio of 20,000 to 5,000 is the check (it was a bare
  // 2 s bound each, which failed in full runs at a load of 5 to 12; phase 19 final fix wave).
  it("n places of one n-key object (or array) are walked in linear time, at 5,000 and 20,000", () => {
    const valueOf = (n: number, keyed: boolean) => {
      const list: unknown[] = new Array(n).fill(0);
      const held = keyed ? Object.fromEntries(list.map((_, i) => ["k" + i, 0])) : list;
      const v: unknown[] = new Array(n).fill(held);
      v.push([NaN]);
      return { a: v, b: v };
    };
    for (const keyed of [false, true]) {
      const values = new Map([5_000, 20_000].map((n) => [n, valueOf(n, keyed)]));
      const at = (n: number) => values.get(n)!;
      const label = keyed ? "an object" : "an array";
      expectCostGrowth(`tooDeep, ${label}`, (n) => expect(tooDeep(at(n))).toBe(false), 5_000);
      expectCostGrowth(`nestedTooDeep, ${label}`, (n) => expect(nestedTooDeep(at(n))).toBe(false), 5_000);
      let reports: string[] = [];
      expectCostGrowth(`finiteCopy, ${label}`, (n) => {
        reports = [];
        finiteCopy(at(n), (p) => reports.push(p));
      }, 5_000);
      expect(reports).toEqual(["/a/20000/0"]);
      expectCostGrowth(`unwritable, ${label}`, (n) => expect(unwritable(at(n))).toBe("not-finite"), 5_000);
      let c: unknown;
      expectCostGrowth(`clone, ${label}`, (n) => { c = clone(at(n)); }, 5_000);
      const w = at(20_000);
      expect(tooDeep(w, 2)).toBe(true);
      expect(shape(c)).toBe(shape(oldClone(w)));
    }
  }, 300_000);
});
