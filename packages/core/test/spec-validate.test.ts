import { describe, expect, test } from "vitest";
import { liftJson, validate } from "../src/index.ts";
import { validityCases } from "./helpers/spec-fixtures.ts";

const READ_VERSIONS = new Set(["v1", "v2", "v3", "v3-lorebook", "v3.1"]);
const SCHEMA_KIND: Record<string, "card" | "lorebook"> = { v4: "card", "v4-lorebook": "lorebook" };
const schemaErrors = (doc: unknown, kind: "card" | "lorebook") =>
  validate(doc, kind).filter((d) => d.rule === "schema" && d.severity === "error");

describe("spec validity fixtures (fixtures/spec/valid, invalid)", () => {
  for (const c of validityCases()) {
    const key = `${c.version}/${c.file}`;
    const kind = SCHEMA_KIND[c.version];
    if (kind && c.valid) test(`valid ${key}`, () => expect(schemaErrors(c.doc, kind)).toStrictEqual([]));
    else if (kind) {
      test(`invalid ${key}`, () => {
        expect(schemaErrors(c.doc, kind).length).toBeGreaterThan(0);
        if (c.readerAccepts) expect(() => liftJson(c.doc)).not.toThrow();
      });
    } else if (c.valid && READ_VERSIONS.has(c.version)) {
      test(`valid ${key} lifts`, () => { expect(() => liftJson(c.doc)).not.toThrow(); });
    } else if (c.readerAccepts) {
      test(`invalid ${key} still lifts`, () => { expect(() => liftJson(c.doc)).not.toThrow(); });
    }
  }
});
