// Phase 11 Task 5 (controller ruling): a lorebook's `entries` that is not a list. CHOICES "Required defaults" fills a
// book's `entries`; the reference copies a wrong-typed value. With extras off ccedit does the same; with extras on the
// output stays schema-valid (entries []), the original is kept and a loss recorded.
import { describe, expect, test } from "vitest";
import { liftJson, validate, type Json, type JsonObject } from "../src/index.ts";
import { toV4 } from "./helpers/reference.ts";
import { withoutOwn } from "./helpers/without-own.ts";

const file = { spec: "lorebook_v3", data: { extensions: {}, entries: {}, name: "b" } } as unknown as JsonObject;

describe("a lorebook's entries that is not a list", () => {
  test.fails("extras off follows the reference: the value is copied, same losses [§ phase 18 T2]", () => {
    const ours = liftJson(structuredClone(file), { extras: false });
    const ref = toV4(structuredClone(file));
    expect(withoutOwn(ours.doc)).toEqual(ref.card as Json);
    expect(ours.report.specLosses).toEqual(ref.losses);
  });
  test("extras on keeps the output valid: entries [], the original kept, a loss recorded", () => {
    const ours = liftJson(structuredClone(file));
    const data = ours.doc.data as JsonObject;
    expect(data.entries).toEqual([]);
    const original = ((data.extensions as JsonObject).ccedit as JsonObject).original as JsonObject;
    expect(original["/entries"]).toEqual({});
    expect(ours.report.changes.some((c) => c.path === "/data/entries" && c.kind === "loss")).toBe(true);
    expect(validate(ours.doc, "lorebook").filter((d) => d.rule === "schema" && d.severity === "error")).toEqual([]);
  });
});

describe("a card's character_book.entries that is not a list", () => {
  const card = {
    spec: "chara_card_v3", spec_version: "3.0",
    data: {
      name: "n", description: "", personality: "", scenario: "", first_mes: "", mes_example: "", creator_notes: "",
      system_prompt: "", post_history_instructions: "", tags: [], creator: "", character_version: "",
      alternate_greetings: [], group_only_greetings: [], extensions: {},
      character_book: { extensions: {}, entries: "x" },
    },
  } as unknown as JsonObject;
  test.fails("extras off equals the reference [§ phase 18 T2]", () => {
    const ours = liftJson(structuredClone(card), { extras: false });
    const ref = toV4(structuredClone(card));
    expect(withoutOwn(ours.doc)).toEqual(ref.card as Json);
    expect(ours.report.specLosses).toEqual(ref.losses);
  });
  test("extras on: valid, entries [], the original kept", () => {
    const ours = liftJson(structuredClone(card));
    const book = (ours.doc.data as JsonObject).character_book as JsonObject;
    expect(book.entries).toEqual([]);
    const original = ((book.extensions as JsonObject).ccedit as JsonObject).original as JsonObject;
    expect(original["/entries"]).toBe("x");
    expect(validate(ours.doc, "card").filter((d) => d.rule === "schema" && d.severity === "error")).toEqual([]);
  });
});
