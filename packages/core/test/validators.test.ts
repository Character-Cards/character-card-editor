import { describe, expect, test } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { Ajv2020, type ErrorObject } from "ajv/dist/2020.js";
import { CARD_SCHEMA_ID, cardSchema, lorebookSchema } from "../src/validate/schemas.generated.ts";
import { card, lorebook } from "../src/validate/validators.generated.ts";
import type { ValidationError, Validator } from "../src/validate/ajv-runtime.ts";
import { equal, ucs2length } from "../src/validate/ajv-runtime.ts";

// The precompiled validators must judge exactly as Ajv compiling the schemas at run time did (phase 1's schema.ts).
const ajv = new Ajv2020({ allErrors: true, strict: false });
ajv.addSchema(cardSchema);
const runtime = { card: ajv.getSchema(CARD_SCHEMA_ID)!, lorebook: ajv.compile(lorebookSchema) };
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

describe("precompiled validators equal runtime-compiled Ajv", () => {
  test("the golden corpus is there", () => expect(golden.length).toBeGreaterThanOrEqual(19));
  for (const [kind, docs] of [["card", CARDS], ["lorebook", BOOKS]] as const) {
    for (const [name, doc] of docs) {
      test(`${kind}: ${name}`, () => {
        const ok = runtime[kind](doc);
        expect(generated[kind](doc)).toBe(ok);
        expect(shape(generated[kind].errors)).toEqual(shape(runtime[kind].errors));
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
