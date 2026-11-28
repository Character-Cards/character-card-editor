import { describe, expect, test } from "vitest";
import { applyPatch, getAt, liftJson, type JsonObject } from "@ccedit/core";
import { ReadOnlyWorkspaceError, Workspace } from "../src/workspace.ts";
import { decisionSteps, pendingInStep } from "../src/review.ts";
import type { UpgradeSidecar } from "../src/types.ts";
import { FlakyStore } from "./flaky-store.ts";
import { MemoryStore } from "../src/memory-store.ts";
import { jsonFile, stCard, v3Card } from "./fixtures.ts";

const RATING = "tags-rating:/data/rating";
const ENTRY0 = "appendix-f.sillytavern-entry:/data/character_book/entries/0";
const ENTRY1 = "appendix-f.sillytavern-entry:/data/character_book/entries/1";

async function withCard(json: JsonObject) {
  let n = 0;
  const store = new MemoryStore();
  const ws = await Workspace.open({ store, uuid: () => `id-${++n}`, now: () => "2026-11-22T12:00:00.000Z" });
  await ws.importFiles([jsonFile("c.json", json)]);
  const record = (await ws.card("id-1"))!;
  return { ws, store, lifted: record.card, sidecar: record.upgrade! };
}

describe("accept", () => {
  test("keeps the card, decides the judgement, and undo puts it back to pending", async () => {
    const { ws, lifted } = await withCard(v3Card());
    await ws.accept("id-1", RATING);
    const r = (await ws.card("id-1"))!;
    expect(r.card).toEqual(lifted);
    expect(r.upgrade?.pending).toEqual([]);
    expect(r.upgrade?.decisions).toEqual({ [RATING]: { kind: "accept" } });
    await ws.undo("id-1");
    expect((await ws.card("id-1"))!.upgrade?.pending).toEqual([RATING]);
    expect((await ws.card("id-1"))!.upgrade?.decisions).toEqual({});
  });

  test("a decided judgement can't be decided again; other changes can't be decided at all", async () => {
    const { ws } = await withCard(v3Card());
    await ws.accept("id-1", RATING);
    await expect(ws.reject("id-1", RATING)).rejects.toThrow(/already decided/);
    await expect(ws.accept("id-1", "label:/spec")).rejects.toThrow(/only judgements/);
    await expect(ws.accept("id-1", "nope")).rejects.toThrow(/no change/);
  });
});

describe("reject", () => {
  test("applies exactly alternatives[0], as an undoable edit", async () => {
    const { ws, lifted, sidecar } = await withCard(v3Card());
    const change = sidecar.report.changes.find((c) => c.id === RATING)!;
    await ws.reject("id-1", RATING);
    const r = (await ws.card("id-1"))!;
    expect(r.card).toEqual(applyPatch(lifted, change.alternatives![0]!.apply));
    expect(getAt(r.card, "/data/rating")).toBeUndefined();
    expect(r.upgrade?.decisions[RATING]).toEqual({ kind: "reject" });
    expect(await ws.undo("id-1")).toBe(true);
    expect((await ws.card("id-1"))!.card).toEqual(lifted);
    expect((await ws.card("id-1"))!.upgrade?.pending).toEqual([RATING]);
    expect(await ws.redo("id-1")).toBe(true);
    expect((await ws.card("id-1"))!.upgrade?.decisions[RATING]).toEqual({ kind: "reject" });
  });
});

describe("editDecision", () => {
  test("sets the judged value", async () => {
    const { ws } = await withCard(v3Card());
    await ws.editDecision("id-1", RATING, "mature");
    const r = (await ws.card("id-1"))!;
    expect(getAt(r.card, "/data/rating")).toBe("mature");
    expect(r.upgrade?.decisions[RATING]).toEqual({ kind: "edit", value: "mature" });
  });

  test("for a SillyTavern entry judgement it sets the entry's content, not the entry", async () => {
    const { ws } = await withCard(stCard());
    await ws.editDecision("id-1", ENTRY0, "@@position after_char\nedited");
    const card = (await ws.card("id-1"))!.card;
    expect(getAt(card, "/data/character_book/entries/0/content")).toBe("@@position after_char\nedited");
    expect(getAt(card, "/data/character_book/entries/0/keys")).toEqual(["a"]);
  });
});

describe("acceptStep and finishReview", () => {
  test("acceptStep accepts the step's pending judgements as one undo step", async () => {
    const { ws } = await withCard(stCard());
    await ws.acceptStep("id-1", "appendix-f.sillytavern-entry");
    expect((await ws.card("id-1"))!.upgrade?.pending).toEqual([RATING]);
    await ws.undo("id-1");
    expect((await ws.card("id-1"))!.upgrade?.pending).toEqual([RATING, ENTRY0, ENTRY1]);
    expect(ws.canUndo("id-1")).toBe(false);
  });

  test("finishReview throws while pending, then drops the sidecar", async () => {
    const { ws, store, lifted } = await withCard(v3Card());
    await expect(ws.finishReview("id-1")).rejects.toThrow(/still need a decision/);
    await ws.accept("id-1", RATING);
    await ws.finishReview("id-1");
    const r = (await ws.card("id-1"))!;
    expect(r.upgrade).toBeUndefined();
    expect(r.card).toEqual(lifted);
    await ws.flush();
    expect((await store.getRecord("id-1"))?.upgrade).toBeUndefined();
    expect((await ws.summaries())[0]?.pending).toBe(0);
  });

  test("the summary counts pending judgements after autosave", async () => {
    const { ws } = await withCard(stCard());
    expect((await ws.summaries())[0]?.pending).toBe(3);
    await ws.accept("id-1", RATING);
    await ws.flush();
    expect((await ws.summaries())[0]?.pending).toBe(2);
  });
});

test("decisions, finish, reset and re-upgrade reject on a read-only workspace", async () => {
  const store = new FlakyStore();
  let n = 0;
  const ws = await Workspace.open({ store, uuid: () => `id-${++n}` });
  await ws.importFiles([jsonFile("c.json", stCard())]);
  store.readOnly = true;
  await expect(ws.accept("id-1", RATING)).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
  await expect(ws.reject("id-1", RATING)).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
  await expect(ws.editDecision("id-1", RATING, "teen")).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
  await expect(ws.acceptStep("id-1", "tags-rating")).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
  await expect(ws.finishReview("id-1")).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
  await expect(ws.reset("id-1")).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
  await expect(ws.takeReupgrade("id-1", [])).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
  expect(await ws.reupgrade("id-1")).toEqual([]);
  expect((await ws.decisionsFile("id-1")).length).toBeGreaterThan(0);
});

test("the lifted card is what liftJson gives (sanity for the fixtures)", async () => {
  const { lifted } = await withCard(v3Card());
  expect(lifted).toEqual(liftJson(v3Card()).doc);
});

describe("fix round 1", () => {
  test("finishReview clears the history: nothing left to undo, card unchanged", async () => {
    const { ws } = await withCard(v3Card());
    await ws.reject("id-1", RATING);
    await ws.finishReview("id-1");
    const before = (await ws.card("id-1"))!.card;
    expect(ws.canUndo("id-1")).toBe(false);
    expect(ws.canRedo("id-1")).toBe(false);
    expect(await ws.undo("id-1")).toBe(false);
    expect((await ws.card("id-1"))!.card).toEqual(before);
  });

  test("editDecision copies the value: mutating the caller's object changes nothing", async () => {
    const { ws } = await withCard(stCard());
    const value = { a: ["x"] };
    await ws.editDecision("id-1", RATING, value as never);
    value.a.push("y");
    const r = (await ws.card("id-1"))!;
    expect(getAt(r.card, "/data/rating")).toEqual({ a: ["x"] });
    expect(r.upgrade?.decisions[RATING]).toEqual({ kind: "edit", value: { a: ["x"] } });
  });

  test("undo and redo of editDecision restore card and sidecar", async () => {
    const { ws, lifted } = await withCard(v3Card());
    await ws.editDecision("id-1", RATING, "mature");
    await ws.undo("id-1");
    let r = (await ws.card("id-1"))!;
    expect(r.card).toEqual(lifted);
    expect(r.upgrade?.pending).toEqual([RATING]);
    expect(r.upgrade?.decisions).toEqual({});
    await ws.redo("id-1");
    r = (await ws.card("id-1"))!;
    expect(getAt(r.card, "/data/rating")).toBe("mature");
    expect(r.upgrade?.decisions[RATING]).toEqual({ kind: "edit", value: "mature" });
    expect(r.upgrade?.pending).toEqual([]);
  });

  test("redo after acceptStep re-accepts the step's judgements", async () => {
    const { ws } = await withCard(stCard());
    await ws.acceptStep("id-1", "appendix-f.sillytavern-entry");
    await ws.undo("id-1");
    expect(await ws.redo("id-1")).toBe(true);
    const r = (await ws.card("id-1"))!;
    expect(r.upgrade?.pending).toEqual([RATING]);
    expect(r.upgrade?.decisions[ENTRY0]).toEqual({ kind: "accept" });
    expect(r.upgrade?.decisions[ENTRY1]).toEqual({ kind: "accept" });
  });
});

// Phase 19 final review M3: pendingInStep asked the pending array (includes) once per change, and each decision's undo
// record asked it again, so accepting a step of n judgements cost n squared: a lorebook of 50,000 entries whose
// settings each give an appendix-f.sillytavern-entry judgement took 2.3 s, where 12,500 took 0.16 s. One name set now.
test("Accept all of a step is linear in its judgements", () => {
  const STEP = "appendix-f.sillytavern-entry";
  const sidecarOf = (n: number): UpgradeSidecar => {
    const changes = Array.from({ length: n }, (_, i) => ({ id: `${STEP}:/data/character_book/entries/${i}`, step: STEP, kind: "judgement" as const, path: `/data/character_book/entries/${i}`, before: undefined, after: 1, specRef: "", message: "" }));
    // Other string objects than the report's, as a stored sidecar gives them.
    return { report: { form: "v3", specVersion: [3, 0], changes, specLosses: [] }, pending: JSON.parse(JSON.stringify(changes.map((c) => c.id))), decisions: {} };
  };
  const run = (n: number): number => {
    const sidecar = sidecarOf(n);
    const t = performance.now();
    const ids = pendingInStep(sidecar, STEP);
    const steps = decisionSteps(sidecar, ids.map((changeId) => ({ changeId, decision: { kind: "accept" } })));
    const took = performance.now() - t;
    expect([ids.length, steps.length, steps[n - 1]!.before.pending]).toEqual([n, n, true]);
    return took;
  };
  const best = (n: number): number => Math.min(run(n), run(n), run(n));
  const tSmall = best(12_500);
  const tBig = best(50_000);
  // A guard against a collapse only; the ratio is the check (quadratic: 16 times the small run, linear: 4).
  expect(tBig).toBeLessThan(5_000);
  expect(tBig).toBeLessThan(8 * tSmall + 50);
}, 120_000);
