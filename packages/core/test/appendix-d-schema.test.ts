import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { appendixD } from "../src/index.ts";
import { SCHEMAS } from "./helpers/spec-fixtures.ts";

const ajv = new Ajv2020({ allErrors: true, strict: false });
const load = (p: string) => JSON.parse(readFileSync(join(SCHEMAS, p), "utf8"));
for (const p of ["v3/card.schema.json", "v3/lorebook.schema.json"]) ajv.addSchema(load(p), p);
const v30 = ajv.getSchema("v3/card.schema.json")!;

test("Appendix D gives a V1 card holding only a name every field the V3 schema requires", () => {
  const { doc } = appendixD({ name: "x" });
  v30(doc);
  expect(v30.errors ?? []).toEqual([]);
  expect(doc.data).toMatchObject({ name: "x", description: "", personality: "", scenario: "", first_mes: "", mes_example: "" });
});
