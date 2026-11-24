import { describe, expect, test } from "vitest";
import { applyPatch, liftJson, type JsonObject } from "@ccedit/core";
import { planRawEdit, rootOps } from "../src/editor/raw-edit.ts";

const card = liftJson({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "Minimal", first_mes: "Hi." } }).doc;

describe("rootOps", () => {
  test("one op per differing top-level key; applying them gives the new document", () => {
    const next: JsonObject = { ...card, data: { ...(card.data as JsonObject), name: "Changed" } };
    const ops = rootOps(card, next);
    expect(ops).toEqual([{ op: "add", path: "/data", value: next.data }]);
    expect(applyPatch(card, ops)).toEqual(next);
  });
  test("removed keys become remove ops; added keys add ops; equal keys none", () => {
    const current: JsonObject = { a: 1, b: { c: 2 }, "x/y": 3 };
    const next: JsonObject = { b: { c: 2 }, d: [1] };
    const ops = rootOps(current, next);
    expect(ops).toEqual([
      { op: "remove", path: "/a" },
      { op: "remove", path: "/x~1y" },
      { op: "add", path: "/d", value: [1] },
    ]);
    expect(applyPatch(current, ops)).toEqual(next);
  });
  test("an unchanged document gives no ops", () => {
    expect(rootOps(card, structuredClone(card))).toEqual([]);
  });
});

describe("planRawEdit", () => {
  test("invalid JSON is refused with the parser's reason", () => {
    const plan = planRawEdit(card, "{ nope", "card");
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.errors[0]).toMatch(/^Not valid JSON: /);
  });
  test("a non-object is refused", () => {
    expect(planRawEdit(card, "[1, 2]", "card")).toEqual({ ok: false, errors: ["The document must be a JSON object."], warnings: [] });
  });
  test("a schema error is refused and names the path", () => {
    const plan = planRawEdit(card, JSON.stringify({ ...card, spec: "nope" }), "card");
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.errors.some((e) => e.startsWith("/spec: "))).toBe(true);
  });
  test("a __proto__ key is refused", () => {
    const plan = planRawEdit(card, '{"__proto__": {}, "spec": "chara_card_v4"}', "card");
    expect(plan.ok).toBe(false);
  });
  test("a valid edit gives the root ops", () => {
    const next = { ...card, data: { ...(card.data as JsonObject), name: "Changed" } };
    const plan = planRawEdit(card, JSON.stringify(next, null, 2), "card");
    expect(plan).toEqual({ ok: true, ops: [{ op: "add", path: "/data", value: next.data }], warnings: [] });
  });
});
