import { expect, test, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { liftJson, validate, type JsonObject } from "@ccedit/core";
import { summarize } from "../src/summary.ts";
import { v3Card } from "./fixtures.ts";

// The real validate, watched: phase 8 §3 takes the warning-only rules off the autosave path.
vi.mock("@ccedit/core", async (importOriginal) => {
  const real = await importOriginal<typeof import("@ccedit/core")>();
  return { ...real, validate: vi.fn(real.validate) };
});

const base = { form: "v3" as const, hasImage: true, updatedAt: "2026-11-22T10:00:00.000Z" };

test("a valid card: name, creator, no errors, pending from the sidecar", () => {
  const card = liftJson(v3Card()).doc;
  const s = summarize(
    { id: "a", kind: "card", card, upgrade: { report: { form: "v3", specVersion: [3, 0], changes: [], specLosses: [] }, pending: ["c1", "c2"], decisions: {} } },
    base,
  );
  expect(s).toEqual({ id: "a", kind: "card", name: "Kaylee", creator: "sam", form: "v3", pending: 2, errors: 0, updatedAt: base.updatedAt, hasImage: true });
});

test("errors count validate() errors only", () => {
  const s = summarize({ id: "a", kind: "card", card: { spec: "chara_card_v4", spec_version: "4.0", data: { name: 5 } } }, base);
  expect(s.name).toBe("");
  expect(s.errors).toBeGreaterThan(0);
  expect(s.pending).toBe(0);
});

test("a lorebook has its book name and no creator", () => {
  const s = summarize({ id: "b", kind: "lorebook", card: { spec: "lorebook_v4", spec_version: "4.0", data: { name: "World", entries: [] } } }, { ...base, form: "lorebook-v3" });
  expect(s.name).toBe("World");
  expect(s.creator).toBe("");
  expect(s.kind).toBe("lorebook");
});

test("the summary runs validate with only: errors (phase 8 §3)", () => {
  const card = liftJson(v3Card()).doc;
  vi.mocked(validate).mockClear();
  summarize({ id: "a", kind: "card", card }, base);
  expect(vi.mocked(validate).mock.calls).toEqual([[card, "card", { only: "errors" }]]);
});

test("the error count is unchanged on the golden corpus", () => {
  const root = new URL("../../../fixtures/golden/inputs/", import.meta.url);
  const files = readdirSync(root).filter((f) => f.endsWith(".json")).sort();
  expect(files).toHaveLength(19);
  let withErrors = 0;
  for (const f of files) {
    const card = liftJson(JSON.parse(readFileSync(new URL(f, root), "utf8"))).doc;
    // a few errors too, so the count is not trivially zero: a duplicated first entry id and a bad decorator value
    const book = (card.data as JsonObject).character_book as JsonObject | undefined;
    const entries = (book?.entries ?? []) as JsonObject[];
    if (entries.length >= 2) entries[1]!.id = entries[0]!.id!;
    if (entries.length) entries[0]!.content = `@@depth x\n\n${String(entries[0]!.content)}`;
    const full = validate(card, "card").filter((d) => d.severity === "error").length;
    expect(summarize({ id: f, kind: "card", card }, base).errors, f).toBe(full);
    if (full > 0) withErrors++;
  }
  expect(withErrors, "the golden test must not go vacuous: some fixture has errors").toBeGreaterThan(0);
});

test("a card with a 20,000-entry lorebook is summarized in under 1500 ms", () => {
  const card = liftJson(v3Card()).doc;
  const text = (i: number) => `Entry ${i}: the harbour master keeps a ledger of every ship that docks at Saltmarsh, and {{char}} knows the old routes through the marsh. `.repeat(4);
  (card.data as JsonObject).character_book = { extensions: {}, entries: Array.from({ length: 20_000 }, (_, i) => ({
    id: `e${i}`, keys: [`key${i}`, "harbour"], use_regex: false, enabled: true, insertion_order: i, extensions: {},
    content: `@@depth 4\n@@role system\n\n${text(i)}`,
  })) };
  const start = performance.now();
  const s = summarize({ id: "big", kind: "card", card }, base);
  expect(performance.now() - start).toBeLessThan(1500);
  expect(s.errors).toBe(0);
});
