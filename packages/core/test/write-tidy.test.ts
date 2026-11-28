import { describe, expect, test } from "vitest";
import { liftJson } from "../src/lift/lift.ts";
import { writeCard } from "../src/write/write.ts";
import type { JsonObject } from "../src/json.ts";

const four = () => {
  const doc = liftJson({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "M" } }).doc;
  Object.assign(doc.data as JsonObject, { first_mes: "Hi {{User}} {user}", description: "{{CHAR}}" });
  return doc;
};
const decode = (b: Uint8Array) => JSON.parse(new TextDecoder().decode(b)) as JsonObject;
const empty = { assets: new Map() };

describe("export tidy", () => {
  test("case fixes only, recorded; the passed document is unchanged", () => {
    const doc = four();
    const w = writeCard(doc, empty, "json", { target: "v4", tidyMacros: true });
    const data = decode(w.bytes).data as JsonObject;
    expect(data.first_mes).toBe("Hi {{user}} {user}");
    expect(data.description).toBe("{{char}}");
    expect(w.changes.filter((c) => c.step === "write.tidy-macros").map((c) => [c.kind, c.path, c.message])).toEqual([
      ["mechanical", "/data/description", "Macros were written in their usual form: {{CHAR}} → {{char}}."],
      ["mechanical", "/data/first_mes", "Macros were written in their usual form: {{User}} → {{user}}."],
    ]);
    expect((doc.data as JsonObject).first_mes).toBe("Hi {{User}} {user}");
  });

  test("off by default: the bytes are today's", () => {
    const doc = four();
    expect(writeCard(doc, empty, "json", { target: "v4" }).bytes).toEqual(writeCard(doc, empty, "json", { target: "v4", tidyMacros: false }).bytes);
    expect((decode(writeCard(doc, empty, "json", { target: "v4" }).bytes).data as JsonObject).first_mes).toBe("Hi {{User}} {user}");
  });

  test("the V3.1 card is tidied too", () => {
    const w = writeCard(four(), empty, "json", { target: "v31", tidyMacros: true });
    expect((decode(w.bytes).data as JsonObject).first_mes).toBe("Hi {{user}} {user}");
  });
});
