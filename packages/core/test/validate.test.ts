import { describe, expect, test } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { liftJson } from "../src/lift/lift.ts";
import { validate } from "../src/validate/index.ts";
import type { JsonObject } from "../src/json.ts";

const root = new URL("../../../fixtures/golden/inputs/", import.meta.url);
const minimal = () => liftJson({ spec: "chara_card_v3", data: { name: "M" } }).doc;

test.each(readdirSync(root).filter((f) => f.endsWith(".json")))("lifted %s is valid", (file) => {
  const { doc, kind } = liftJson(JSON.parse(readFileSync(new URL(file, root), "utf8")));
  expect(validate(doc, kind)).toEqual([]);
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
