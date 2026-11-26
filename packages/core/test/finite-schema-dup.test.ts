// Phase 15 final fix: a not-finite number inside an entry field the schema pass drops is reported once (one loss
// change) and kept once (one original), by the step that read it as absent, not again by the schema pass.
import { describe, expect, test } from "vitest";
import { liftJson } from "../src/lift/lift.ts";
import type { JsonObject } from "../src/json.ts";

const kept = (h: JsonObject): JsonObject => (((h.extensions as JsonObject | undefined)?.ccedit as JsonObject | undefined)?.original as JsonObject | undefined) ?? {};
const lift = (priority: unknown) => liftJson({
  spec: "chara_card_v3", spec_version: "3.0",
  data: { name: "M", character_book: { extensions: {}, entries: [{ keys: ["k"], content: "c", enabled: true, insertion_order: 0, extensions: {}, priority }] } },
});

describe("a not-finite number in an entry field the schema drops", () => {
  const r = lift({ a: Infinity });
  const data = r.doc.data as JsonObject;
  const entry = ((data.character_book as JsonObject).entries as JsonObject[])[0]!;

  test("is one loss change, not two", () => {
    const losses = r.report.changes.filter((c) => c.kind === "loss" && c.path.includes("/entries/0/priority"));
    expect(losses.map((c) => c.step)).toStrictEqual(["lift.not-finite"]);
  });

  test("has one kept original, at the card, as the text", () => {
    expect(kept(data)).toStrictEqual({ "/data/character_book/entries/0/priority/a": "Infinity" });
    expect(kept(entry)).toStrictEqual({});
  });

  test("a sibling value the drop takes is still reported and kept", () => {
    const both = lift({ a: Infinity, b: 1 });
    const e = (((both.doc.data as JsonObject).character_book as JsonObject).entries as JsonObject[])[0]!;
    expect(kept(e)).toStrictEqual({ "/priority": { b: 1 } });
    expect(both.report.changes.filter((c) => c.step === "schema" && c.kind === "loss")).toHaveLength(1);
  });
});
