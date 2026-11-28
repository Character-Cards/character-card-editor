// Appendix D's V3 schema pass (packages/CHOICES.md, "Appendix D, schema", character-card-specs cbab27a): ccedit's
// appendixD, the reference's toV3, holds the V3 card it makes from a V1 or V2 card to V3's schema field by field. Each
// expected value is written out and is also the vendored reference's result on the same input.
import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { appendixD, liftJson, validate, type Json, type JsonObject, type SpecLoss } from "../src/index.ts";
import { SCHEMAS } from "./helpers/spec-fixtures.ts";
import { toV3, toV4 } from "./helpers/reference.ts";
import { withoutOwn } from "./helpers/without-own.ts";
import { cardGenerator } from "./helpers/gen-cards.ts";

const ajv = new Ajv2020({ allErrors: true, strict: false });
const load = (p: string) => JSON.parse(readFileSync(join(SCHEMAS, p), "utf8"));
for (const p of ["v3/card.schema.json", "v3/lorebook.schema.json"]) ajv.addSchema(load(p), p);
const v30 = ajv.getSchema("v3/card.schema.json")!;

const loss = (pointer: string, rule = "§2.3", kind: SpecLoss["kind"] = "dropped"): SpecLoss => ({ pointer, kind, rule });
const v2 = (data: JsonObject): JsonObject => ({
  spec: "chara_card_v2", spec_version: "2.0",
  data: {
    name: "n", description: "", personality: "", scenario: "", first_mes: "", mes_example: "", creator_notes: "",
    system_prompt: "", post_history_instructions: "", alternate_greetings: [], tags: [], creator: "", character_version: "",
    extensions: {}, ...data,
  },
});
const dataOf = (doc: Json): JsonObject => (doc as JsonObject).data as JsonObject;
/** JSON text with each object's keys sorted: key order is not compared, as toStrictEqual doesn't. */
const canon = (v: unknown): string => JSON.stringify(v, (_, x: unknown) => (x !== null && typeof x === "object" && !Array.isArray(x)
  ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x));

/** ccedit's Appendix D against toV3: the losses equal `expected`, and the cards are the same. */
function same(input: JsonObject, expected: SpecLoss[]) {
  const ours = appendixD(structuredClone(input));
  const ref = toV3(structuredClone(input));
  expect(ref.losses).toStrictEqual(expected);
  expect(ours.report.specLosses).toStrictEqual(ref.losses);
  expect(withoutOwn(ours.doc)).toStrictEqual(ref.card);
  return ours;
}

test("Appendix D gives a V1 card holding only a name every field the V3 schema requires", () => {
  const { doc } = appendixD({ name: "x" });
  v30(doc);
  expect(v30.errors ?? []).toEqual([]);
  expect(doc.data).toMatchObject({ name: "x", description: "", personality: "", scenario: "", first_mes: "", mes_example: "" });
});

describe("the V3 schema pass, rule by rule", () => {
  test("lists are read item by item: tags keep their strings, greetings keep their places, null items unreported", () => {
    const ours = same(v2({ tags: ["a", 5, null, "b"], alternate_greetings: ["x", null, 7], group_only_greetings: [true, "y"] }), [
      loss("/data/alternate_greetings/2"), loss("/data/group_only_greetings/0"), loss("/data/tags/1"),
    ]);
    expect(dataOf(ours.doc).tags).toStrictEqual(["a", "b"]);
    expect(dataOf(ours.doc).alternate_greetings).toStrictEqual(["x", "", ""]);
    expect(dataOf(ours.doc).group_only_greetings).toStrictEqual(["", "y"]);
  });
  test("a required field of data of the wrong type gets its default, reported; a null one unreported", () => {
    const ours = same(v2({ description: 5, personality: null, extensions: [], tags: "x" }), [
      loss("/data/description"), loss("/data/extensions"), loss("/data/tags"),
    ]);
    expect(dataOf(ours.doc)).toMatchObject({ description: "", personality: "", extensions: {}, tags: [] });
  });
  test("an entry missing required fields gets §13.4 step 1's defaults, unreported; wrong types reported", () => {
    const ours = same(v2({ character_book: { extensions: {}, entries: [{}, { keys: ["k", 3], content: 4, enabled: "yes", insertion_order: null }] } }), [
      loss("/data/character_book/entries/1/content"), loss("/data/character_book/entries/1/enabled"), loss("/data/character_book/entries/1/keys/1"),
    ]);
    const entries = (dataOf(ours.doc).character_book as JsonObject).entries as JsonObject[];
    expect(entries[0]).toStrictEqual({ use_regex: false, enabled: true, insertion_order: 0, keys: [], extensions: {}, content: "" });
    expect(entries[1]).toMatchObject({ keys: ["k"], content: "", enabled: true, insertion_order: 0 });
  });
  test("an entry whose extensions is no object, and an item that is no object, are dropped whole; a null item unreported", () => {
    const ours = same(v2({ character_book: { extensions: {}, entries: [{ extensions: 5 }, 3, null, { keys: [] }] } }), [
      loss("/data/character_book/entries/0"), loss("/data/character_book/entries/1"),
    ]);
    expect(((dataOf(ours.doc).character_book as JsonObject).entries as Json[]).length).toBe(1);
  });
  test("a lorebook without extensions or entries gets them, unreported; one that is no object is dropped", () => {
    const ours = same(v2({ character_book: {} }), []);
    expect(dataOf(ours.doc).character_book).toStrictEqual({ extensions: {}, entries: [] });
    same(v2({ character_book: 5 }), [loss("/data/character_book")]);
    same(v2({ character_book: { extensions: 5, entries: "x" } }), [loss("/data/character_book/entries"), loss("/data/character_book/extensions")]);
  });
  test("creator_notes_multilingual is read key by key", () => {
    const ours = same(v2({ creator_notes_multilingual: { fr: "a", french: "b", de: null, EN: "c", ja: 5 } }), [
      loss("/data/creator_notes_multilingual/EN"), loss("/data/creator_notes_multilingual/french"), loss("/data/creator_notes_multilingual/ja"),
    ]);
    expect(dataOf(ours.doc).creator_notes_multilingual).toStrictEqual({ fr: "a" });
    same(v2({ creator_notes_multilingual: "x" }), [loss("/data/creator_notes_multilingual")]);
  });
  test("source loses its null items, and is dropped whole for an item of another type", () => {
    const ours = same(v2({ source: ["a", null] }), []);
    expect(dataOf(ours.doc).source).toStrictEqual(["a"]);
    const bad = same(v2({ source: ["a", 5, null] }), [loss("/data/source")]);
    expect(Object.hasOwn(dataOf(bad.doc), "source")).toBe(false);
  });
  test("a null in a field V3 doesn't require is read as absent, unreported; a refused value is dropped", () => {
    const ours = same(v2({ nickname: null, creation_date: null, modification_date: "x" }), [loss("/data/modification_date")]);
    for (const k of ["nickname", "creation_date", "modification_date"]) expect(Object.hasOwn(dataOf(ours.doc), k)).toBe(false);
  });
  test("assets: one V3 refuses is dropped at its index; two icons with no main: the first is named main", () => {
    const ours = same(v2({ assets: [null, { type: "icon", uri: "ccdefault:", name: "a", ext: "png" }, 5, { type: "icon", uri: "u", name: "b", ext: "PNG" }, { type: "icon", uri: "u", name: "c", ext: "png" }] }), [
      loss("/data/assets/1/name", "§2.3", "changed"), loss("/data/assets/2"), loss("/data/assets/3"),
    ]);
    expect((dataOf(ours.doc).assets as JsonObject[]).map((a) => a.name)).toStrictEqual(["main", "c"]);
  });
  test("a variant_of: \"main\" that names no asset is dropped before an icon is named main", () => {
    const icons = [{ type: "icon", uri: "u", name: "a", ext: "png" }, { type: "icon", uri: "u", name: "b", ext: "png" }];
    const ours = same(v2({ assets: icons, extensions: { asset_info: [{ type: "icon", name: "b", variant_of: "main" }] } }), [
      loss("/data/assets/0/name", "§2.3", "changed"), loss("/data/extensions/asset_info/0/variant_of"),
    ]);
    expect((dataOf(ours.doc).extensions as JsonObject).asset_info).toStrictEqual([{ type: "icon", name: "b" }]);
  });
  test("two main icons and two main backgrounds: the later ones become main2, main3, skipping a name in use", () => {
    const a = (type: string, name: string) => ({ type, uri: "u", name, ext: "png" });
    same(v2({ assets: [a("icon", "main"), a("icon", "main"), a("icon", "main2"), a("icon", "main"), a("background", "main"), a("background", "main")],
      extensions: { asset_info: [{ type: "icon", name: "x", variant_of: "main3" }] } }), [
      loss("/data/assets/1/name", "§2.3", "changed"), loss("/data/assets/3/name", "§2.3", "changed"), loss("/data/assets/5/name", "§2.3", "changed"),
    ]);
  });
  test("an extensions of the wrong type: the pass's original and the V2 step's are each kept once (fix round 1)", () => {
    const input = v2({ extensions: "x", group_only_greetings: 5, character_book: { extensions: {}, entries: [{ keys: [], content: "", use_regex: "yes" }] } });
    const ours = same(input, [
      loss("/data/character_book/entries/0/use_regex", "Appendix D"), loss("/data/extensions"), loss("/data/group_only_greetings", "Appendix D"),
    ]);
    const ext = dataOf(ours.doc).extensions as JsonObject;
    expect((ext.ccedit as JsonObject).original).toStrictEqual({
      "/data/extensions": "x", "/data/group_only_greetings": 5, "/data/character_book/entries/0/use_regex": "yes",
    });
  });
  test("a V1 card with data gets the pass too", () => {
    same({ name: "a", data: { name: "a", tags: ["x", 1], character_book: {} } }, [loss("/data/tags/1")]);
  });
  test("the appd fixtures' inputs give valid V3 cards", () => {
    for (const input of [
      v2({ group_only_greetings: ["a", null, 5], source: ["u", null], nickname: null, creator_notes_multilingual: { fr: "x", french: "y" } }),
      { name: "a", data: { name: "a", character_book: { entries: [{ keys: ["k"] }, {}] } } },
    ]) {
      const { doc } = appendixD(structuredClone(input));
      v30(doc);
      expect(v30.errors ?? []).toEqual([]);
    }
  });
});

describe("toV4: the lorebook and the report's pointers (CHOICES \"Step 3, schema\")", () => {
  const v3 = (data: JsonObject, spec_version = "3.0"): JsonObject => ({ spec: "chara_card_v3", spec_version, data: { name: "n", ...data } });
  const originals = (holder: Json | undefined): JsonObject =>
    (((holder as JsonObject).extensions as JsonObject).ccedit as JsonObject).original as JsonObject;
  /** Extras off equals toV4 with `expected` losses; extras on the card is valid. Returns the extras-on lift. */
  function lifted(input: JsonObject, expected: SpecLoss[]) {
    const ours = liftJson(structuredClone(input), { extras: false });
    const ref = toV4(structuredClone(input));
    expect(ref.losses).toStrictEqual(expected);
    expect(ours.report.specLosses).toStrictEqual(ref.losses);
    expect(withoutOwn(ours.doc)).toStrictEqual(ref.card);
    const on = liftJson(structuredClone(input));
    expect(validate(on.doc, "card").filter((d) => d.rule === "schema" && d.severity === "error")).toStrictEqual([]);
    return on;
  }
  test("a lorebook of the wrong type is dropped; its entries and extensions of the wrong type get their defaults", () => {
    const on = lifted(v3({ character_book: "x" }), [loss("/data/character_book")]);
    expect(originals(on.doc.data)["/data/character_book"]).toBe("x");
    const book = lifted(v3({ character_book: { entries: 5, extensions: [] } }), [loss("/data/character_book/entries"), loss("/data/character_book/extensions")]);
    expect(originals(dataOf(book.doc).character_book)).toMatchObject({ "/entries": 5, "/extensions": [] });
    lifted(v3({ character_book: { name: "b" } }), []);
  });
  test("an entry whose extensions is no object is dropped whole, as toV4's schema check drops it", () => {
    const on = lifted(v3({ character_book: { entries: [{ keys: ["k"], content: "c", extensions: 5, comment: 1 }, { keys: ["j"], content: "d" }] } }), [
      loss("/data/character_book/entries/0"), loss("/data/character_book/entries/0/comment"),
    ]);
    // Extras on, the entry is mended ({}) and kept, with the original.
    const entries = (dataOf(on.doc).character_book as JsonObject).entries as JsonObject[];
    expect(entries).toHaveLength(2);
    expect(originals(entries[0])["/extensions"]).toBe(5);
  });
  test("an asset is reported at its index in the input, which counts the null items", () => {
    lifted(v3({ assets: [null, { type: "icon", uri: "ccdefault:", name: "main", ext: "png" }, null, { type: 5, uri: "u", name: "x", ext: "png" }] }), [loss("/data/assets/3")]);
  });
  test("an asset_info lang that is no tag is reported where the input has it, and not moved; variant_of still is", () => {
    const icon = { type: "icon", uri: "ccdefault:", name: "main", ext: "png" };
    const on = lifted(v3({ assets: [icon], extensions: { asset_info: [{ type: "icon", name: "main", lang: "not a tag", variant_of: "x" }] } }, "3.1"), [
      loss("/data/extensions/asset_info/0/lang", "§13.3"),
    ]);
    expect((dataOf(on.doc).assets as JsonObject[])[0]).toStrictEqual({ ...icon, variant_of: "x" });
    expect(originals(on.doc.data)["/data/extensions/asset_info/0/lang"]).toBe("not a tag");
  });
  test("a localizations of the wrong type that creator_notes_multilingual's locales replace is reported at /data/localizations", () => {
    const on = lifted(v3({ localizations: "fr", creator_notes_multilingual: { fr: "Notes." } }), [loss("/data/localizations")]);
    expect(dataOf(on.doc).localizations).toStrictEqual({ fr: { creator_notes: "Notes." } });
    expect(originals(on.doc.data)["/data/localizations"]).toBe("fr");
  });
  test("a card's own localizations stop creator_notes_multilingual becoming locales, as step 4 reads them", () => {
    lifted(v3({ localizations: { de: { name: "z" } }, creator_notes_multilingual: { fr: "Notes." } }), [loss("/data/creator_notes_multilingual", "§13.2 step 4")]);
    lifted(v3({ localizations: { de: { name: "z" } }, creator_notes_multilingual: {} }), []);
  });
});

describe("generated V1 and V2 cards", { timeout: 60_000 }, () => {
  const next = cardGenerator(18_2);
  const cards = Array.from({ length: 6000 }, next);
  // [§ phase 19 T2] toV3 fills missing required `data` fields (unreported) and follows renamed asset names; ccedit does not yet.
  // A card with a missing required field, or that has assets or an asset_info, is known; every other card is strict.
  const REQUIRED = ["name", "description", "personality", "scenario", "first_mes", "mes_example", "creator_notes", "system_prompt",
    "post_history_instructions", "alternate_greetings", "tags", "creator", "character_version", "extensions"];
  const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
  const knownT2 = (card: unknown): boolean => {
    if (!isObj(card)) return false;
    const data = card.spec === undefined ? card : card.data;
    if (!isObj(data)) return true;
    if (REQUIRED.some((k) => data[k] === undefined || data[k] === null)) return true;
    return Object.hasOwn(data, "assets") || (isObj(data.extensions) && Object.hasOwn(data.extensions, "asset_info"));
  };
  const strict = cards.filter((c) => !knownT2(c));
  test("the generated cards keep strict cases", () => expect(strict.length).toBeGreaterThan(50));
  test("appendixD equals toV3, card and losses (cards without a T2 cause)", () => {
    const bad: string[] = [];
    for (const card of strict) {
      const ours = appendixD(structuredClone(card));
      const ref = toV3(structuredClone(card));
      const a = canon([withoutOwn(ours.doc), ours.report.specLosses]);
      const b = canon([ref.card, ref.losses]);
      if (a !== b && bad.length < 3) bad.push(`input ${JSON.stringify(card)}
ours  ${a}
ref   ${b}`);
    }
    expect(bad).toStrictEqual([]);
  });
  test("the V3 card is valid whenever the reference's is (cards without a T2 cause)", () => {
    for (const card of strict) {
      const ref = toV3(structuredClone(card));
      if (!v30(ref.card)) continue;
      const { doc } = appendixD(structuredClone(card));
      expect(v30(doc), JSON.stringify(card)).toBe(true);
    }
  });
  test("the lift with extras off equals toV4", () => {
    const bad: string[] = [];
    for (const card of cards) {
      const ours = liftJson(structuredClone(card), { extras: false });
      const ref = toV4(structuredClone(card));
      const a = canon([withoutOwn(ours.doc), ours.report.specLosses]);
      const b = canon([ref.card, ref.losses]);
      if (a !== b && bad.length < 3) bad.push(`input ${JSON.stringify(card)}\nours  ${a}\nref   ${b}`);
    }
    expect(bad).toStrictEqual([]);
  });
  test("the lift with extras on gives a schema-valid V4 card", () => {
    for (const card of cards) {
      const { doc } = liftJson(structuredClone(card));
      const errors = validate(doc, "card").filter((d) => d.rule === "schema" && d.severity === "error");
      expect(errors.map((d) => d.path), JSON.stringify(card)).toStrictEqual([]);
    }
  });
});
