import { expect, test } from "vitest";
import { liftJson } from "@ccedit/core";
import { summarize } from "../src/summary.ts";
import { v3Card } from "./fixtures.ts";

const base = { form: "v3" as const, hasImage: true, updatedAt: "2026-11-22T10:00:00.000Z" };

test("a valid card: name, creator, no errors, pending from the sidecar", () => {
  const card = liftJson(v3Card()).doc;
  const s = summarize(
    { id: "a", kind: "card", card, upgrade: { report: { form: "v3", specVersion: [3, 0], changes: [] }, pending: ["c1", "c2"], decisions: {} } },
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
