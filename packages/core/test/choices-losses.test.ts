// Phase 11 Task 3: the loss report as the reference libraries give it (packages/CHOICES.md at character-card-specs
// 7344f8e). Each test is titled with the CHOICES row it holds ccedit to; the expected losses are the vendored reference
// library's toV4(...).losses on the same input, and are also written out, so a test can't pass by both sides giving
// nothing. ccedit runs the spec's base path (extras off), as the cross-check does. Each loss ccedit adds also keeps
// the value under extensions.ccedit.original. The rows whose output differs with extras on check that output too:
// valid V4, the original kept.
import { describe, expect, test } from "vitest";
import { appendixD, isObject, liftJson, validate, type Json, type JsonObject, type SpecLoss } from "../src/index.ts";
import { Recorder } from "../src/recorder.ts";
import { toV3, toV4 } from "./helpers/reference.ts";
import { withoutOwn } from "./helpers/without-own.ts";

const v3 = (data: JsonObject = {}, top: JsonObject = {}): JsonObject =>
  ({ spec: "chara_card_v3", spec_version: "3.0", ...top, data: { name: "n", ...data } });
const v31 = (extensions: JsonObject, data: JsonObject = {}): JsonObject =>
  ({ spec: "chara_card_v3", spec_version: "3.1", data: { name: "n", ...data, extensions } });
const v2 = (data: JsonObject = {}, top: JsonObject = {}): JsonObject =>
  ({ spec: "chara_card_v2", spec_version: "2.0", ...top, data: { name: "n", ...data } });
const entry = (fields: JsonObject = {}): JsonObject => ({ keys: ["k"], content: "c", ...fields });
const book = (...entries: Json[]): JsonObject => v3({ character_book: { entries } });

const loss = (pointer: string, rule: string, kind: SpecLoss["kind"] = "dropped"): SpecLoss => ({ pointer, kind, rule });
const at = (v: Json | undefined, ...path: (string | number)[]): Json | undefined =>
  path.reduce<Json | undefined>((o, k) => (o === undefined || o === null ? undefined : (o as Record<string | number, Json>)[k as never]), v);
const originalOf = (holder: Json | undefined): JsonObject => (at(holder, "extensions", "ccedit", "original") ?? {}) as JsonObject;
const entryOf = (doc: Json, i = 0): Json => at(doc, "data", "character_book", "entries", i)!;
const schemaErrors = (doc: JsonObject, kind: "card" | "lorebook" = "card") =>
  validate(doc, kind).filter((d) => d.rule === "schema" && d.severity === "error").map((d) => `${d.path}: ${d.message}`);

/** ccedit's spec losses (extras off) equal the reference's, which equal `expected`. Returns the extras-off lift. */
function same(input: JsonObject, expected: SpecLoss[]) {
  const ours = liftJson(structuredClone(input), { extras: false });
  const ref = toV4(structuredClone(input));
  expect(ref.losses).toStrictEqual(expected);
  expect(ours.report.specLosses).toStrictEqual(ref.losses);
  return { ours, ref };
}
/** The extras-off card equals the reference's (ccedit's own keys removed). */
function sameCard(input: JsonObject) {
  const ours = liftJson(structuredClone(input), { extras: false });
  expect(withoutOwn(ours.doc)).toStrictEqual(toV4(structuredClone(input)).card);
  return ours.doc;
}

describe("The loss report: order", () => {
  test("Order: by pointer in code-point order, then kind, then rule; repeats dropped", () => {
    const rec = new Recorder();
    rec.specLoss("/\u{1F600}", "dropped", "§13.2 step 1");
    rec.specLoss("/Ａ", "dropped", "§13.2 step 1");
    rec.specLoss("/x/2", "dropped", "§2.3");
    rec.specLoss("/x/10", "dropped", "§2.3");
    rec.specLoss("/y", "kept", "§13.4 step 6");
    rec.specLoss("/y", "dropped", "§2.3");
    rec.specLoss("/y", "dropped", "§13.4 step 1");
    rec.specLoss("/y", "dropped", "§2.3");
    expect(rec.sortedSpecLosses()).toStrictEqual([
      loss("/x/10", "§2.3"), loss("/x/2", "§2.3"),
      loss("/y", "§13.4 step 1"), loss("/y", "§2.3"), loss("/y", "§13.4 step 6", "kept"),
      // U+FF21 before U+1F600: JavaScript's default sort (UTF-16 code units) would put them the other way.
      loss("/Ａ", "§13.2 step 1"), loss("/\u{1F600}", "§13.2 step 1"),
    ]);
  });
  test("Losses, order: a card's top-level keys", () => {
    same(v3({}, { "\u{1F600}": 1, "Ａ": 2 }), [loss("/Ａ", "§13.2 step 1"), loss("/\u{1F600}", "§13.2 step 1")]);
  });
});

describe("CHOICES rows: losses (phase 11 Task 3)", () => {
  test("Top-level keys: a V3 and a 3.1 card", () => {
    const { ours } = same(v3({}, { kind: "x", name: "n" }), [loss("/kind", "§13.2 step 1"), loss("/name", "§13.2 step 1")]);
    expect(originalOf(ours.doc.data as Json)["/kind"]).toBe("x");
    same({ spec: "chara_card_v3", spec_version: "3.1", kind: "x", data: { name: "n" } }, [loss("/kind", "§13.2 step 1")]);
  });
  test("Top-level keys: a V2 card's, copied by Appendix D, dropped by §13.2 step 1", () => {
    // `name` repeats data's own (SillyTavern's duplicates) and is reported too.
    const { ours } = same(v2({}, { kind: "x", name: "n" }), [loss("/kind", "§13.2 step 1"), loss("/name", "§13.2 step 1")]);
    expect(originalOf(ours.doc.data as Json)["/kind"]).toBe("x");
    same(v2({}, { name: "other" }), [loss("/name", "§13.2 step 1")]);
  });
  test("V2: Appendix D alone copies a V2 card's other top-level keys, unreported (as toV3 does)", () => {
    // Every required `data` field is present, so the test does not depend on toV3 filling them (written before phase 19 Task 2 made toV3 fill them).
    const full: JsonObject = { name: "n", description: "", personality: "", scenario: "", first_mes: "", mes_example: "", creator_notes: "", system_prompt: "",
    post_history_instructions: "", alternate_greetings: [], tags: [], creator: "", character_version: "", extensions: {} };
    for (const input of [v2(full, { kind: "x", name: "n" }), v2(full, { name: "other", extra: { a: 1 } })]) {
      const ours = appendixD(structuredClone(input));
      const ref = toV3(structuredClone(input));
      expect(ours.report.specLosses).toStrictEqual([]);
      expect(ours.report.specLosses).toStrictEqual(ref.losses);
      expect(withoutOwn(ours.doc)).toStrictEqual(ref.card);
    }
  });
  test("Top-level keys: a lorebook_v3 file", () => {
    const { ours } = same({ spec: "lorebook_v3", kind: "x", data: { entries: [] } }, [loss("/kind", "§13.4")]);
    expect(originalOf(ours.doc.data as Json)["/kind"]).toBe("x");
  });
  test("V1 with data: a top-level value that differs is dropped, rule Appendix D (unchanged)", () => {
    same({ name: "a", data: { name: "b" } }, [loss("/name", "Appendix D")]);
  });

  test("V1 fields: a wrong-typed field becomes \"\", reported dropped, rule Appendix D", () => {
    const { ours } = same({ name: "a", scenario: 5, description: null }, [loss("/scenario", "Appendix D")]);
    expect(at(ours.doc, "data", "scenario")).toBe("");
    expect(originalOf(ours.doc.data as Json)["/scenario"]).toBe(5);
  });

  test("V2: group_only_greetings null is added as [] unreported; not an array is reported, rule Appendix D", () => {
    same(v2({ group_only_greetings: null }), []);
    const { ours } = same(v2({ group_only_greetings: 5 }), [loss("/data/group_only_greetings", "Appendix D")]);
    expect(originalOf(ours.doc.data as Json)["/data/group_only_greetings"]).toBe(5);
    // An array is kept by Appendix D; its wrong-typed item is then §2.3's.
    same(v2({ group_only_greetings: [1, "x"] }), [loss("/data/group_only_greetings/0", "§2.3")]);
  });

  test("Wrong types: each replaced or removed value, at its own pointer, rule §2.3", () => {
    const input = v3({
      name: 5, description: [], creator: null, extensions: "x", group_only_greetings: "g",
      tags: ["a", null, 3, "b"], alternate_greetings: [null, 1, "x"],
    });
    const { ours } = same(input, [
      loss("/data/alternate_greetings/1", "§2.3"), loss("/data/description", "§2.3"), loss("/data/extensions", "§2.3"),
      loss("/data/group_only_greetings", "§2.3"), loss("/data/name", "§2.3"), loss("/data/tags/2", "§2.3"),
    ]);
    const original = originalOf(ours.doc.data as Json);
    expect(original["/data/name"]).toBe(5);
    expect(original["/data/extensions"]).toBe("x");
    expect(original["/data/tags"]).toStrictEqual(["a", 3, "b"]);
    expect(original["/data/alternate_greetings"]).toStrictEqual(["", 1, "x"]);
  });
  test("Wrong types: a V4 card's are not reported (toV4 returns a V4 card as it is)", () => {
    const ours = liftJson({ spec: "chara_card_v4", spec_version: "4.0", data: { name: 5 } }, { extras: false });
    expect(ours.report.specLosses).toStrictEqual([]);
  });

  test("Non-object items: each removed entries item, at its index, rule §2.3; null unreported", () => {
    const { ours } = same(book(5, "x", null, [1], entry()), [
      loss("/data/character_book/entries/0", "§2.3"), loss("/data/character_book/entries/1", "§2.3"),
      loss("/data/character_book/entries/3", "§2.3"),
    ]);
    expect(originalOf(at(ours.doc, "data", "character_book"))["/entries/3"]).toStrictEqual([1]);
    same({ spec: "lorebook_v3", data: { entries: [7, entry()] } }, [loss("/data/entries/0", "§2.3")]);
  });

  test("Step 1: each wrong-typed field, at its own pointer, rule §13.4 step 1; null unreported", () => {
    const { ours } = same(book(entry({ use_regex: "yes", enabled: 1, insertion_order: true, content: 5 }), entry({ keys: "k" }),
      entry({ keys: [null, 5, "a"], use_regex: null })), [
      loss("/data/character_book/entries/0/content", "§13.4 step 1"), loss("/data/character_book/entries/0/enabled", "§13.4 step 1"),
      loss("/data/character_book/entries/0/insertion_order", "§13.4 step 1"), loss("/data/character_book/entries/0/use_regex", "§13.4 step 1"),
      loss("/data/character_book/entries/1/keys", "§13.4 step 1"), loss("/data/character_book/entries/2/keys/1", "§13.4 step 1"),
    ]);
    expect(originalOf(entryOf(ours.doc, 0))).toMatchObject({ "/use_regex": "yes", "/enabled": 1, "/insertion_order": true, "/content": 5 });
    expect(originalOf(entryOf(ours.doc, 1))["/keys"]).toBe("k");
  });

  test("`asset_info`: one that is not an array is reported dropped, rule §13.3", () => {
    const { ours } = same(v31({ asset_info: { a: 1 } }), [loss("/data/extensions/asset_info", "§13.3")]);
    // The raw value is kept, not wrapped in a list.
    expect(originalOf(ours.doc.data as Json)["/data/extensions/asset_info"]).toStrictEqual({ a: 1 });
    same(v31({ asset_info: "x" }), [loss("/data/extensions/asset_info", "§13.3")]);
    // A null is absent (§2.3): nothing is reported or kept.
    const nulled = same(v31({ asset_info: null }), []);
    expect(originalOf(nulled.ours.doc.data as Json)["/data/extensions/asset_info"]).toBeUndefined();
    // A null item is skipped and counted: the item after it keeps its index.
    same(v31({ asset_info: [null, { type: "x", name: "n" }] }), [loss("/data/extensions/asset_info/1", "§13.3")]);
  });

  test("Step 7, the key: a non-object extensions.localizations is reported dropped, rule §13.4 step 7; null unreported", () => {
    const { ours } = same(book(entry({ extensions: { localizations: "x" } })),
      [loss("/data/character_book/entries/0/extensions/localizations", "§13.4 step 7")]);
    expect(originalOf(entryOf(ours.doc))["/extensions/localizations"]).toBe("x");
    same(book(entry({ extensions: { localizations: null } })), []);
  });

  test("Step 3: a null position is removed without a report", () => {
    same(book(entry({ position: null })), []);
    same(book(entry({ position: "x" })), [loss("/data/character_book/entries/0/position", "§13.4 step 3")]);
  });

  test("Step 5, reports: a wrong-typed secondary_keys, read as empty, is removed without a report", () => {
    const { ours } = same(book(entry({ secondary_keys: 5 })), []);
    expect(originalOf(entryOf(ours.doc))["/secondary_keys"]).toBe(5);
    same(book(entry({ selective: true, secondary_keys: { a: 1 } })), []);
    same(book(entry({ secondary_keys: ["b"] })), [loss("/data/character_book/entries/0/secondary_keys", "§13.4 step 5")]);
  });

  test("`creator_notes_multilingual`: a map that is not an object is removed without a report", () => {
    const { ours } = same(v3({ creator_notes_multilingual: ["x"] }), []);
    expect(originalOf(ours.doc.data as Json)["/data/creator_notes_multilingual"]).toStrictEqual(["x"]);
    same(v3({ creator_notes_multilingual: "x" }), []);
    // A map beside locales is still reported (unchanged).
    same(v31({ localizations: { locales: { fr: { name: "B" } } } }, { creator_notes_multilingual: { en: "x" } }),
      [loss("/data/creator_notes_multilingual", "§13.2 step 4")]);
  });
});

describe("CHOICES rows: reading, with their losses (phase 11 Task 3)", () => {
  test("Step 5, reading: string items only, not trimmed; a string split at commas, parts trimmed of spaces only", () => {
    const array = book(entry({ selective: true, secondary_keys: [1, " ", "", "b", null] }));
    same(array, []);
    const doc = sameCard(array);
    // The items that aren't text are kept (an empty key loses nothing).
    expect(originalOf(entryOf(doc))["/secondary_keys"]).toStrictEqual([1, null]);
    const text = book(entry({ selective: true, secondary_keys: " b , c\t,,d" }));
    same(text, []);
    sameCard(text);
    expect(at(entryOf(sameCard(text)), "content")).toBe("@@additional_keys b,c\t,d\nc");
    // Not selective: the keys read are not empty, so they are reported dropped.
    same(book(entry({ secondary_keys: [" "] })), [loss("/data/character_book/entries/0/secondary_keys", "§13.4 step 5")]);
    same(book(entry({ secondary_keys: [5, ""] })), []);
  });

  test("Step 6, kept: depth only when a number, role only when 0, 1 or 2; delay only when a number above 0", () => {
    const placed = book(entry({ content: "@@depth 2\nc", extensions: { position: 4, depth: "3", role: 5 } }));
    same(placed, [loss("/data/character_book/entries/0/extensions/position", "§13.4 step 6", "kept")]);
    sameCard(placed);
    same(book(entry({ content: "@@depth 2\nc", extensions: { position: 4, depth: 3, role: 1 } })), [
      loss("/data/character_book/entries/0/extensions/depth", "§13.4 step 6", "kept"),
      loss("/data/character_book/entries/0/extensions/position", "§13.4 step 6", "kept"),
      loss("/data/character_book/entries/0/extensions/role", "§13.4 step 6", "kept"),
    ]);
    same(book(entry({ extensions: { delay: "2" } }), entry({ extensions: { delay: 0.5 } }), entry({ extensions: { delay: 0 } })),
      [loss("/data/character_book/entries/1/extensions/delay", "§13.4 step 6", "kept")]);
  });

  // Phase 15 (CHOICES "Step 3, schema"): extras off, what V4 refuses is dropped and reported as the reference does.
  test("Step 7, a locale (the card's): a locale that is not an object is dropped and reported; with extras, left out and kept", () => {
    const input = v31({ localizations: { locales: { fr: "x", de: null, es: { name: "B" } } } });
    const { ours } = same(input, [loss("/data/extensions/localizations/locales/fr", "§13.3")]);
    sameCard(input);
    expect(originalOf(ours.doc.data as Json)["/data/extensions/localizations/locales/fr"]).toBe("x");
    const on = liftJson(structuredClone(input));
    expect(on.report.specLosses).toStrictEqual([]);
    expect(at(on.doc, "data", "localizations")).toStrictEqual({ es: { name: "B" } });
    expect(originalOf(on.doc.data as Json)["/data/extensions/localizations/locales/fr"]).toBe("x");
    expect(schemaErrors(on.doc)).toStrictEqual([]);
  });

  test("3.1 keys of the wrong type: the card's own talkativeness V4 refuses is dropped and reported; with extras, made valid and kept", () => {
    for (const talk of ["0.5", "lots", 3, -1, {}, true] as Json[]) {
      const input = v3({ talkativeness: talk });
      const { ours } = same(input, [loss("/data/talkativeness", "§2.3")]);
      sameCard(input);
      expect(originalOf(ours.doc.data as Json)["/data/talkativeness"], JSON.stringify(talk)).toStrictEqual(talk);
      const on = liftJson(structuredClone(input));
      expect(on.report.specLosses, JSON.stringify(talk)).toStrictEqual([]);
      expect(schemaErrors(on.doc), JSON.stringify(talk)).toStrictEqual([]);
      expect(originalOf(on.doc.data as Json)["/data/talkativeness"], JSON.stringify(talk)).toStrictEqual(talk);
    }
    // 3.1's extensions.talkativeness is read as before, with extras or without.
    same(v31({ talkativeness: "x" }), [loss("/data/extensions/talkativeness", "§13.3")]);
    sameCard(v31({ talkativeness: "0.25" }));
    sameCard(v31({ talkativeness: 3 }));
  });

  test("3.1 keys of the wrong type: the card's own depth_prompt V4 refuses is dropped and reported; with extras, made valid and kept", () => {
    const cases: Json[] = ["x", { prompt: 5, depth: "x" }, { prompt: "p", depth: 2.5 }, { prompt: "p", depth: -3 }, { depth: 1 }];
    for (const dp of cases) {
      const input = v3({ depth_prompt: dp });
      // Only the last is valid once its prompt is filled (CHOICES "Required defaults").
      same(input, isObject(dp) && dp.prompt === undefined ? [] : [loss("/data/depth_prompt", "§2.3")]);
      sameCard(input);
      const on = liftJson(structuredClone(input));
      expect(on.report.specLosses, JSON.stringify(dp)).toStrictEqual([]);
      expect(schemaErrors(on.doc), JSON.stringify(dp)).toStrictEqual([]);
    }
    const on = (dp: Json) => originalOf(liftJson(v3({ depth_prompt: dp })).doc.data as Json);
    expect(on("x")["/data/depth_prompt"]).toBe("x");
    expect(on({ prompt: 5, depth: "x" })).toMatchObject({ "/data/depth_prompt/prompt": 5, "/data/depth_prompt/depth": "x" });
    expect(on({ prompt: "p", depth: 2.5 })["/data/depth_prompt/depth"]).toBe(2.5);
    // 3.1's extensions.depth_prompt: a prompt that is not text is refused without extras, so the depth prompt is dropped
    // (as toV4 does), its depth reported first.
    const ext = v31({ depth_prompt: { prompt: 5, depth: "x" } });
    same(ext, [loss("/data/extensions/depth_prompt", "§13.3"), loss("/data/extensions/depth_prompt/depth", "§13.3")]);
    sameCard(ext);
    const extOn = liftJson(structuredClone(ext));
    expect(schemaErrors(extOn.doc)).toStrictEqual([]);
    expect(originalOf(extOn.doc.data as Json)["/data/extensions/depth_prompt/prompt"]).toBe(5);
  });
});
