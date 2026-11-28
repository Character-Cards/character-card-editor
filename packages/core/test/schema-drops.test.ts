// Phase 15 Task 3: the values V4's schema refuses (packages/CHOICES.md, "Step 3, schema", character-card-specs 0435b11).
// Extras off, ccedit drops and reports each as the reference's toV4 does: the card and the losses equal toV4's on the
// same input (ccedit's own keys removed), and the expected losses are also written out, so a test can't pass by both
// sides giving nothing. Each dropped value is kept under extensions.ccedit.original. Extras on, ccedit's repairs run
// first and what they can't fix is dropped the same way: the output is valid V4 either way.
import { describe, expect, test } from "vitest";
import { liftJson, validate, type Json, type JsonObject, type SpecLoss } from "../src/index.ts";
import { v4Valid } from "../src/validate/schema.ts";
import { toV4 } from "./helpers/reference.ts";
import { withoutOwn } from "./helpers/without-own.ts";

const V3_DATA = {
  name: "n", description: "", personality: "", scenario: "", first_mes: "", mes_example: "", creator_notes: "",
  system_prompt: "", post_history_instructions: "", tags: [], creator: "", character_version: "",
  alternate_greetings: [], group_only_greetings: [],
};
const v3 = (data: JsonObject = {}, extensions: JsonObject = {}): JsonObject =>
  ({ spec: "chara_card_v3", spec_version: "3.0", data: { ...V3_DATA, extensions, ...data } });
const v31 = (extensions: JsonObject, data: JsonObject = {}): JsonObject =>
  ({ spec: "chara_card_v3", spec_version: "3.1", data: { ...V3_DATA, extensions, ...data } });
const entry = (fields: JsonObject = {}): JsonObject =>
  ({ keys: ["k"], content: "c", enabled: true, insertion_order: 0, use_regex: false, extensions: {}, ...fields });
const book = (...entries: Json[]): JsonObject => v3({ character_book: { extensions: {}, entries } });
const asset = (fields: JsonObject = {}): JsonObject => ({ type: "icon", uri: "ccdefault:", name: "main", ext: "png", ...fields });

const dropped = (pointer: string, rule: string): SpecLoss => ({ pointer, kind: "dropped", rule });
const at = (v: Json | undefined, ...path: (string | number)[]): Json | undefined =>
  path.reduce<Json | undefined>((o, k) => (o === undefined || o === null ? undefined : (o as Record<string | number, Json>)[k as never]), v);
const originalOf = (holder: Json | undefined): JsonObject => (at(holder, "extensions", "ccedit", "original") ?? {}) as JsonObject;
const schemaErrors = (doc: JsonObject, kind: "card" | "lorebook" = "card") =>
  validate(doc, kind).filter((d) => d.rule === "schema" && d.severity === "error").map((d) => `${d.path}: ${d.message}`);

/** Extras off: ccedit's card and losses equal the reference's, whose losses are `expected`; the output is valid V4. */
function asReference(input: JsonObject, expected: SpecLoss[], kind: "card" | "lorebook" = "card") {
  const ours = liftJson(structuredClone(input), { extras: false });
  const ref = toV4(structuredClone(input));
  expect(ref.losses).toStrictEqual(expected);
  expect(withoutOwn(ours.doc)).toStrictEqual(ref.card);
  expect(ours.report.specLosses).toStrictEqual(ref.losses);
  expect(schemaErrors(ours.doc, kind)).toStrictEqual([]);
  return ours.doc;
}
/** Extras on (the default): valid V4. */
function extrasOn(input: JsonObject, kind: "card" | "lorebook" = "card") {
  const { doc } = liftJson(structuredClone(input));
  expect(schemaErrors(doc, kind)).toStrictEqual([]);
  return doc;
}

describe("v4Valid", () => {
  test("judges a value against one part of the V4 card schema", () => {
    expect(v4Valid("#/$defs/LanguageTag", "en-US")).toBe(true);
    expect(v4Valid("#/$defs/LanguageTag", "en_US")).toBe(false);
    expect(v4Valid("#/$defs/CardData/properties/user_pov", { genders: ["male", "male"] })).toBe(false);
    expect(v4Valid("#/$defs/Asset", { type: "icon", uri: "ccdefault:", name: "main", ext: "png" })).toBe(true);
    expect(v4Valid("#/$defs/Asset/properties/ext", ".png")).toBe(false);
    expect(v4Valid("#/$defs/LorebookEntry/properties/localizations", { fr: { content: "@@depth 0\nx" } })).toBe(false);
    expect(() => v4Valid("#/$defs/Nothing", 1)).toThrow();
  });
});

describe("Step 3, schema: a moved 3.1 key V4 refuses for its field", () => {
  test("user_pov with a gender twice: dropped, reported, kept; extras on, each gender once", () => {
    const input = v31({ user_pov: { genders: ["male", "male"] } });
    const doc = asReference(input, [dropped("/data/extensions/user_pov", "§13.3")]);
    expect(originalOf(doc.data as Json)["/data/extensions/user_pov"]).toStrictEqual({ genders: ["male", "male"] });
    expect(at(extrasOn(input), "data", "user_pov")).toStrictEqual({ genders: ["male"] });
  });
  test("user_pov with a gender V4 doesn't name, and one whose genders is no list", () => {
    const input = v31({ user_pov: { genders: ["female", "other"], role: "r" } });
    const doc = asReference(input, [dropped("/data/extensions/user_pov", "§13.3")]);
    expect(originalOf(doc.data as Json)["/data/extensions/user_pov"]).toStrictEqual({ genders: ["female", "other"], role: "r" });
    const on = extrasOn(input);
    expect(at(on, "data", "user_pov")).toBeUndefined();
    expect(originalOf(on.data as Json)["/data/extensions/user_pov"]).toStrictEqual({ genders: ["female", "other"], role: "r" });
    asReference(v31({ user_pov: { genders: "male", role: 3 } }),
      [dropped("/data/extensions/user_pov", "§13.3"), dropped("/data/extensions/user_pov/genders", "§13.3")]);
  });
  test("depth_prompt with a role V4 has no name for, after its depth is read", () => {
    const input = v31({ depth_prompt: { prompt: "p", depth: 2.5, role: "narrator" } });
    const doc = asReference(input, [dropped("/data/extensions/depth_prompt", "§13.3"),
      { pointer: "/data/extensions/depth_prompt/depth", kind: "changed", rule: "§13.3" }]);
    expect(originalOf(doc.data as Json)["/data/extensions/depth_prompt"]).toStrictEqual({ prompt: "p", depth: 2.5, role: "narrator" });
    expect(at(extrasOn(input), "data", "depth_prompt")).toBeUndefined();
    asReference(v31({ depth_prompt: { prompt: 5, depth: "x" } }),
      [dropped("/data/extensions/depth_prompt", "§13.3"), dropped("/data/extensions/depth_prompt/depth", "§13.3")]);
  });
  test("a license without its id, and a narration V4 doesn't name", () => {
    const doc = asReference(v31({ license: { url: "https://x.invalid/" } }), [dropped("/data/extensions/license", "§13.3")]);
    expect(originalOf(doc.data as Json)["/data/extensions/license"]).toStrictEqual({ url: "https://x.invalid/" });
    asReference(v31({ narration: { person: "fourth" } }), [dropped("/data/extensions/narration", "§13.3")]);
    extrasOn(v31({ license: { url: "https://x.invalid/" }, narration: { person: "fourth" } }));
  });
  test("a language that is no language tag; extras on, en_US is written en-US", () => {
    const input = v31({ localizations: { language: "en_US", other: 1 } });
    const doc = asReference(input, [dropped("/data/extensions/localizations/language", "§13.3")]);
    expect(originalOf(doc.data as Json)["/data/extensions/localizations/language"]).toBe("en_US");
    expect(at(extrasOn(input), "data", "language")).toBe("en-US");
  });
});

describe("Step 3, schema: locales, one at a time", () => {
  test("a locale whose tag is no language tag or whose content V4 refuses; the others move", () => {
    const input = v31({ localizations: { locales: { fr_FR: { name: "x" }, de: { name: 5 }, it: { name: "I" }, es: "s" } } });
    const doc = asReference(input, [
      dropped("/data/extensions/localizations/locales/de", "§13.3"),
      dropped("/data/extensions/localizations/locales/es", "§13.3"),
      dropped("/data/extensions/localizations/locales/fr_FR", "§13.3"),
    ]);
    expect(originalOf(doc.data as Json)).toMatchObject({
      "/data/extensions/localizations/locales/fr_FR": { name: "x" }, "/data/extensions/localizations/locales/de": { name: 5 },
      "/data/extensions/localizations/locales/es": "s",
    });
    // Extras on: fr_FR is written fr-FR; the others are dropped and kept.
    const on = extrasOn(input);
    expect(at(on, "data", "localizations")).toStrictEqual({ "fr-FR": { name: "x" }, it: { name: "I" } });
    expect(originalOf(on.data as Json)).toMatchObject({ "/data/extensions/localizations/locales/de": { name: 5 } });
  });
  test("every locale refused: the card's localizations is left empty, as toV4 leaves it", () => {
    asReference(v31({ localizations: { locales: { fr_FR: { name: "x" } } } }), [dropped("/data/extensions/localizations/locales/fr_FR", "§13.3")]);
  });
  test("a card left with no locale reads creator_notes_multilingual (step 4 after step 3)", () => {
    const input = v31({ localizations: { locales: { fr_FR: { name: "x" } } } }, { creator_notes_multilingual: { fr: "F" } });
    const doc = asReference(input, [dropped("/data/extensions/localizations/locales/fr_FR", "§13.3")]);
    expect(at(doc, "data", "localizations")).toStrictEqual({ fr: { creator_notes: "F" } });
  });
  test("creator_notes_multilingual: a key that is no language tag makes no locale, reported", () => {
    const input = v3({ creator_notes_multilingual: { "bad tag!": "x", fr: "F", "a/b": "y" } });
    const doc = asReference(input, [
      dropped("/data/creator_notes_multilingual/a~1b", "§13.2 step 4"), dropped("/data/creator_notes_multilingual/bad tag!", "§13.2 step 4"),
    ]);
    expect(originalOf(doc.data as Json)).toMatchObject({ "/data/creator_notes_multilingual/bad tag!": "x", "/data/creator_notes_multilingual/a~1b": "y" });
    expect(at(extrasOn(input), "data", "localizations")).toStrictEqual({ fr: { creator_notes: "F" } });
  });
  test("creator_notes_multilingual: fr_FR is repaired to fr-FR before step 4 drops it (extras on); extras off equals the reference", () => {
    const input = v3({ creator_notes_multilingual: { fr_FR: "x" } });
    asReference(input, [dropped("/data/creator_notes_multilingual/fr_FR", "§13.2 step 4")]);
    expect(at(extrasOn(input), "data", "localizations")).toStrictEqual({ "fr-FR": { creator_notes: "x" } });
  });
  test("creator_notes_multilingual: fr_FR beside fr-FR (extras on) keeps fr-FR's text; fr_FR's goes to extensions.ccedit.original with a loss recorded", () => {
    const input = v3({ creator_notes_multilingual: { fr_FR: "a", "fr-FR": "b" } });
    const { doc, report } = liftJson(structuredClone(input));
    expect(at(doc, "data", "localizations")).toStrictEqual({ "fr-FR": { creator_notes: "b" } });
    expect(originalOf(at(doc, "data"))["/data/creator_notes_multilingual/fr_FR"]).toBe("a");
    expect(report.changes.some((c) => c.kind === "loss" && c.path === "/data/localizations" && JSON.stringify(c.before) === JSON.stringify({ fr_FR: "a" }))).toBe(true);
  });
  test("an entry's locales: a bad tag, a list that is no list, a locale that is no object", () => {
    const input = book(entry({ extensions: { localizations: { fr_FR: { content: "x" }, de: { keys: "k" }, it: { content: "ok" }, es: 5 } } }));
    const doc = asReference(input, [
      dropped("/data/character_book/entries/0/extensions/localizations/de", "§13.4 step 7"),
      dropped("/data/character_book/entries/0/extensions/localizations/es", "§13.4 step 7"),
      dropped("/data/character_book/entries/0/extensions/localizations/fr_FR", "§13.4 step 7"),
    ]);
    const e = at(doc, "data", "character_book", "entries", 0);
    expect(originalOf(e)).toMatchObject({
      "/extensions/localizations/fr_FR": { content: "x" }, "/extensions/localizations/de": { keys: "k" }, "/extensions/localizations/es": 5,
    });
    // Extras on: fr_FR is written fr-FR; de and es are dropped and kept.
    const on = extrasOn(input);
    expect(at(on, "data", "character_book", "entries", 0, "localizations")).toStrictEqual({ "fr-FR": { content: "x" }, it: { content: "ok" } });
    expect(originalOf(at(on, "data", "character_book", "entries", 0))).toMatchObject({ "/extensions/localizations/de": { keys: "k" } });
  });
});

describe("Step 3, schema: a card's own keys with V4 names", () => {
  test("each value V4 refuses is dropped and reported by §2.3; extras on, the repairs first", () => {
    const own = { voice: "x", language: "en_US", nickname: 5, creation_date: "2023", source: "x", talkativeness: "lots",
      depth_prompt: "x", localizations: 7, rating: "R" };
    const input = v3(own);
    const doc = asReference(input, Object.keys(own).sort().map((k) => dropped(`/data/${k}`, "§2.3")));
    for (const [k, v] of Object.entries(own)) expect(originalOf(doc.data as Json)[`/data/${k}`], k).toStrictEqual(v);
    const on = extrasOn(input);
    expect(at(on, "data", "language")).toBe("en-US");
    expect(at(on, "data", "source")).toStrictEqual(["x"]);
    expect(at(on, "data", "creation_date")).toBe(2023);
    for (const k of ["voice", "nickname", "talkativeness", "depth_prompt", "localizations", "rating"]) {
      expect(at(on, "data", k), k).toBeUndefined();
      expect(originalOf(on.data as Json)[`/data/${k}`], k).toStrictEqual(own[k as keyof typeof own]);
    }
  });
  test("a moved 3.1 key V4 refuses leaves the card's own value, which is then checked", () => {
    asReference(v31({ rating: "bad" }, { rating: "worse" }), [dropped("/data/extensions/rating", "§13.3"), dropped("/data/rating", "§2.3")]);
  });
  test("assets: a refused optional field goes; an asset whose required field is refused goes whole", () => {
    const input = v3({ assets: [asset({ lang: "english_us" }), asset({ type: "" }), { type: "icon", name: "u", ext: "png" },
      asset({ ext: ".WEBP", name: "x" }), asset({ name: "z" })] });
    const doc = asReference(input, [dropped("/data/assets/0/lang", "§2.3"), dropped("/data/assets/1", "§2.3"),
      dropped("/data/assets/2", "§2.3"), dropped("/data/assets/3", "§2.3")]);
    expect(originalOf(doc.data as Json)).toMatchObject({
      "/data/assets/0/lang": "english_us", "/data/assets/1": asset({ type: "" }), "/data/assets/2": { type: "icon", name: "u", ext: "png" },
      "/data/assets/3": asset({ ext: ".WEBP", name: "x" }),
    });
    // Extras on: the ext is written webp, so that asset stays.
    const on = extrasOn(input);
    expect((at(on, "data", "assets") as JsonObject[]).map((a) => a.name)).toStrictEqual(["main", "x", "z"]);
  });
  test("the book's fields and an entry's own fields; an entry id \"\" gets a new one", () => {
    const input = v3({ character_book: { extensions: {}, scan_depth: "4", name: 3,
      entries: [entry({ localizations: 7, name: 5 }), entry({ id: "" }), entry({ id: "" })] } });
    const doc = asReference(input, [
      dropped("/data/character_book/entries/0/localizations", "§2.3"), dropped("/data/character_book/entries/0/name", "§2.3"),
      dropped("/data/character_book/entries/1/id", "§13.4 step 2"), dropped("/data/character_book/entries/2/id", "§13.4 step 2"),
      dropped("/data/character_book/name", "§2.3"), dropped("/data/character_book/scan_depth", "§2.3"),
    ]);
    const b = at(doc, "data", "character_book");
    expect(originalOf(b)).toMatchObject({ "/scan_depth": "4", "/name": 3 });
    expect(originalOf(at(b, "entries", 0))).toMatchObject({ "/localizations": 7, "/name": 5 });
    expect(originalOf(at(b, "entries", 1))).toMatchObject({ "/id": "" });
    const on = extrasOn(input);
    expect(at(on, "data", "character_book", "scan_depth")).toBe(4);
    expect(at(on, "data", "character_book", "name")).toBeUndefined();
    expect((at(on, "data", "character_book", "entries") as JsonObject[]).map((e) => e.id)).toStrictEqual([0, 1, 2]);
  });
  test("a lorebook_v3 file: its fields at /data, its entries' at /data/entries", () => {
    const input = { spec: "lorebook_v3", data: { extensions: {}, scan_depth: "x",
      entries: [entry({ name: 5, extensions: { localizations: { x_Y: { content: "a" } } } })] } };
    const doc = asReference(input, [dropped("/data/entries/0/extensions/localizations/x_Y", "§13.4 step 7"),
      dropped("/data/entries/0/name", "§2.3"), dropped("/data/scan_depth", "§2.3")], "lorebook");
    expect(originalOf(doc.data as Json)).toMatchObject({ "/scan_depth": "x" });
    extrasOn(input, "lorebook");
  });
});

describe("Step 3, schema: extras on, a repair's kept original is not overwritten by the drop", () => {
  test("a creation_date \"-5\" read as -5, which V4 still refuses: the source text stays kept", () => {
    const on = extrasOn(v3({ creation_date: "-5" }));
    expect(at(on, "data", "creation_date")).toBeUndefined();
    expect(originalOf(on.data as Json)["/data/creation_date"]).toBe("-5");
  });
  test("a book scan_depth \"-3\" read as -3, which V4 still refuses: the source text stays kept", () => {
    const on = extrasOn(v3({ character_book: { extensions: {}, scan_depth: "-3", entries: [] } }));
    const b = at(on, "data", "character_book");
    expect(at(b, "scan_depth")).toBeUndefined();
    expect(originalOf(b)["/scan_depth"]).toBe("-3");
  });
});

describe("Step 3, schema: a V4 card is read as it is", () => {
  test("its refused values stay, extras on or off, for the editor to show with their warnings", () => {
    const card = { spec: "chara_card_v4", spec_version: "4.0", data: { ...V3_DATA, extensions: {}, voice: { gender: "robot" },
      assets: [asset(), { type: "icon", name: "u", ext: "png" }],
      character_book: { extensions: {}, entries: [{ ...entry({ name: 5 }), id: 0 }] } } };
    for (const extras of [true, false]) {
      const { doc, report } = liftJson(structuredClone(card), { extras });
      expect(at(doc, "data", "voice"), String(extras)).toStrictEqual({ gender: "robot" });
      expect((at(doc, "data", "assets") as Json[]).length).toBe(2);
      expect(at(doc, "data", "character_book", "entries", 0, "name")).toBe(5);
      expect(report.changes.filter((c) => c.step === "schema")).toStrictEqual([]);
      expect(schemaErrors(doc)).not.toStrictEqual([]);
    }
  });
});

describe("Step 3, schema: linear in the card's size", () => {
  const timed = (n: number): number => {
    const card = v3({
      assets: Array.from({ length: n }, (_, i) => asset({ name: `a${i}`, lang: "bad_lang_x", uri: `ccdefault:` })),
      character_book: { extensions: {}, entries: Array.from({ length: n }, () => entry({ name: 5 })) },
    });
    const t = performance.now();
    liftJson(card, { extras: false });
    return performance.now() - t;
  };
  test("10,000 assets and entries with a refused field each", () => {
    timed(500);
    const small = timed(2_500);
    const large = timed(10_000);
    // Four times the input: well under sixteen times the time (a quadratic pass would take about that).
    expect(large).toBeLessThan(Math.max(small * 10, 400));
  }, 20_000);
});
