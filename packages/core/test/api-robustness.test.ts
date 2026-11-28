// Phase 19 Task 3 (character-card-specs 70658ea, X8 and V6): the public entry points that take options read `null` as
// no options, as the reference's read and detect do; and a getter that throws a revoked Proxy never makes a function
// that never throws throw, nor turns another function's throw into a TypeError of ccedit's own (no catch reads a thrown
// value with a bare `instanceof`, which a revoked Proxy makes throw).
import { describe, expect, test } from "vitest";
import {
  liftFile, liftFileItems, liftJson, readRisum, textChunk, unpack, unpackItems, v4AsV3, validate, writeCard, writeV4,
  type JsonObject,
} from "../src/index.ts";
import { formAsRead } from "../src/container/safe.ts";
import { patternProblem } from "../src/validate/pattern.ts";
import { makePng } from "./helpers/png.ts";
import { writeRisum } from "./helpers/risum.ts";
import { strToU8, zipSync } from "./helpers/zip.ts";

const v4 = (): JsonObject => ({ spec: "chara_card_v4", spec_version: "4.0", data: { name: "A" } });
const json = (): Uint8Array => strToU8(JSON.stringify(v4()));
const png = (): Uint8Array => makePng([textChunk("ccv3", btoa(JSON.stringify(v4())))]);
const charx = (): Uint8Array => zipSync({ "card.json": strToU8(JSON.stringify(v4())) });

describe("null options read as no options", () => {
  const files: [string, () => Uint8Array, string][] = [["JSON", json, "a.json"], ["PNG", png, "a.png"], ["CHARX", charx, "a.charx"]];
  for (const [kind, bytes, name] of files) {
    test(`unpack, unpackItems, liftFile and liftFileItems (${kind})`, () => {
      expect(unpack(bytes(), null)).toStrictEqual(unpack(bytes()));
      expect(unpackItems(bytes(), null)).toStrictEqual(unpackItems(bytes()));
      expect(liftFile(bytes(), name, null).doc).toStrictEqual(liftFile(bytes(), name).doc);
      expect(liftFileItems(bytes(), name, null).map((i) => i.doc)).toStrictEqual(liftFileItems(bytes(), name).map((i) => i.doc));
    });
  }
  test("liftJson", () => {
    expect(liftJson(v4(), null)).toStrictEqual(liftJson(v4()));
  });
  test("readRisum", () => {
    const module = writeRisum({ name: "m", id: "x" });
    expect(readRisum(module, null)).toStrictEqual(readRisum(module));
  });
  test("validate", () => {
    expect(validate(v4(), "card", null)).toStrictEqual(validate(v4(), "card"));
  });
  test("v4AsV3 and writeV4", () => {
    expect(v4AsV3(v4(), "card", null)).toStrictEqual(v4AsV3(v4(), "card"));
    expect(writeV4(v4(), { assets: new Map() }, "json", null).bytes).toStrictEqual(writeV4(v4(), { assets: new Map() }, "json").bytes);
  });
});

describe("a getter that throws a revoked Proxy", () => {
  const revoked = (): object => {
    const r = Proxy.revocable({}, {});
    r.revoke();
    return r.proxy;
  };
  /** A V4 card with a getter that throws a revoked Proxy: on `spec`, on `spec_version`, in `data`, or in an AICC card's original. */
  const hostile = (where: "spec" | "top" | "data" | "original"): JsonObject => {
    const getter = { get() { throw revoked(); }, enumerable: true };
    if (where === "spec") return Object.defineProperty(v4(), "spec", getter) as JsonObject;
    if (where === "top") return Object.defineProperty(v4(), "spec_version", getter) as JsonObject;
    if (where === "data") return { ...v4(), data: Object.defineProperty({ name: "A" }, "description", getter) } as JsonObject;
    const original = Object.defineProperty({ spec: "chara_card_v3" }, "data", getter);
    return { spec: "aicc_card", data: { name: "A", imported_from: { original } } } as unknown as JsonObject;
  };
  const WHERE = ["spec", "top", "data", "original"] as const;
  /** The value `run` threw: the revoked Proxy itself (the getter's own throw, passed on), or ccedit's own error. */
  function thrown(run: () => unknown): unknown {
    try {
      run();
    } catch (e) {
      return e;
    }
    return undefined;
  }
  const isRevoked = (e: unknown): boolean => {
    if (typeof e !== "object" || e === null) return false;
    try {
      Object.getPrototypeOf(e);
      return false;
    } catch {
      return true;
    }
  };

  // The functions that never throw.
  test.each(WHERE)("formAsRead never throws (%s)", (w) => {
    expect(() => formAsRead(hostile(w))).not.toThrow();
  });
  test("patternProblem never throws", () => {
    expect(patternProblem("/(/")).toEqual(expect.any(String));
  });

  // The functions that throw: the getter's own throw passes through, never a TypeError of a catch's `instanceof`.
  test.each(WHERE)("validate passes the getter's throw on (%s)", (w) => {
    expect(isRevoked(thrown(() => validate(hostile(w), "card")))).toBe(true);
  });
  test.each(WHERE)("liftJson passes the getter's throw on (%s)", (w) => {
    expect(isRevoked(thrown(() => liftJson(hostile(w))))).toBe(true);
  });
  test.each(WHERE)("v4AsV3 passes the getter's throw on (%s)", (w) => {
    if (w === "original") return; // no V4 card: refused before anything is read
    expect(isRevoked(thrown(() => v4AsV3(hostile(w), "card", { extras: false })))).toBe(true);
  });
  test.each(WHERE)("writeCard passes the getter's throw on (%s)", (w) => {
    if (w === "original") return;
    for (const format of ["json", "png", "charx"] as const) {
      const e = thrown(() => writeCard(hostile(w), { assets: new Map(), image: makePng() }, format, { target: format === "json" ? "v31" : "v4+v31" }));
      expect(isRevoked(e), `${format}`).toBe(true);
    }
  });
});
