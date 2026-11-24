import { describe, expect, test } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { liftFileItems, RULES, validate, type Diagnostic, type Severity } from "../src/index.ts";

// Phase 8 §3: each rule declares the highest severity it reports; validate(..., { only: "errors" }) runs the schema
// and the rules that can report an error, and finds exactly the errors a full run finds.

const RANK: Record<Severity, number> = { info: 0, warning: 1, error: 2 };
const errorsOf = (ds: Diagnostic[]) => ds.filter((d) => d.severity === "error");

test("every rule declares maxSeverity; these can report an error", () => {
  for (const r of RULES) expect(Object.hasOwn(RANK, r.maxSeverity), r.id).toBe(true);
  expect(RULES.filter((r) => r.maxSeverity === "error").map((r) => r.id).sort()).toEqual([
    "decorator-bad-value", "entry-id-missing-or-duplicate", "main-icon-count", "regex-key-invalid", "script-pattern-invalid",
  ]);
});

test("only: errors gives the schema's and the error rules' diagnostics, no others", () => {
  const doc = { spec: "chara_card_v4", spec_version: "4.0", data: { name: 5, description: "<BOT> waves", character_book: { extensions: {}, entries: [
    { id: "a", keys: [], use_regex: false, enabled: true, content: "@@depth x\n\nhi", insertion_order: 0, extensions: {} },
    { id: "a", keys: [], use_regex: false, enabled: true, content: "x\n@@depth 1", insertion_order: 1, extensions: {} },
  ] } } };
  const all = validate(doc, "card");
  const only = validate(doc, "card", { only: "errors" });
  expect(all.some((d) => d.severity !== "error")).toBe(true);
  expect(only.every((d) => d.severity === "error")).toBe(true);
  expect(only).toEqual(errorsOf(all));
  expect(new Set(only.map((d) => d.rule))).toEqual(new Set(["schema", "decorator-bad-value", "entry-id-missing-or-duplicate"]));
});

describe("the fixture corpus: no rule exceeds its maxSeverity; only: errors finds the same errors", () => {
  const fixtures = new URL("../../../fixtures/", import.meta.url);
  const files = [
    ...readdirSync(new URL("golden/inputs/", fixtures)).sort().map((f) => `golden/inputs/${f}`),
    "world-info/saltmarsh.json",
    ...["agnai", "risu", "voxta"].flatMap((d) => readdirSync(new URL(`apps/${d}/`, fixtures)).sort().map((f) => `apps/${d}/${f}`)),
  ];
  test.each(files)("%s", (rel) => {
    for (const lifted of liftFileItems(new Uint8Array(readFileSync(new URL(rel, fixtures))), rel.split("/").at(-1)!)) {
      const kind = lifted.doc.spec === "lorebook_v4" ? "lorebook" : "card";
      const all = validate(lifted.doc, kind);
      for (const d of all) {
        const rule = RULES.find((r) => r.id === d.rule);
        if (rule) expect(RANK[d.severity], `${d.rule} ${d.path}`).toBeLessThanOrEqual(RANK[rule.maxSeverity]);
      }
      expect(validate(lifted.doc, kind, { only: "errors" })).toEqual(errorsOf(all));
    }
  });
});
