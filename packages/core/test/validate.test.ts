import { describe, expect, test } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { liftJson } from "../src/lift/lift.ts";
import { validate } from "../src/validate/index.ts";
import { schemaDiagnostics } from "../src/validate/schema.ts";
import type { JsonObject } from "../src/json.ts";
import { refValidate } from "./helpers/reference.ts";

const root = new URL("../../../fixtures/golden/inputs/", import.meta.url);
const minimal = () => liftJson({ spec: "chara_card_v3", data: { name: "M", first_mes: "Hi." } }).doc;

const corpus = readdirSync(root).filter((f) => f.endsWith(".json")).sort();
const lifted = (file: string) => liftJson(JSON.parse(readFileSync(new URL(file, root), "utf8")));

// Phase 11: where §13 is silent and the reference libraries copy a value V4 doesn't allow (packages/CHOICES.md), the
// default lift (extras on) makes it valid and keeps the value, so the corpus still lifts with no errors.
test.each(corpus)("lifted %s has no errors", (file) => {
  const { doc, kind } = lifted(file);
  expect(validate(doc, kind).filter((d) => d.severity === "error")).toEqual([]);
});

// Warnings and notes are allowed on lifted cards: they point at what the source card itself says. (The phase 9 layout
// rules add: no greeting, entries with no key, and keys of one or two characters, which the golden inputs often have.)
test("the lifted corpus's warnings and notes", () => {
  const notes = corpus.flatMap((file) => {
    const { doc, kind } = lifted(file);
    return validate(doc, kind).filter((d) => d.severity !== "error").map((d) => `${file} ${d.severity} ${d.rule} ${d.path}`);
  });
  expect(notes).toEqual([
    "v2-card.json warning entry-key-too-common /data/character_book/entries/0/keys/0",
    "v2-labelled-31.json info greeting-empty /data/first_mes",
    "v3-assets.json info inline-missing-alt /data/assets/0/alt", // x-risu-asset "smile" has no alt
    "v3-assets.json info greeting-empty /data/first_mes",
    "v3-book-fields.json warning entry-key-too-common /data/character_book/entries/0/keys/0",
    "v3-book-fields.json info greeting-empty /data/first_mes",
    "v3-lorebook-decorators.json warning decorator-after-body /data/character_book/entries/0/content", // "@@scan_depth 3" after the text
    // "@@priority 2.5" and "@@priority high" are not whole numbers, so they stay (CHOICES "Step 9, `@@priority`").
    "v3-lorebook-decorators.json info decorator-unknown-no-fallback /data/character_book/entries/4/content",
    "v3-lorebook-decorators.json info decorator-unknown-no-fallback /data/character_book/entries/5/content",
    "v3-lorebook-decorators.json warning entry-never-triggers /data/character_book/entries/0",
    "v3-lorebook-decorators.json warning entry-never-triggers /data/character_book/entries/1",
    "v3-lorebook-decorators.json warning entry-never-triggers /data/character_book/entries/2",
    "v3-lorebook-decorators.json warning entry-never-triggers /data/character_book/entries/3",
    "v3-lorebook-decorators.json warning entry-never-triggers /data/character_book/entries/4",
    "v3-lorebook-decorators.json warning entry-never-triggers /data/character_book/entries/5",
    "v3-lorebook-decorators.json warning entry-never-triggers /data/character_book/entries/7",
    "v3-lorebook-decorators.json warning entry-never-triggers /data/character_book/entries/8",
    "v3-lorebook-decorators.json info greeting-empty /data/first_mes",
    "v3-lorebook-decorators.json info entry-empty /data/character_book/entries/8/content",
    "v3-lorebook-ids.json warning entry-never-triggers /data/character_book/entries/2",
    "v3-lorebook-ids.json warning entry-never-triggers /data/character_book/entries/3",
    "v3-lorebook-ids.json warning entry-never-triggers /data/character_book/entries/4",
    "v3-lorebook-ids.json warning entry-never-triggers /data/character_book/entries/5",
    "v3-lorebook-ids.json warning entry-key-too-common /data/character_book/entries/0/keys/0",
    "v3-lorebook-ids.json warning entry-key-too-common /data/character_book/entries/1/keys/0",
    "v3-lorebook-ids.json info greeting-empty /data/first_mes",
    "v3-lorebook-locales.json info greeting-empty /data/first_mes",
    "v3-lorebook-position.json warning entry-never-triggers /data/character_book/entries/0",
    "v3-lorebook-position.json warning entry-never-triggers /data/character_book/entries/1",
    "v3-lorebook-position.json warning entry-never-triggers /data/character_book/entries/2",
    "v3-lorebook-position.json warning entry-never-triggers /data/character_book/entries/3",
    "v3-lorebook-position.json warning entry-never-triggers /data/character_book/entries/4",
    "v3-lorebook-position.json info greeting-empty /data/first_mes",
    "v3-lorebook-secondary.json warning entry-key-too-common /data/character_book/entries/0/keys/0",
    "v3-lorebook-secondary.json warning entry-key-too-common /data/character_book/entries/1/keys/0",
    "v3-lorebook-secondary.json warning entry-key-too-common /data/character_book/entries/2/keys/0",
    "v3-lorebook-secondary.json warning entry-key-too-common /data/character_book/entries/4/keys/0",
    "v3-lorebook-secondary.json warning entry-key-too-common /data/character_book/entries/5/keys/0",
    "v3-lorebook-secondary.json info greeting-empty /data/first_mes",
    "v3-minimal.json info greeting-empty /data/first_mes",
    "v3-notes-multilingual.json info greeting-empty /data/first_mes",
    "v3-notes-with-locales.json info greeting-empty /data/first_mes",
    "v3-st-risu-extensions.json info greeting-empty /data/first_mes",
    "v3-tags-no-key.json info greeting-empty /data/first_mes",
    "v3-tags.json info greeting-empty /data/first_mes",
    "v3-talkativeness-bad.json info greeting-empty /data/first_mes",
    "v31-keys.json warning stale-translation /data/localizations/fr/alternate_greetings/1", // a made-up base hash
  ]);
});

describe("schema errors", () => {
  test("enum", () => {
    const doc = minimal();
    (doc.data as JsonObject).rating = "spicy";
    const d = validate(doc, "card");
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ rule: "schema", severity: "error", path: "/data/rating" });
    expect(d[0]!.message).toMatch(/general, mature, adult/);
  });
  test("required", () => {
    const doc = minimal();
    delete (doc.data as JsonObject).name;
    expect(validate(doc, "card")).toMatchObject([{ rule: "schema", path: "/data", message: expect.stringMatching(/name/) }]);
  });
});

describe("lint: entry ids", () => {
  const withEntries = (entries: JsonObject[]) => {
    const doc = minimal();
    (doc.data as JsonObject).character_book = { extensions: {}, entries };
    return doc;
  };
  const entry = (id?: string): JsonObject => ({ ...(id === undefined ? {} : { id }), keys: [], use_regex: false, enabled: true, content: "", insertion_order: 0, extensions: {} });
  test("duplicates", () => {
    const d = validate(withEntries([entry("a"), entry("a")]), "card").filter((x) => x.rule === "entry-id-missing-or-duplicate");
    expect(d.map((x) => x.path)).toEqual(["/data/character_book/entries/0/id", "/data/character_book/entries/1/id"]);
  });
  test("missing", () => {
    const d = validate(withEntries([entry()]), "card").filter((x) => x.rule === "entry-id-missing-or-duplicate");
    expect(d).toHaveLength(1);
  });
});

test("lorebook schema", () => {
  expect(validate({ spec: "lorebook_v4", spec_version: "4.0", data: { extensions: {}, entries: [] } }, "lorebook")).toEqual([]);
});

// Phase 18 Task 3: packages/CHOICES.md, "Validation errors" (character-card-specs cbab27a, RESULT.audit6 L9).
describe("uniqueItems: a long genders or targets list gets the short list past 100 items", () => {
  const NOTE = "more errors are not listed: this list holds more items than it has distinct values";
  const withData = (data: JsonObject): JsonObject => {
    const doc = minimal();
    Object.assign(doc.data as JsonObject, data);
    return doc;
  };
  const schema = (doc: JsonObject) => validate(doc, "card").filter((d) => d.rule === "schema");
  const script = (targets: unknown[]): JsonObject => ({ id: "s", name: "s", find: "a", replace: "b", targets } as JsonObject);
  test("a 4-item genders gets every error, the reference's too", () => {
    const doc = withData({ user_pov: { genders: ["male", "male", "female", "female"] }, name: 5 });
    const ref = refValidate(doc as never, "v4");
    expect(ref.errors.some((e) => e.message === NOTE)).toBe(false);
    const errors = schema(doc);
    expect(errors.some((d) => d.message === NOTE)).toBe(false);
    expect(errors.some((d) => d.path === "/data/name")).toBe(true);
    expect(errors.some((d) => d.path === "/data/user_pov/genders")).toBe(true);
  });
  test("at 100 items every error is listed", () => {
    const errors = schema(withData({ user_pov: { genders: new Array(100).fill("male") }, name: 5 }));
    expect(errors.some((d) => d.message === NOTE)).toBe(false);
    expect(errors.some((d) => d.path === "/data/name")).toBe(true);
  });
  test.each([
    ["genders", { user_pov: { genders: new Array(101).fill("male") } }, "/data/user_pov/genders"],
    ["a script's targets", { scripts: [script(["display"]), script(new Array(101).fill({ "0": 0 }))] }, "/data/scripts/1/targets"],
  ] as const)("past 100 items (%s): the first error and the note at that list, as the reference", (_, data, at) => {
    const doc = withData(data as unknown as JsonObject);
    const ref = refValidate(doc as never, "v4");
    expect(ref.errors.at(-1)).toStrictEqual({ pointer: at, message: NOTE });
    const errors = schema(doc);
    expect(errors).toHaveLength(2);
    expect(errors[1]).toMatchObject({ path: at, message: NOTE });
  });
});

// Phase 19 Task 3 (packages/CHOICES.md, "Validation errors", 70658ea): past 20,000 values the first error is listed,
// and under a map (the card's locales, `variables`, an asset's locales) it is the one at the map's first refused key.
describe("past 20,000 values: the first error under a map is the map's first refused key, as the reference", () => {
  const filler = new Array(20_001).fill("t");
  const withData = (data: JsonObject): JsonObject => {
    const doc = minimal();
    Object.assign(doc.data as JsonObject, { tags: filler }, data);
    return doc;
  };
  const cases: [string, JsonObject][] = [
    ["locales", { localizations: { en: { name: "a" }, fr: { name: 1 }, de: { name: 2 } } }],
    ["locales, a bad key", { localizations: { en: { name: "a" }, "not a tag!": {}, fr: { name: 1 } } }],
    ["variables", { variables: { a: "x", b: 5, c: 6 } }],
    ["an asset's locales", { assets: [{ type: "icon", uri: "ccdefault:", name: "main", ext: "png", localizations: { fr: 1, de: 2 } }] }],
  ];
  test.each(cases)("%s", (_, data) => {
    const doc = withData(data);
    const ref = refValidate(doc as never, "v4");
    expect(ref.valid).toBe(false);
    const errors = validate(doc, "card").filter((d) => d.rule === "schema");
    expect(errors.map((d) => d.path)).toStrictEqual(ref.errors.map((e) => e.pointer || "/"));
  });
  test("the first refused key is the one named", () => {
    const at = (data: JsonObject) => validate(withData(data), "card").filter((d) => d.rule === "schema")[0]!.path;
    expect(at(cases[0]![1])).toBe("/data/localizations/fr/name");
    expect(at(cases[2]![1])).toBe("/data/variables/b");
  });
});

// Phase 19 Task 3 review I2 (character-card-specs 70658ea, RESULT.audit7 V1; packages/CHOICES.md, "Validation errors"):
// Ajv's full-errors validator joined the errors of each call of a `$ref`'d schema with `concat`, so collecting them cost
// their number squared. It is generated from the schemas with each `$ref` replaced by what it names, as the
// reference's `inlined`; the errors and their order are the same.
describe("every error of a card under 20,000 values costs their number, not its square", () => {
  const withEntries = (n: number): JsonObject => {
    const doc = minimal();
    (doc.data as JsonObject).character_book = { entries: new Array(n).fill(null).map(() => ({})), extensions: {} };
    return doc;
  };
  const schema = (doc: JsonObject) => validate(doc, "card").filter((d) => d.rule === "schema");
  test("19,900 {} entries: the reference's errors, in well under a second, and a quarter of them in about a quarter of the time", { timeout: 60_000 }, () => {
    const doc = withEntries(19_900);
    const ref = refValidate(doc as never, "v4");
    const errors = schema(doc);
    expect(errors.map((d) => d.path)).toStrictEqual(ref.errors.map((e) => e.pointer || "/"));
    expect(errors.length).toBeGreaterThan(10_000);
    const time = (n: number): number => {
      const d = withEntries(n);
      const t = performance.now();
      schemaDiagnostics(d, "card"); // the schema check alone: the lint rules after it are linear, about 20 ms each here
      return performance.now() - t;
    };
    time(1_000); // warm up
    const best = (n: number): number => Math.min(time(n), time(n), time(n));
    const small = best(4_975);
    const big = best(19_900);
    expect(big).toBeLessThan(1000);
    // Linear is about 4 times the quarter; quadratic would be about 16.
    expect(big).toBeLessThan(8 * small + 100);
  });
});
