// Phase 11 Task 5 (controller ruling): a lorebook's `entries` that is not a list. CHOICES "Required defaults" fills a
// book's `entries`; the reference copies a wrong-typed value. With extras off ccedit does the same; with extras on the
// output stays schema-valid (entries []), the original is kept and a loss recorded.
import { describe, expect, test } from "vitest";
import { liftJson, validate, type Json, type JsonObject } from "../src/index.ts";
import { toV4 } from "./helpers/reference.ts";
import { withoutOwn } from "./helpers/without-own.ts";

const file = { spec: "lorebook_v3", data: { extensions: {}, entries: {}, name: "b" } } as unknown as JsonObject;

describe("a lorebook's entries that is not a list", () => {
  test("extras off follows the reference: the value is copied, same losses", () => {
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
