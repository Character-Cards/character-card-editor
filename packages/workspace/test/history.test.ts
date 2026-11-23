import { describe, expect, test } from "vitest";
import { applyPatch, PatchError, type JsonObject, type PatchOp } from "@ccedit/core";
import { History, applyWithInverse, withDecisionStates, type HistoryEntry } from "../src/history.ts";
import type { UpgradeSidecar } from "../src/types.ts";

const doc: JsonObject = { a: 1, list: ["x", "y"], obj: { k: "v" } };

describe("applyWithInverse", () => {
  test.each<[string, PatchOp[]]>([
    ["add a new key", [{ op: "add", path: "/b", value: 2 }]],
    ["add over an existing key", [{ op: "add", path: "/a", value: 9 }]],
    ["replace a key", [{ op: "replace", path: "/obj/k", value: "w" }]],
    ["remove a key", [{ op: "remove", path: "/obj/k" }]],
    ["remove a missing key (no-op)", [{ op: "remove", path: "/nope" }]],
    ["insert into an array", [{ op: "add", path: "/list/1", value: "z" }]],
    ["append with -", [{ op: "add", path: "/list/-", value: "z" }]],
    ["replace an array item", [{ op: "replace", path: "/list/0", value: "q" }]],
    ["remove an array item", [{ op: "remove", path: "/list/0" }]],
    ["several ops on the same place", [{ op: "add", path: "/list/-", value: "z" }, { op: "remove", path: "/list/0" }, { op: "add", path: "/obj/n", value: { deep: [1] } }, { op: "replace", path: "/obj/n/deep/0", value: 2 }]],
  ])("%s: the inverse restores the document", (_name, ops) => {
    const { doc: after, inverse } = applyWithInverse(doc, ops);
    expect(after).toEqual(applyPatch(doc, ops));
    expect(applyPatch(after, inverse)).toEqual(doc);
  });

  test("a bad op throws and leaves the input alone", () => {
    const before = structuredClone(doc);
    expect(() => applyWithInverse(doc, [{ op: "add", path: "/b", value: 1 }, { op: "replace", path: "/missing/x", value: 1 }])).toThrow(PatchError);
    expect(doc).toEqual(before);
  });
});

describe("History", () => {
  const entry = (label: string): HistoryEntry => ({ ops: [], inverse: [], label, decisions: [] });

  test("undo, redo, and a new edit drops the redo stack", () => {
    const h = new History();
    expect(h.canUndo).toBe(false);
    h.push(entry("1"));
    h.push(entry("2"));
    expect(h.undo()?.label).toBe("2");
    expect(h.canRedo).toBe(true);
    expect(h.redo()?.label).toBe("2");
    h.undo();
    h.push(entry("3"));
    expect(h.canRedo).toBe(false);
    expect(h.undo()?.label).toBe("3");
    expect(h.undo()?.label).toBe("1");
    expect(h.undo()).toBeUndefined();
  });

  test("keeps at most the cap, dropping the oldest", () => {
    const h = new History(3);
    for (const l of ["1", "2", "3", "4"]) h.push(entry(l));
    expect(h.size).toBe(3);
    expect([h.undo()?.label, h.undo()?.label, h.undo()?.label, h.undo()]).toEqual(["4", "3", "2", undefined]);
  });
});

test("withDecisionStates puts pending and decisions back in report order", () => {
  const change = (id: string) => ({ id, step: "s", kind: "judgement" as const, path: `/${id}`, before: undefined, after: 1, specRef: "", message: "" });
  const sidecar: UpgradeSidecar = { report: { form: "v3", specVersion: [3, 0], changes: [change("a"), change("b")] }, pending: ["b"], decisions: { a: { kind: "reject" } } };
  const steps = [{ changeId: "a", before: { pending: true, decision: undefined }, after: { pending: false, decision: { kind: "reject" as const } } }];
  const undone = withDecisionStates(sidecar, steps, "before");
  expect(undone).toEqual({ report: sidecar.report, pending: ["a", "b"], decisions: {} });
  expect(withDecisionStates(undone, steps, "after")).toEqual(sidecar);
});
