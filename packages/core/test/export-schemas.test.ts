import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { v4AsV3 } from "../src/down/down.ts";
import { SCHEMAS, convertCases, validityCases } from "./helpers/spec-fixtures.ts";

// What v4AsV3 writes must pass the spec's own V3 / 3.1 schemas (chosen by the written spec_version).
const ajv = new Ajv2020({ allErrors: true, strict: false });
const load = (p: string) => JSON.parse(readFileSync(join(SCHEMAS, p), "utf8"));
// The schemas $ref each other by relative file name (../v3/card.schema.json), so each goes in under its path.
for (const p of ["v3/card.schema.json", "v3/lorebook.schema.json", "v3.1/card.schema.json"]) ajv.addSchema(load(p), p);
const v30 = ajv.getSchema("v3/card.schema.json")!;
const v31 = ajv.getSchema("v3.1/card.schema.json")!;
const book = ajv.getSchema("v3/lorebook.schema.json")!;

type Doc = Record<string, any>;
const isV4Card = (d: any): d is Doc => d && typeof d === "object" && d.spec === "chara_card_v4";

const cards: [string, Doc][] = [
  ...validityCases().filter((c) => c.valid && c.version === "v4").map((c): [string, Doc] => [`valid/v4/${c.file}`, c.doc as Doc]),
  ...convertCases().filter((c) => isV4Card(c.expected)).map((c): [string, Doc] => [`convert/${c.name}`, c.expected as Doc]),
];
const books = validityCases().filter((c) => c.valid && c.version === "v4-lorebook");

describe("v4AsV3 output against the spec schemas", () => {
  test("fixtures are found", () => {
    expect(cards.length).toBeGreaterThan(5);
    expect(books.length).toBeGreaterThan(0);
  });
  test("the schemas are not vacuous: they reject a broken card and a broken lorebook", () => {
    expect(v30({ spec: "chara_card_v3", spec_version: "3.0", data: {} })).toBe(false);
    // An otherwise valid 3.1 card, so it fails on the version alone.
    const valid31 = cards.map(([, d]) => v4AsV3(structuredClone(d), "card").doc as Doc).find((d) => d.spec_version === "3.1")!;
    expect(v31(valid31)).toBe(true);
    expect(v31({ ...valid31, spec_version: "9" })).toBe(false);
    expect(book({ entries: "x" })).toBe(false);
  });
  test("both schema versions are exercised", () => {
    const versions = new Set(cards.map(([, d]) => (v4AsV3(structuredClone(d), "card").doc as Doc).spec_version));
    expect([...versions].sort()).toEqual(["3.0", "3.1"]);
  });
  test.each(cards)("card %s", (_n, doc) => {
    const out = v4AsV3(structuredClone(doc), "card").doc as Doc;
    const validate = out.spec_version === "3.1" ? v31 : v30;
    expect(["3.0", "3.1"]).toContain(out.spec_version);
    validate(out);
    expect(validate.errors ?? []).toEqual([]);
  });
  test.each(books.map((b): [string, Doc] => [b.file, b.doc as Doc]))("lorebook %s", (_n, doc) => {
    const out = v4AsV3(structuredClone(doc), "lorebook").doc;
    book(out);
    expect(book.errors ?? []).toEqual([]);
  });
});
