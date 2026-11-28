import { describe, expect, test } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Ajv2020, type ErrorObject } from "ajv/dist/2020.js";
import { CARD_SCHEMA_ID, cardSchema, lorebookSchema } from "../src/validate/schemas.generated.ts";
import { card, lorebook } from "../src/validate/validators.generated.ts";
import type { ValidationError, Validator } from "../src/validate/ajv-runtime.ts";
import { equal, ucs2length } from "../src/validate/ajv-runtime.ts";

// The precompiled validators must judge exactly as Ajv compiling the schemas at run time did (phase 1's schema.ts):
// the same answer and the same errors, in the same order. They are generated from the schemas with each `$ref`
// replaced by what it names (gen-validators.mjs `inlined`, phase 19 Task 3), so only an error's `schemaPath`, the
// place in the schema, differs; Ajv compiling the inlined schemas gives that too.
const ajv = new Ajv2020({ allErrors: true, strict: false });
ajv.addSchema(cardSchema);
const runtime = { card: ajv.getSchema(CARD_SCHEMA_ID)!, lorebook: ajv.compile(lorebookSchema) };
// @ts-expect-error a plain .mjs tool, no types
const { inlined, IDS: GEN_IDS } = await import("../../../tools/gen-validators.mjs");
const parsedSchemas = { "card.schema.json": cardSchema, "lorebook.schema.json": lorebookSchema };
const flat = new Ajv2020({ allErrors: true, strict: false });
for (const [name, id] of Object.entries(GEN_IDS as Record<string, string>)) flat.addSchema(inlined(parsedSchemas, name), id);
const runtimeInlined = { card: flat.getSchema((GEN_IDS as Record<string, string>)["card.schema.json"]!)!, lorebook: flat.getSchema((GEN_IDS as Record<string, string>)["lorebook.schema.json"]!)! };
const generated: Record<"card" | "lorebook", Validator> = { card, lorebook };

const expected = new URL("../../../fixtures/golden/expected/", import.meta.url);
const golden = readdirSync(expected).filter((f) => f.endsWith(".v4.json")).sort();
const read = (f: string): Record<string, any> => JSON.parse(readFileSync(new URL(f, expected), "utf8"));
const minimal = read("v3-minimal.v4.json");
const withData = (patch: Record<string, unknown>) => ({ ...minimal, data: { ...minimal.data, ...patch } });
const book = (data: Record<string, unknown>) => ({ spec: "lorebook_v4", spec_version: "4.0", data });
const entry = { id: "a", keys: ["k"], content: "x", enabled: true, insertion_order: 0, use_regex: false, extensions: {} };

const CARDS: [string, unknown][] = [
  ...golden.map((f): [string, unknown] => [f, read(f)]),
  ["missing spec", { spec_version: "4.0", data: minimal.data }],
  ["wrong spec const", { ...minimal, spec: "chara_card_v3" }],
  ["wrong spec_version", { ...minimal, spec_version: "3.0" }],
  ["name not a string", withData({ name: 1 })],
  ["tags not strings", withData({ tags: ["a", 2, null] })],
  ["bad rating enum", withData({ rating: "x-rated" })],
  ["bad language pattern", withData({ language: "english!" })],
  ["talkativeness out of range", withData({ talkativeness: 2 })],
  ["genders not unique", withData({ user_pov: { genders: ["male", "male"] } })],
  ["empty content warning (minLength, emoji ok)", withData({ content_warnings: ["", "🙂"] })],
  ["removed V3 field", withData({ creator_notes_multilingual: {} })],
  ["entry without keys", withData({ character_book: { extensions: {}, entries: [{ id: "a", content: "x" }] } })],
  ["empty object", {}],
  ["array", []],
  ["null", null],
];
const BOOKS: [string, unknown][] = [
  ["ok lorebook", book({ extensions: {}, entries: [entry] })],
  ["empty lorebook", book({ extensions: {}, entries: [] })],
  ["entries not an array", book({ extensions: {}, entries: {} })],
  ["entry with a bad field", book({ extensions: {}, entries: [{ ...entry, keys: "k", insertion_order: "1" }] })],
  ["a card checked as a lorebook", minimal],
  ["empty object", {}],
];

const shape = (errors: readonly (ErrorObject | ValidationError)[] | null | undefined) =>
  (errors ?? []).map((e) => ({ instancePath: e.instancePath, schemaPath: e.schemaPath, keyword: e.keyword, message: e.message, params: e.params }));
const withoutSchemaPath = (errors: readonly (ErrorObject | ValidationError)[] | null | undefined) =>
  shape(errors).map(({ schemaPath: _, ...rest }) => rest);

describe("precompiled validators equal runtime-compiled Ajv", () => {
  test("the golden corpus is there", () => expect(golden.length).toBeGreaterThanOrEqual(19));
  for (const [kind, docs] of [["card", CARDS], ["lorebook", BOOKS]] as const) {
    for (const [name, doc] of docs) {
      test(`${kind}: ${name}`, () => {
        const ok = runtime[kind](doc);
        expect(generated[kind](doc)).toBe(ok);
        expect(withoutSchemaPath(generated[kind].errors)).toEqual(withoutSchemaPath(runtime[kind].errors));
        expect(runtimeInlined[kind](doc)).toBe(ok);
        expect(shape(generated[kind].errors)).toEqual(shape(runtimeInlined[kind].errors));
      });
    }
  }
  test("the invalid documents are invalid", () => {
    const invalid = [...CARDS.filter(([n]) => !n.endsWith(".v4.json")).map(([, d]) => card(d)), ...BOOKS.slice(2).map(([, d]) => lorebook(d))];
    expect(invalid.every((v) => v === false)).toBe(true);
    expect(golden.every((f) => card(read(f)))).toBe(true);
  });
});

describe("ajv-runtime helpers", () => {
  test("ucs2length counts code points", () => {
    expect(ucs2length("")).toBe(0);
    expect(ucs2length("abc")).toBe(3);
    expect(ucs2length("🙂a")).toBe(2);
  });
  test("equal is JSON deep equality", () => {
    expect(equal({ a: [1, { b: null }] }, { a: [1, { b: null }] })).toBe(true);
    expect(equal({ a: 1 }, { a: 1, b: undefined })).toBe(false);
    expect(equal([1, 2], [2, 1])).toBe(false);
    expect(equal({ a: 1 }, [1])).toBe(false);
    expect(equal("1", 1)).toBe(false);
    expect(equal(null, {})).toBe(false);
  });
});

// Phase 16: the v4 parts must judge as Ajv compiling the vendored schema at run time does, so editing schemas/v4
// without regenerating (tools/gen-validators.mjs) fails here. They are also only the parts the lift uses.
describe("v4-parts are not stale", async () => {
  const { V4_PARTS, lorebookFile } = await import("../src/validate/v4-parts.generated.ts");
  const dir = new URL("../../../schemas/v4/", import.meta.url);
  const IDS = { card: "https://ccedit.invalid/schemas/v4/card.schema.json", lorebook: "https://ccedit.invalid/schemas/v4/lorebook.schema.json" };
  const disk = (f: string, $id: string) => ({ $id, ...JSON.parse(readFileSync(new URL(f, dir), "utf8")) });
  const rt = new Ajv2020({ allErrors: false, strict: false });
  rt.addSchema(disk("card.schema.json", IDS.card));
  rt.addSchema(disk("lorebook.schema.json", IDS.lorebook));
  const samples: unknown[] = [
    ...golden.flatMap((f) => [read(f), read(f).data, read(f).data.name, read(f).data.tags, read(f).data.assets?.[0]]),
    null, 0, 1.5, "", "en-US", "en_US", "x".repeat(40), [], [""], [1], {}, { fr: { name: "x" } }, { "bad tag": {} }, { genders: ["male", "male"] },
    { type: "icon", uri: "ccdefault:", name: "main", ext: "png" }, { type: "icon", uri: "x", name: "main", ext: ".png" }, entry, { ...entry, keys: [] },
    { ...entry, use_regex: 1 }, { name: "b", entries: [entry], extensions: {} }, { name: 5 },
  ];
  const pointers = Object.keys(V4_PARTS);
  test("every part gives Ajv's answer on the samples", () => {
    expect(pointers.length).toBeGreaterThan(30);
    for (const p of pointers) {
      const ajvPart = rt.getSchema(IDS.card + p)!;
      for (const s of samples) expect(V4_PARTS[p]!(s), `${p} on ${JSON.stringify(s)?.slice(0, 60)}`).toBe(ajvPart(s));
    }
    const file = rt.getSchema(IDS.lorebook)!;
    for (const s of [...samples, book({ name: "b", entries: [entry] })]) expect(lorebookFile(s)).toBe(file(s));
  });
  test("the generated file is byte for byte what tools/gen-validators.mjs writes now", async () => {
    // @ts-expect-error a plain .mjs tool, no types
    const { generateValidators } = await import("../../../tools/gen-validators.mjs");
    const root = fileURLToPath(new URL("../../../", import.meta.url));
    const commit = /character-card-specs ([0-9a-f]+)\./.exec(readFileSync(new URL("../src/validate/v4-parts.generated.ts", import.meta.url), "utf8"))![1];
    const out = new Map<string, string>();
    generateValidators(root, commit, (path: string, text: string) => out.set(path, text));
    for (const name of ["v4-parts", "validators", "schemas"]) {
      const file = new URL(`../src/validate/${name}.generated.ts`, import.meta.url);
      expect(out.get(fileURLToPath(file)), name).toBe(readFileSync(file, "utf8"));
    }
  });
  test("parts judge both ways on the samples", () => {
    for (const p of ["#/$defs/LanguageTag", "#/$defs/Asset", "#/$defs/LorebookEntry", "#/$defs/CardData/properties/name"]) {
      const results = new Set(samples.map((s) => V4_PARTS[p]!(s)));
      expect(results.size, p).toBe(2);
    }
  });
  test("only the parts the lift uses: its definitions and their fields, no other definition", () => {
    for (const unused of ["Fingerprint", "Rating", "License", "Extensions", "Voice", "Script"]) expect(pointers).not.toContain(`#/$defs/${unused}`);
    for (const used of ["#", "#/$defs/LanguageTag", "#/$defs/Localization", "#/$defs/CardData", "#/$defs/Asset", "#/$defs/Lorebook", "#/$defs/LorebookEntry"]) expect(pointers).toContain(used);
  });
});
