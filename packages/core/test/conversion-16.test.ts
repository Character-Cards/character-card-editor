// Phase 16 Task 3: conversion and writers (packages/CHOICES.md at character-card-specs 6db1481, rows "Step 3, schema",
// "V2", "V1 with data", "JSON", "Writing, numbers"). Each expected value is written out and is also the vendored
// reference library's result on the same input, so a test can't pass by both sides giving nothing. Conversion runs the
// spec's base path (extras off), as the cross-check does; with extras on, each dropped value is kept under
// extensions.ccedit.original.
import { describe, expect, test } from "vitest";
import { appendixD, liftJson, type Json, type JsonObject, type SpecLoss } from "../src/index.ts";
import { WriteError } from "../src/errors.ts";
import { writeCard, type OutputFormat, type Target } from "../src/write/write.ts";
import { v4AsV3 } from "../src/down/down.ts";
import { CardError, exportV3, refWriteCharx, refWriteJson, refWritePng, toV3, toV4, writeCharxWithV3, writePngWithV3 } from "./helpers/reference.ts";
import { withoutOwn } from "./helpers/without-own.ts";
import { makePng } from "./helpers/png.ts";

const loss = (pointer: string, rule: string, kind: SpecLoss["kind"] = "dropped"): SpecLoss => ({ pointer, kind, rule });
const at = (v: Json | undefined, ...path: (string | number)[]): Json | undefined =>
  path.reduce<Json | undefined>((o, k) => (o === undefined || o === null ? undefined : (o as Record<string | number, Json>)[k as never]), v);
const originalOf = (holder: Json | undefined): JsonObject => (at(holder, "extensions", "ccedit", "original") ?? {}) as JsonObject;

const v3 = (data: JsonObject = {}): JsonObject => ({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "n", ...data } });
const v2 = (data: JsonObject = {}): JsonObject => ({ spec: "chara_card_v2", spec_version: "2.0", data: { name: "n", ...data } });
const v4 = (data: JsonObject = {}): JsonObject => ({
  spec: "chara_card_v4", spec_version: "4.0",
  data: {
    name: "n", description: "", personality: "", scenario: "", first_mes: "", mes_example: "", creator_notes: "",
    system_prompt: "", post_history_instructions: "", alternate_greetings: [], group_only_greetings: [], tags: [],
    creator: "", character_version: "", extensions: {}, ...data,
  },
});
const ICON: JsonObject = { type: "icon", uri: "ccdefault:", name: "main", ext: "png" };

/** ccedit's extras-off lift against toV4: the losses equal `expected`, and the cards are the same. */
function sameLift(input: JsonObject, expected: SpecLoss[]) {
  const ours = liftJson(structuredClone(input), { extras: false });
  const ref = toV4(structuredClone(input));
  expect(ref.losses).toStrictEqual(expected);
  expect(ours.report.specLosses).toStrictEqual(ref.losses);
  expect(withoutOwn(ours.doc)).toStrictEqual(ref.card);
  return ours;
}
/** ccedit's Appendix D against toV3: the losses equal `expected`, and the cards are the same. */
function sameV3(input: JsonObject, expected: SpecLoss[]) {
  const ours = appendixD(structuredClone(input));
  const ref = toV3(structuredClone(input));
  expect(ref.losses).toStrictEqual(expected);
  expect(ours.report.specLosses).toStrictEqual(ref.losses);
  expect(withoutOwn(ours.doc)).toStrictEqual(ref.card);
  return ours;
}

describe("Step 3, schema: an assets that isn't a list, an item that isn't an object", () => {
  test("assets: \"x\" on a V3 card is dropped, reported at /data/assets; the original is kept", () => {
    const input = v3({ assets: "x" });
    const ours = sameLift(input, [loss("/data/assets", "§2.3")]);
    expect(Object.hasOwn(ours.doc.data as JsonObject, "assets")).toBe(false);
    const on = liftJson(structuredClone(input));
    expect(Object.hasOwn(on.doc.data as JsonObject, "assets")).toBe(false);
    expect(originalOf(on.doc.data as Json)["/data/assets"]).toBe("x");
    expect(on.report.specLosses).toContainEqual(loss("/data/assets", "§2.3"));
  });
  test("an assets object and a V2 card's assets are dropped too", () => {
    sameLift(v3({ assets: { a: 1 } }), [loss("/data/assets", "§2.3")]);
    sameLift(v2({ assets: 5 }), [loss("/data/assets", "§2.3")]);
  });
  test("assets: [1, {...}] drops item 0, reported at /data/assets/0; the original is kept", () => {
    // A null item is absent (§2.3): it goes, and nothing is lost, so nothing is reported.
    const input = v3({ assets: [1, ICON, "s", null] });
    const ours = sameLift(input, [loss("/data/assets/0", "§2.3"), loss("/data/assets/2", "§2.3")]);
    expect(at(ours.doc, "data", "assets")).toStrictEqual([ICON]);
    const on = liftJson(structuredClone(input));
    expect(at(on.doc, "data", "assets")).toStrictEqual([ICON]);
    const original = originalOf(on.doc.data as Json);
    expect(original["/data/assets/0"]).toBe(1);
    expect(original["/data/assets/2"]).toBe("s");
  });
  test("a V4 input is read as it is, as toV4 returns it", () => {
    const input = v4({ assets: "x" });
    const ref = toV4(structuredClone(input));
    expect(ref.losses).toStrictEqual([]);
    expect(ref.card).toStrictEqual(input);
    const ours = liftJson(structuredClone(input), { extras: false });
    expect(ours.report.specLosses).toStrictEqual([]);
    expect(withoutOwn(ours.doc)).toStrictEqual(ref.card);
  });
});

describe("V2: use_regex that is not a boolean", () => {
  // A V2 card has extensions (required): ccedit keeps an original there, which withoutOwn would leave as {}.
  // Every required `data` field is present, so the test does not depend on toV3 filling them (written before phase 19 Task 2 made toV3 fill them).
  const FULL: JsonObject = { name: "n", description: "", personality: "", scenario: "", first_mes: "", mes_example: "", creator_notes: "", system_prompt: "",
    post_history_instructions: "", alternate_greetings: [], tags: [], creator: "", character_version: "", extensions: {} };
  const book = (...entries: Json[]): JsonObject => v2({ ...FULL, character_book: { entries } });
  const entry = (fields: JsonObject = {}): JsonObject => ({ keys: ["k"], content: "c", enabled: true, insertion_order: 0, extensions: {}, ...fields });
  test("Appendix D: \"yes\", [] and 1 become false, reported dropped, rule Appendix D; null becomes false unreported; the book gets its extensions", () => {
    const input = book(entry({ use_regex: "yes" }), entry({ use_regex: null }), entry({ use_regex: [] }), entry({ use_regex: 1 }), entry({ use_regex: true }));
    const ours = sameV3(input, [
      loss("/data/character_book/entries/0/use_regex", "Appendix D"),
      loss("/data/character_book/entries/2/use_regex", "Appendix D"),
      loss("/data/character_book/entries/3/use_regex", "Appendix D"),
    ]);
    const entries = at(ours.doc, "data", "character_book", "entries") as JsonObject[];
    expect(entries.map((e) => e.use_regex)).toStrictEqual([false, false, false, false, true]);
    expect(at(withoutOwn(ours.doc), "data", "character_book", "extensions")).toStrictEqual({});
  });
  test("the lift reports it as toV4 does; extras on keeps the original", () => {
    const input = book(entry({ use_regex: "yes" }));
    sameLift(input, [loss("/data/character_book/entries/0/use_regex", "Appendix D")]);
    const on = liftJson(structuredClone(input));
    const e = at(on.doc, "data", "character_book", "entries", 0);
    expect(at(e, "use_regex")).toBe(false);
    const kept = JSON.stringify(on.doc);
    expect(kept).toContain("\"/data/character_book/entries/0/use_regex\":\"yes\"");
  });
  test("a V4 entry with use_regex: \"yes\" exported to V3 becomes false, reported as exportV3 does", () => {
    const doc = v4({ character_book: { entries: [{ keys: ["k"], content: "c", use_regex: "yes", enabled: true, insertion_order: 0, extensions: {}, id: 1 }] } });
    const ours = v4AsV3(structuredClone(doc), "card", { extras: false });
    const ref = exportV3(structuredClone(doc));
    expect(at(ours.doc, "data", "character_book", "entries", 0, "use_regex")).toBe(false);
    expect(at(ref.card as Json, "data", "character_book", "entries", 0, "use_regex")).toBe(false);
    expect(ours.specLosses).toContainEqual(loss("/data/character_book/entries/0/use_regex", "V3X step 12"));
    expect(ours.specLosses).toStrictEqual(ref.losses);
  });
});

describe("V1 with data: data's required fields held to §2.3", () => {
  test("missing or null: the default, unreported", () => {
    const input = { name: "a", data: { name: "a", description: null } };
    const ours = sameV3(input, []);
    const data = ours.doc.data as JsonObject;
    for (const k of ["description", "personality", "scenario", "first_mes", "mes_example", "creator_notes", "system_prompt",
      "post_history_instructions", "creator", "character_version"]) expect(data[k]).toBe("");
    expect(data.alternate_greetings).toStrictEqual([]);
    expect(data.tags).toStrictEqual([]);
    expect(data.extensions).toStrictEqual({});
  });
  test("wrong-typed: the default, reported dropped at /data/<field>, rule Appendix D", () => {
    const input = { name: "a", data: { name: "a", description: {}, tags: "t", extensions: [], creator: 5 } };
    const ours = sameV3(input, [
      loss("/data/creator", "Appendix D"), loss("/data/description", "Appendix D"),
      loss("/data/extensions", "Appendix D"), loss("/data/tags", "Appendix D"),
    ]);
    const data = ours.doc.data as JsonObject;
    expect(data.description).toBe("");
    expect(data.tags).toStrictEqual([]);
    expect(data.creator).toBe("");
    const on = liftJson(structuredClone(input));
    const original = originalOf(on.doc.data as Json);
    expect(original["/data/description"]).toStrictEqual({});
    expect(original["/data/tags"]).toBe("t");
    expect(original["/data/creator"]).toBe(5);
  });
  test("the lift reports them as toV4 does", () => {
    sameLift({ name: "a", data: { name: "a", description: {}, tags: "t" } },
      [loss("/data/description", "Appendix D"), loss("/data/tags", "Appendix D")]);
  });
});

describe("JSON and Writing, numbers: what no writer writes", () => {
  // A picture the writers take (its first chunk a 13-byte IHDR): a V3 PNG writer reads it before the card's numbers.
  const PNG = makePng();
  const writers: [OutputFormat, Target][] = [["json", "v4"], ["json", "v31"], ["png", "v4"], ["png", "v4+v31"], ["png", "v31"],
    ["charx", "v4"], ["charx", "v4+v31"], ["charx", "v31"]];
  const thrown = (f: () => unknown): unknown => {
    try { f(); } catch (e) { return e; }
    return undefined;
  };
  const refuses = (card: unknown, message: string) => {
    for (const [format, target] of writers) {
      const e = thrown(() => writeCard(card as JsonObject, { assets: new Map(), image: PNG }, format, { target }));
      expect(e, `${format}, ${target}`).toBeInstanceOf(WriteError);
      expect((e as WriteError).message, `${format}, ${target}`).toBe(message);
    }
  };
  /** The reference's writers on the same card: each throws CardError with `message`. */
  const refRefuses = (card: unknown, message: string, writers = [refWriteJson, refWritePng, refWriteCharx]) => {
    for (const w of writers) {
      const e = thrown(() => (w as (c: unknown) => unknown)(card));
      expect(e).toBeInstanceOf(CardError);
      expect((e as Error).message).toBe(message);
    }
  };

  test("a card that isn't an object: \"a card is a JSON object\"", () => {
    for (const card of [undefined, null, 5, "x", [], [v4()]]) {
      refuses(card, "a card is a JSON object");
      refRefuses(card, "a card is a JSON object", [refWriteJson]);
    }
  });
  test("a BigInt anywhere, boxed or not: \"cannot write a BigInt\"", () => {
    for (const value of [1n, Object(2n), [3n], { deep: [{ x: 4n }] }]) {
      const card = v4({ extensions: { value } } as unknown as JsonObject);
      refuses(card, "cannot write a BigInt");
      refRefuses(card, "cannot write a BigInt");
    }
  });
  test("a boxed number that isn't finite: \"cannot write a number that is not finite\"", () => {
    for (const value of [new Number(NaN), new Number(Infinity), [new Number(-Infinity)]]) {
      const card = v4({ extensions: { value } } as unknown as JsonObject);
      refuses(card, "cannot write a number that is not finite");
      refRefuses(card, "cannot write a number that is not finite");
      expect(thrown(() => writePngWithV3(card))).toBeInstanceOf(CardError);
      expect(thrown(() => writeCharxWithV3(card))).toBeInstanceOf(CardError);
    }
  });
  test("a boxed finite number is written as its value, as JSON.stringify writes it", () => {
    const card = v4({ extensions: { value: new Number(5) } } as unknown as JsonObject);
    const ours = writeCard(card, { assets: new Map() }, "json", { target: "v4" });
    const ref = refWriteJson(card);
    expect(new TextDecoder().decode(ours.bytes)).toContain("\"value\": 5");
    expect(new TextDecoder().decode(ref)).toContain("\"value\": 5");
  });
});
