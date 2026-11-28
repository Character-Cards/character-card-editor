// Phase 17 Task 1: length caps, as the reference does at character-card-specs dcf1632 (packages/CHOICES.md,
// "Validation, numbers", "Conversion, numbers", "Validation errors"). The pointers to numbers that are not finite are
// capped by their total length, the listed validation errors by the length of their text, and strings are compared
// by code point without copying them. No vendored fixture reaches these caps, so each is tested here, against the
// vendored functions on the same inputs.
import { expectCostGrowth } from "./helpers/cost.ts";
import { describe, expect, test } from "vitest";
import { finiteCopy, MAX_NON_FINITE_CHARS, NOT_FINITE_WRITE, TOO_MANY_NON_FINITE } from "../src/finite.ts";
import { ReadError, WriteError } from "../src/errors.ts";
import { liftJson } from "../src/lift/lift.ts";
import { v4AsV3 } from "../src/down/down.ts";
import { validate } from "../src/validate/index.ts";
import { writeCard, writeV4 } from "../src/write/write.ts";
import { compareCodePoints } from "../src/recorder.ts";
import type { JsonObject } from "../src/json.ts";
import {
  exportV3, refCompareCodePoints, REF_MAX_NON_FINITE_CHARS, REF_TOO_MANY_NON_FINITE, refValidate, refWriteJson, toV4,
} from "./helpers/reference.ts";

const v3Card = (extensions: Record<string, unknown>) =>
  ({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "x", extensions } });
const v4Card = (extensions: Record<string, unknown>): JsonObject => {
  const doc = liftJson(v3Card({}), { extras: false }).doc;
  (doc.data as JsonObject).extensions = extensions as JsonObject;
  return doc;
};

/** Times one call, in milliseconds. */
const timed = (f: () => unknown): number => {
  const t = performance.now();
  try { f(); } catch { /* the refusal is checked elsewhere */ }
  return performance.now() - t;
};

/** The characters the cap counts for 500 numbers at /data/extensions/<key of `len`>/i: each token's length and one
 * (no key here holds `~` or `/`, so this is the pointers' length). */
const pathChars = (len: number): number => {
  let n = 0;
  for (let i = 0; i < 500; i++) n += "/data".length + "/extensions".length + 1 + len + 1 + String(i).length;
  return n;
};
let over = 1;
while (pathChars(over) <= MAX_NON_FINITE_CHARS) over++;
const under = over - 1;
const many = (len: number) => ({ ["k".repeat(len)]: Array(500).fill(NaN) });

describe("the pointers to numbers that are not finite: at most 1,000,000 characters", () => {
  test("the cap and its message are the reference's", () => {
    expect(MAX_NON_FINITE_CHARS).toBe(REF_MAX_NON_FINITE_CHARS);
    expect(TOO_MANY_NON_FINITE).toBe(REF_TOO_MANY_NON_FINITE);
    expect(TOO_MANY_NON_FINITE).toBe("more than 1000 numbers that are not finite, or more than 1000000 characters of paths to them");
    expect(pathChars(under)).toBeLessThanOrEqual(1_000_000);
    expect(pathChars(over)).toBeGreaterThan(1_000_000);
  });

  test("finiteCopy refuses just over the cap without building a pointer, and reads just under it", () => {
    let reported = 0;
    expect(finiteCopy(v4Card(many(over)), () => reported++)).toBeUndefined();
    expect(reported).toBe(0);
    expect(finiteCopy({ ["k".repeat(MAX_NON_FINITE_CHARS)]: NaN }, () => reported++)).toBeUndefined();
    expect(reported).toBe(0);
    expect(finiteCopy({ ["k".repeat(MAX_NON_FINITE_CHARS - 1)]: NaN }, () => reported++)).not.toBeUndefined();
    expect(reported).toBe(1);
    const at: string[] = [];
    finiteCopy(v4Card(many(under)), (p) => at.push(p));
    expect(at).toHaveLength(500);
  });

  test("import: just over is refused (ReadError), just under is read, as toV4", () => {
    const input = v3Card(many(over));
    expect(() => liftJson(input)).toThrow(ReadError);
    expect(() => liftJson(input)).toThrow(TOO_MANY_NON_FINITE);
    expect(toV4(input).error).toBe(REF_TOO_MANY_NON_FINITE);
    expect(timed(() => liftJson(input))).toBeLessThan(1000);

    const ok = v3Card(many(under));
    const mine = liftJson(ok, { extras: false }).report.specLosses.map((l) => l.pointer);
    const theirs = toV4(ok).losses.map((l) => l.pointer);
    expect(mine).toHaveLength(500);
    expect(mine).toStrictEqual(theirs);
  });

  test("export: just over is refused (WriteError), just under is exported, as exportV3", () => {
    const doc = v4Card(many(over));
    expect(() => v4AsV3(doc, "card", { extras: false })).toThrow(WriteError);
    expect(() => v4AsV3(doc, "card", { extras: false })).toThrow(TOO_MANY_NON_FINITE);
    expect(() => writeCard(doc, { assets: new Map() }, "json", { target: "v31" })).toThrow(WriteError);
    expect(exportV3(doc).error).toBe(REF_TOO_MANY_NON_FINITE);
    expect(timed(() => v4AsV3(doc, "card", { extras: false }))).toBeLessThan(1000);

    const ok = v4Card(many(under));
    const mine = v4AsV3(ok, "card", { extras: false }).specLosses.map((l) => l.pointer);
    const theirs = exportV3(ok).losses.map((l) => l.pointer);
    expect(mine).toHaveLength(500);
    expect(mine).toStrictEqual(theirs);
  });

  test("validate: just over is one error at the root, as the reference's validate", () => {
    const doc = v4Card(many(over));
    const schema = validate(doc, "card").filter((d) => d.rule === "schema");
    expect(schema.map((d) => [d.path, d.message])).toStrictEqual([["/", TOO_MANY_NON_FINITE]]);
    expect(refValidate(doc).errors).toStrictEqual([{ pointer: "", message: REF_TOO_MANY_NON_FINITE }]);
    expect(timed(() => validate(doc, "card"))).toBeLessThan(1000);

    const ok = v4Card(many(under));
    const mine = validate(ok, "card").filter((d) => d.rule === "schema").map((d) => d.path);
    expect(mine).toHaveLength(500);
    expect(mine).toStrictEqual(refValidate(ok).errors.map((e) => e.pointer));
  });

  test("the writers refuse either, with the reference's message", () => {
    for (const len of [under, over]) {
      const doc = v4Card(many(len));
      expect(() => writeV4(doc, { assets: new Map() }, "json")).toThrow(NOT_FINITE_WRITE);
      expect(() => refWriteJson(doc)).toThrow(NOT_FINITE_WRITE);
      expect(timed(() => writeV4(doc, { assets: new Map() }, "json"))).toBeLessThan(1000);
    }
  });
});

const TOO_LONG_POINTER = "an error at a pointer longer than 1000000 characters";
const MORE_ERRORS_TEXT = "more errors are not listed: their text passes 1000000 characters";
/** A V4 card whose `data.variables` holds `n` numbers (each a schema error: a variable is a string) under keys of
 * `len` characters. */
const badVariables = (n: number, len: number): JsonObject => {
  const doc = v4Card({});
  const vars: JsonObject = {};
  for (let i = 0; i < n; i++) vars[String(i).padStart(len, "v")] = i;
  (doc.data as JsonObject).variables = vars;
  return doc;
};
/** ccedit's schema errors as [path, message?], with the reference's root "" read as ccedit's "/". */
const mineOf = (doc: JsonObject) => validate(doc, "card").filter((d) => d.rule === "schema");
const theirsOf = (doc: JsonObject) => refValidate(doc).errors.map((e) => ({ path: e.pointer || "/", message: e.message }));

describe("validation errors: at most 1,000,000 characters of pointer and message", () => {
  test("under the cap every error is listed", () => {
    const doc = badVariables(400, 2000);
    const mine = mineOf(doc);
    const theirs = theirsOf(doc);
    expect(theirs).toHaveLength(400);
    expect(mine.map((d) => d.path)).toStrictEqual(theirs.map((e) => e.path));
  });

  test("past it the list stops, and the reference's last item says so, at the root", () => {
    const doc = badVariables(600, 2000);
    const mine = mineOf(doc);
    const theirs = theirsOf(doc);
    expect(theirs.length).toBeLessThan(600);
    expect(theirs.at(-1)).toStrictEqual({ path: "/", message: MORE_ERRORS_TEXT });
    expect(mine.map((d) => d.path)).toStrictEqual(theirs.map((e) => e.path));
    expect(mine.at(-1)).toMatchObject({ path: "/", message: MORE_ERRORS_TEXT, severity: "error" });
    expect(timed(() => validate(doc, "card"))).toBeLessThan(1000);
  });

  test("an error at a pointer longer than the cap is the reference's root error; the next one is cut", () => {
    const one = badVariables(1, 1_000_001);
    expect(theirsOf(one)).toStrictEqual([{ path: "/", message: TOO_LONG_POINTER }]);
    expect(mineOf(one).map((d) => [d.path, d.message])).toStrictEqual([["/", TOO_LONG_POINTER]]);

    const two = badVariables(2, 1_000_001);
    expect(theirsOf(two)).toStrictEqual([{ path: "/", message: TOO_LONG_POINTER }, { path: "/", message: MORE_ERRORS_TEXT }]);
    expect(mineOf(two).map((d) => [d.path, d.message])).toStrictEqual([["/", TOO_LONG_POINTER], ["/", MORE_ERRORS_TEXT]]);
    expect(timed(() => validate(two, "card"))).toBeLessThan(1000);
  });

  test("a card past 20,000 values: its first error, if too long, is the root error too", () => {
    const doc = badVariables(1, 1_000_001);
    ((doc.data as JsonObject).extensions as JsonObject).big = Array(20_001).fill(0);
    const theirs = theirsOf(doc);
    expect(theirs[0]).toStrictEqual({ path: "/", message: TOO_LONG_POINTER });
    expect(mineOf(doc).map((d) => [d.path, d.message])).toStrictEqual(theirs.map((e) => [e.path, e.message]));
  });
});

describe("code point order, without copying", () => {
  const sign = (n: number) => Math.sign(n);
  const byArray = (a: string, b: string): number => {
    const x = Array.from(a, (c) => c.codePointAt(0)!);
    const y = Array.from(b, (c) => c.codePointAt(0)!);
    for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i]! - y[i]!;
    return x.length - y.length;
  };

  test("U+FFFF sorts before U+10000, unlike UTF-16 order", () => {
    expect(compareCodePoints("￿", "\u{10000}")).toBeLessThan(0);
    expect(compareCodePoints("\u{10000}", "￿")).toBeGreaterThan(0);
    expect("￿" < "\u{10000}").toBe(false);
    expect(compareCodePoints("a￿z", "a\u{10000}")).toBeLessThan(0);
    expect(compareCodePoints("\u{10001}", "\u{10000}")).toBeGreaterThan(0);
    expect(compareCodePoints("ab", "ab")).toBe(0);
    expect(compareCodePoints("a", "ab")).toBeLessThan(0);
  });

  test("equal in sign to a copying comparison (Python's order), lone surrogates included; to the reference's on well-formed text", () => {
    const parts = ["", "a", "z", "\uE000", "\uFFFF", "\u{10000}", "\u{10001}", "\u{1F600}", "\uD800", "\uDBFF", "\uDC00", "\uDFFF", "\uD800\uDC00", "~", "/"];
    const strings: string[] = [];
    for (const p of parts) for (const q of parts) for (const r of ["", "a", "\uDC00", "\u{10000}"]) strings.push(p + q + r);
    expect(strings.length).toBe(900);
    const differ: [string, string][] = [];
    for (const a of strings) for (const b of strings) {
      const s = sign(compareCodePoints(a, b));
      if (s !== sign(byArray(a, b))) differ.push([a, b]);
      if (a.isWellFormed() && b.isWellFormed() && s !== sign(refCompareCodePoints(a, b))) differ.push([a, b]);
    }
    expect(differ).toStrictEqual([]);
  });

  test("a lone high surrogate before a pair is its own code point (the reference's compareCodePoints agrees since b6ebf74)", () => {
    // [U+10000] and [U+D800, U+10000]: Python orders the first after the second; the reference did call them equal, and
    // now agrees (phase 17 ruling 1 closed).
    expect(compareCodePoints("\uD800\uDC00", "\uD800\uD800\uDC00")).toBeGreaterThan(0);
    expect(compareCodePoints("\uD800\uD800\uDC00", "\uD800\uDC00")).toBeLessThan(0);
    expect(refCompareCodePoints("\uD800\uDC00", "\uD800\uD800\uDC00")).toBeGreaterThan(0);
    expect(refCompareCodePoints("\uD800\uD800\uDC00", "\uD800\uDC00")).toBeLessThan(0);
  });

  test("a comparison costs the common prefix, not copies of the strings", () => {
    const pairs = new Map([1_250_000, 5_000_000].map((n) => {
      const tail = "x".repeat(n);
      return [n, ["a" + tail, "b" + tail] as const];
    }));
    let below = 0;
    // The same cost at 4 times the length, where a copy costs 4 times as much (phase 19 final fix wave: a bare 1 s
    // bound came within 2 times of failing at a load of 5 to 12).
    expectCostGrowth("compareCodePoints", (n) => {
      const [a, b] = pairs.get(n)!;
      below = 0;
      for (let i = 0; i < 1000; i++) if (compareCodePoints(a, b) < 0) below++;
    }, 1_250_000, { growth: "constant" });
    expect(below).toBe(1000);
  });
});
