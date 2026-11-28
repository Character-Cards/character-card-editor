// Phase 15 Task 2: numbers that are not finite (packages/CHOICES.md, "Conversion, numbers", "Validation, numbers",
// "Writing, numbers"). NaN and the infinities are read as absent and reported, past 1,000 refuse the input, validate
// reports each, and the writers throw.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { runInNewContext } from "node:vm";
import { BIGINT_WRITE, finiteCopy, MAX_NON_FINITE, NOT_FINITE_WRITE, TOO_MANY_NON_FINITE, unwritable } from "../src/finite.ts";
import { refWriteJson } from "./helpers/reference.ts";
import { ReadError, WriteError } from "../src/errors.ts";
import { liftJson } from "../src/lift/lift.ts";
import { liftFile } from "../src/lift/file.ts";
import { validate } from "../src/validate/index.ts";
import { writeCard, writeV4 } from "../src/write/write.ts";
import { v4AsV3 } from "../src/down/down.ts";
import { atDepthLines } from "../src/lift/st-settings.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { makePng } from "./helpers/png.ts";

const FIXTURE = new URL("../../../fixtures/spec/convert/numbers-not-finite/", import.meta.url);
const fixture = (name: string): Json => JSON.parse(readFileSync(new URL(name, FIXTURE), "utf8")) as Json;

const collect = (v: unknown) => {
  const at: [string, number][] = [];
  const out = finiteCopy(v, (p, n) => at.push([p, n]));
  return { out, at };
};

describe("finiteCopy", () => {
  test("returns the input itself, and reports nothing, when every number is finite", () => {
    const v = { a: [1, 2.5, { b: -3 }], c: "x", d: null };
    const { out, at } = collect(v);
    expect(out).toBe(v);
    expect(at).toStrictEqual([]);
  });

  test("reads each NaN and infinity as null at its own pointer, keeps array places and leaves the input alone", () => {
    const v = { a: [1, NaN, 2], "b/~c": { d: Infinity }, e: -Infinity, f: { g: 1 } };
    const { out, at } = collect(v);
    expect(out).toStrictEqual({ a: [1, null, 2], "b/~c": { d: null }, e: null, f: { g: 1 } });
    expect(at.sort()).toStrictEqual([["/a/1", NaN], ["/b~1~0c/d", Infinity], ["/e", -Infinity]].sort());
    expect(v.a[1]).toBeNaN();
    expect(v["b/~c"].d).toBe(Infinity);
  });

  test("a number that is the whole value", () => {
    expect(collect(NaN)).toStrictEqual({ out: null, at: [["", NaN]] });
    expect(collect(7)).toStrictEqual({ out: 7, at: [] });
  });

  test("a shared or cyclic object built in code leaves no such number anywhere", () => {
    const shared: { [k: string]: unknown } = { n: NaN };
    const v: { [k: string]: unknown } = { x: shared, y: [shared] };
    v.self = v;
    const { out, at } = collect(v);
    const o = out as { x: { n: unknown }; y: { n: unknown }[]; self: unknown };
    expect(o.x.n).toBeNull();
    expect(o.y[0]!.n).toBeNull();
    expect(o.self).toBe(o);
    expect(at).toHaveLength(1);
    expect(shared.n).toBeNaN();
  });

  test(`past ${MAX_NON_FINITE} it refuses the value, reporting nothing`, () => {
    expect(TOO_MANY_NON_FINITE).toBe("more than 1000 numbers that are not finite, or more than 1000000 characters of paths to them");
    const at: string[] = [];
    expect(finiteCopy(Array(MAX_NON_FINITE + 1).fill(NaN), (p) => at.push(p))).toBeUndefined();
    expect(at).toStrictEqual([]);
    expect(collect(Array(MAX_NON_FINITE).fill(NaN)).at).toHaveLength(MAX_NON_FINITE);
  });

  test("a deep array of 1,000,000 leaves: linear time, no path per node (the reference's b2a980f)", () => {
    const deep = "[".repeat(989) + Array(1_000_000).fill(0).join(",") + "]".repeat(989);
    const card = JSON.parse(`{"spec":"chara_card_v2","spec_version":"2.0","data":{"name":"x","extensions":{"x":${deep}}}}`) as unknown;
    const before = process.memoryUsage().heapUsed;
    const t = performance.now();
    expect(finiteCopy(card, () => {})).toBe(card);
    expect(performance.now() - t).toBeLessThan(500);
    expect(process.memoryUsage().heapUsed - before).toBeLessThan(64 * 2 ** 20);
  });
});

describe("conversion (lift)", () => {
  test("numbers-not-finite: read as absent, reported dropped by §2.3, the original kept", () => {
    const r = liftJson(fixture("input.json"), { extras: false });
    expect(r.report.specLosses).toStrictEqual(fixture("losses.json"));
    const data = r.doc.data as JsonObject;
    expect((data.extensions as JsonObject).x_scores).toStrictEqual([1, null, 2]);
    expect(((data.extensions as JsonObject).ccedit as JsonObject).original).toStrictEqual({
      "/data/character_book/entries/0/extensions/depth": "Infinity",
      "/data/extensions/x_scores/1": "-Infinity",
    });
    const changes = r.report.changes.filter((c) => c.step === "lift.not-finite");
    expect(changes.map((c) => [c.path, c.kind, c.specRef])).toStrictEqual([
      ["/data/character_book/entries/0/extensions/depth", "loss", "§2.3"],
      ["/data/extensions/x_scores/1", "loss", "§2.3"],
    ]);
  });

  test("NaN handed in code is read the same way; the input is not changed", () => {
    const input = { spec: "chara_card_v2", spec_version: "2.0", data: { name: "N", description: "d", personality: "", scenario: "",
      first_mes: "", mes_example: "", extensions: { talkativeness: NaN } } };
    const r = liftJson(input, { extras: false });
    expect(r.report.specLosses).toContainEqual({ pointer: "/data/extensions/talkativeness", kind: "dropped", rule: "§2.3" });
    expect(finiteCopy(r.doc, () => {})).toBe(r.doc);
    expect(writeV4(r.doc, { assets: new Map() }, "json").bytes.length).toBeGreaterThan(0);
    expect(input.data.extensions.talkativeness).toBeNaN();
  });

  test("an application's file (World Info) is read the same way", () => {
    const r = liftJson({ entries: { "0": { uid: 0, key: ["k"], content: "c", depth: Infinity } } }, { extras: false, fileName: "Book.json" });
    expect(r.report.changes.filter((c) => c.step === "lift.not-finite").map((c) => c.path)).toStrictEqual(["/entries/0/depth"]);
    expect(finiteCopy(r.doc, () => {})).toBe(r.doc);
  });

  test(`past ${MAX_NON_FINITE} the import is refused`, () => {
    const input = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "x", extensions: { many: Array(1001).fill(NaN) } } };
    expect(() => liftJson(input)).toThrow(ReadError);
    expect(() => liftJson(input)).toThrow(TOO_MANY_NON_FINITE);
    const text = `{"spec":"chara_card_v3","spec_version":"3.0","data":{"name":"x","extensions":{"many":[${Array(1001).fill("1e400").join(",")}]}}}`;
    expect(() => liftFile(new TextEncoder().encode(text), "many.json")).toThrow(TOO_MANY_NON_FINITE);
  });
});

const v4Card = (extensions: JsonObject): JsonObject => {
  const r = liftJson({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "x" } }, { extras: false });
  const doc = r.doc;
  (doc.data as JsonObject).extensions = extensions;
  return doc;
};

describe("validate", () => {
  test("each such number is a schema error at its pointer, in code point order, with no other schema errors", () => {
    const doc = v4Card({ b: NaN, a: [Infinity], "\u{10000}": -Infinity, "￿": NaN });
    (doc.data as JsonObject).name = 5 as unknown as Json; // a schema error the non-finite errors stand in for
    const errors = validate(doc, "card").filter((d) => d.rule === "schema");
    expect(errors.map((d) => [d.path, d.severity, d.message])).toStrictEqual([
      ["/data/extensions/a/0", "error", "a number that is not finite: JSON has none"],
      ["/data/extensions/b", "error", "a number that is not finite: JSON has none"],
      ["/data/extensions/￿", "error", "a number that is not finite: JSON has none"],
      ["/data/extensions/\u{10000}", "error", "a number that is not finite: JSON has none"],
    ]);
  });

  test(`past ${MAX_NON_FINITE}: one error at the root, "/" (ccedit's root path; the reference's "")`, () => {
    const errors = validate(v4Card({ many: Array(1001).fill(NaN) }), "card").filter((d) => d.rule === "schema");
    expect(errors.map((d) => [d.path, d.message])).toStrictEqual([["/", TOO_MANY_NON_FINITE]]);
  });
});

describe("unwritable (phase 16 Task 3)", () => {
  test("null for a value JSON can hold, a boxed finite number and a shared or cyclic container included", () => {
    const shared = { a: 1 };
    const cyclic: JsonObject = { b: [shared, shared] };
    (cyclic.b as Json[]).push(cyclic as Json);
    expect(unwritable({ a: [1, "x", null, true, { b: -2.5 }], c: new Number(5) })).toBe(null);
    expect(unwritable(cyclic)).toBe(null);
  });
  test("a number that isn't finite, boxed or not, from this realm or another", () => {
    for (const v of [NaN, -Infinity, new Number(Infinity), runInNewContext("new Number(NaN)") as unknown]) {
      expect(unwritable({ x: [v] })).toBe("not-finite");
    }
  });
  test("a BigInt, boxed or not, from this realm or another", () => {
    for (const v of [1n, Object(1n) as unknown, runInNewContext("Object(1n)") as unknown]) expect(unwritable({ x: { y: v } })).toBe("bigint");
  });
  test("the first in JSON.stringify's order, as the reference's writers report it", () => {
    const card = (x: JsonObject) => ({ spec: "chara_card_v4", spec_version: "4.0", data: x });
    for (const [doc, why] of [[{ a: NaN, b: 1n }, "not-finite"], [{ a: 1n, b: NaN }, "bigint"], [{ a: [[1n]], b: NaN }, "bigint"],
      [{ a: [1, [2, NaN]], b: [1n] }, "not-finite"]] as const) {
      expect(unwritable(doc)).toBe(why);
      let e: unknown;
      try { refWriteJson(card(doc as unknown as JsonObject)); } catch (x) { e = x; }
      expect((e as Error).message).toBe(why === "bigint" ? BIGINT_WRITE : NOT_FINITE_WRITE);
    }
  });
});

describe("writers", () => {
  // A picture the writers take (its first chunk a 13-byte IHDR): a V3 PNG writer reads it before the card's numbers.
  const PNG = makePng();
  for (const format of ["json", "png", "charx"] as const) {
    for (const target of ["v4", "v4+v31", "v31"] as const) {
      if (format === "json" && target === "v4+v31") continue;
      test(`${format}, ${target}: WriteError, nothing written`, () => {
        const doc = v4Card({ n: NaN });
        let thrown: unknown;
        try { writeCard(doc, { assets: new Map(), image: PNG }, format, { target }); } catch (e) { thrown = e; }
        expect(thrown).toBeInstanceOf(WriteError);
        expect((thrown as WriteError).message).toBe("cannot write a number that is not finite");
      });
    }
  }
});

describe("V3 export", () => {
  test("read as absent and reported dropped by V3X step 1; the document passed in is not changed", () => {
    const doc = v4Card({ n: NaN, keep: [1, Infinity] });
    const r = v4AsV3(doc, "card", { extras: false });
    expect(r.specLosses).toStrictEqual([
      { pointer: "/data/extensions/keep/1", kind: "dropped", rule: "V3X step 1" },
      { pointer: "/data/extensions/n", kind: "dropped", rule: "V3X step 1" },
    ]);
    const ext = (r.doc.data as JsonObject).extensions as JsonObject;
    expect(ext.keep).toStrictEqual([1, null]);
    expect(finiteCopy(r.doc, () => {})).toBe(r.doc);
    expect((ext.ccedit as JsonObject).original).toStrictEqual({ "/data/extensions/keep/1": "Infinity", "/data/extensions/n": "NaN" });
    expect(((doc.data as JsonObject).extensions as JsonObject).n).toBeNaN();
  });

  test(`past ${MAX_NON_FINITE}: WriteError`, () => {
    expect(() => v4AsV3(v4Card({ many: Array(1001).fill(NaN) }), "card")).toThrow(WriteError);
    expect(() => v4AsV3(v4Card({ many: Array(1001).fill(NaN) }), "card")).toThrow(TOO_MANY_NON_FINITE);
  });
});

describe("a huge depth", () => {
  test("@@depth is written in plain digits from 1e21 up", () => {
    expect(atDepthLines({ position: 4, depth: 1e21 })[0]).toBe("@@depth 1000000000000000000000");
    expect(atDepthLines({ position: 4, depth: 1.5e300 })[0]).toBe(`@@depth ${BigInt(1.5e300).toString()}`);
    expect(atDepthLines({ position: 4, depth: 12.7 })[0]).toBe("@@depth 12");
  });
});
