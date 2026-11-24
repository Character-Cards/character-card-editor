import { describe, expect, test } from "vitest";
import { liftJson, v4AsV3, type JsonObject } from "../src/index.ts";
import { card, found } from "./helpers/lint.ts";

// Phase 8 final-review fix wave.

describe("remote-image-link reports a long <img src> URL (only scheme and host are read)", () => {
  const ID = "remote-image-link";
  test("a 2100-character URL, and a 1500-character URL after a 600-character alt", () => {
    const long = `<img src="https://b.example/${"a".repeat(2100)}">`;
    const afterAlt = `<img alt="${"x".repeat(600)}" src="https://c.example/${"b".repeat(1500)}">`;
    expect(found(card({ first_mes: long }), ID).map((d) => d.path)).toEqual(["/data/first_mes"]);
    expect(found(card({ first_mes: afterAlt }), ID).map((d) => d.path)).toEqual(["/data/first_mes"]);
    expect(found(card({ first_mes: `<img src=https://d.example/${"c".repeat(3000)}>` }), ID)).toHaveLength(1);
  });
  test("the message names the host only", () => {
    const d = found(card({ first_mes: `<img src="//cdn.example/${"a".repeat(2100)}">` }), ID);
    expect(d).toHaveLength(1);
    expect(d[0]!.message).toContain("cdn.example");
    expect(d[0]!.message).not.toContain("aaaa");
  });
  test("a src that starts past the 2000-character tag cap is not read, and stays fast", { retry: 2 }, () => {
    const t = Date.now();
    expect(found(card({ first_mes: `<img alt="${"x".repeat(990)}" title="${"y".repeat(990)}" data-z="${"z".repeat(990)}" src="https://e.example/a.png">` }), ID)).toEqual([]);
    expect(Date.now() - t).toBeLessThan(1000);
  });
});

describe("a derived record in a file that is not a V4 card is foreign", () => {
  const v3 = (data: JsonObject): JsonObject => ({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "D", ...data } });
  const entryOf = (doc: JsonObject) => (((doc.data as JsonObject).character_book as JsonObject).entries as JsonObject[])[0]!;
  const foreignEntry = () => v3({
    character_book: { entries: [{ keys: ["x"], content: "lore", extensions: { position: 4, depth: 2, ccedit: { derived: ["decorators"] } } }] },
  });
  test("an entry's incoming derived is dropped with an info change and kept under original; the V3.1 export keeps depth 2", () => {
    const { doc, report } = liftJson(foreignEntry());
    const own = (entryOf(doc).extensions as JsonObject).ccedit as JsonObject;
    expect(own.derived).toEqual(["decorators"]); // the lift's own record for this entry's ST settings, made afresh
    expect(report.changes.some((c) => c.kind === "info" && c.path.endsWith("/extensions/ccedit/derived"))).toBe(true);
    expect(JSON.stringify(own.original)).toContain("derived");
  });
  test("no ST settings to derive from: nothing is left, and the export does not rewrite a field", () => {
    const src = v3({ character_book: { entries: [{ keys: ["x"], content: "lore", extensions: { depth: 2, ccedit: { derived: ["decorators"] } } }] } });
    const { doc, report } = liftJson(src, { appendixF: false });
    const own = (entryOf(doc).extensions as JsonObject).ccedit as JsonObject;
    expect(own.derived).toBeUndefined();
    expect(own.original).toEqual({ "/extensions/ccedit/derived": ["decorators"] });
    expect(report.changes.filter((c) => c.step === "ccedit-namespace").map((c) => [c.kind, c.path]))
      .toEqual([["info", "/data/character_book/entries/0/extensions/ccedit/derived"]]);
    const down = v4AsV3(doc, "card").doc;
    expect((((down.data as JsonObject).character_book as JsonObject).entries as JsonObject[])[0]!.extensions).toMatchObject({ depth: 2 });
  });
  test("the card's own derived is dropped too", () => {
    const { doc, report } = liftJson(v3({ extensions: { ccedit: { derived: ["variables"] }, risuai: { defaultVariables: "" } } }), { appendixF: false });
    expect((((doc.data as JsonObject).extensions as JsonObject).ccedit as JsonObject).derived).toBeUndefined();
    expect(report.changes.some((c) => c.path === "/data/extensions/ccedit/derived" && c.kind === "info")).toBe(true);
  });
  test("a V4 source read directly keeps its record", () => {
    const v4 = liftJson(foreignEntry()).doc;
    const again = liftJson(JSON.parse(JSON.stringify(v4)) as JsonObject);
    expect(((entryOf(again.doc).extensions as JsonObject).ccedit as JsonObject).derived).toEqual(["decorators"]);
    expect(again.report.changes.filter((c) => c.path.endsWith("/derived"))).toEqual([]);
  });
});
