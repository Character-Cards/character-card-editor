import { describe, expect, test } from "vitest";
import { applyPatch, PatchError, type JsonObject, type PatchOp } from "@ccedit/core";
import { History, applyWithInverse, entryBytes, withDecisionStates, type HistoryEntry } from "../src/history.ts";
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
  const sidecar: UpgradeSidecar = { report: { form: "v3", specVersion: [3, 0], changes: [change("a"), change("b")], specLosses: [] }, pending: ["b"], decisions: { a: { kind: "reject" } } };
  const steps = [{ changeId: "a", before: { pending: true, decision: undefined }, after: { pending: false, decision: { kind: "reject" as const } } }];
  const undone = withDecisionStates(sidecar, steps, "before");
  expect(undone).toEqual({ report: sidecar.report, pending: ["a", "b"], decisions: {} });
  expect(withDecisionStates(undone, steps, "after")).toEqual(sidecar);
});

// Phase 19 Task 5: a sidecar's change ids are kept in a name set. A crafted backup may give ids of any length, and a Set
// hashes a string longer than 16,383 characters by its length alone, so 3,000 such ids cost their number squared
// (3.7 s, where 750 took 0.12 s).
test("withDecisionStates is linear in long change ids", () => {
  // Fresh strings each run, as a restored backup's JSON gives them: V8 keeps what it learns about a string it compared.
  const sidecarOf = (n: number): UpgradeSidecar => {
    const ids: string[] = JSON.parse(JSON.stringify(Array.from({ length: n }, (_, i) => "k".repeat(16_392) + String(i).padStart(8, "0"))));
    const changes = ids.map((id) => ({ id, step: "s", kind: "judgement" as const, path: "/a", before: undefined, after: 1, specRef: "", message: "" }));
    return { report: { form: "v3", specVersion: [3, 0], changes, specLosses: [] }, pending: JSON.parse(JSON.stringify(ids)), decisions: {} };
  };
  const best = (n: number): number => {
    let least = Infinity;
    for (let r = 0; r < 3; r++) {
      const sidecar = sidecarOf(n);
      const t = performance.now();
      withDecisionStates(sidecar, [], "after");
      least = Math.min(least, performance.now() - t);
    }
    return least;
  };
  const tSmall = best(750);
  const tBig = best(3000);
  // A guard against a collapse only; the ratio is the check (quadratic: 16 times the small run, linear: 4).
  expect(tBig).toBeLessThan(5_000);
  expect(tBig).toBeLessThan(8 * tSmall + 50);
  const big = sidecarOf(3000);
  expect(withDecisionStates(big, [], "after").pending).toEqual(big.pending);
}, 60_000);

describe("History byte accounting with shared pictures", () => {
  const picture = (n: number) => new Uint8Array(n);
  const step = (label: string, before: Uint8Array | undefined, after: Uint8Array | undefined): HistoryEntry => ({
    ops: [], inverse: [], label, decisions: [], image: { before, after },
  });

  test("undoBeneath counts a picture the redo step shares with the step before it once", () => {
    const shared = picture(1000);
    const h = new History();
    const a = step("a", picture(10), shared);
    const b = step("b", shared, picture(20));
    const c: HistoryEntry = { ops: [], inverse: [], label: "c", decisions: [] };
    h.push(a);
    h.push(b);
    h.push(c);
    const before = h.bytes;
    h.undoBeneath(b, [[]], []);
    // b moved from the undo stack to the redo stack; the buffer it shares with a is still held once.
    expect(h.bytes).toBe(before);
    expect(h.bytes).toBe(entryBytes(a) + (entryBytes(b) - shared.byteLength) + entryBytes(c));
    // Dropping every step frees exactly what was counted: assert the total after each drop.
    h.dropOldest(); // a goes; b still holds the shared buffer, so b now counts it
    expect(h.bytes).toBe(entryBytes(b) + entryBytes(c));
    h.dropOldest(); // c
    expect(h.bytes).toBe(entryBytes(b));
    h.dropOldest(); // b (redo)
    expect(h.bytes).toBe(0);
  });

  test("a plain undo's redo step is counted fully once the step beneath it is dropped", () => {
    const shared = picture(1000);
    const h = new History();
    const a = step("a", picture(10), shared);
    const b = step("b", shared, picture(20));
    h.push(a);
    h.push(b);
    h.undo();
    expect(h.bytes).toBe(entryBytes(a) + entryBytes(b) - shared.byteLength);
    h.dropOldest();
    expect(h.bytes).toBe(entryBytes(b));
    h.dropOldest();
    expect(h.bytes).toBe(0);
  });
});
