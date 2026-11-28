import { describe, expect, test } from "vitest";
import { DecisionsFileError, getAt, type JsonObject } from "@ccedit/core";
import { MemoryStore } from "../src/memory-store.ts";
import { ReadOnlyWorkspaceError, Workspace } from "../src/workspace.ts";
import { FlakyStore } from "./flaky-store.ts";
import { jsonFile, stCard, storedCard, v3Card } from "./fixtures.ts";
import type { UpgradeSidecar } from "../src/types.ts";

const RATING = "tags-rating:/data/rating";
const ENTRY0 = "appendix-f.sillytavern-entry:/data/character_book/entries/0";
const ENTRY1 = "appendix-f.sillytavern-entry:/data/character_book/entries/1";
const encoder = new TextEncoder();

/** id-1 and id-2: SillyTavern cards (two entry judgements + tags-rating); id-3: a V3 card (tags-rating only);
 * id-4: a blank card. The decisions file comes from a fifth card, decided by hand: reject the rating, edit entry 1. */
async function setup(store: MemoryStore = new MemoryStore()) {
  let n = 0;
  const ws = await Workspace.open({ store, uuid: () => `id-${++n}`, now: () => "2026-11-23T12:00:00.000Z" });
  const second = stCard();
  (second.data as JsonObject).name = "ST 2"; // not a duplicate of the first file
  await ws.importFiles([jsonFile("a.json", stCard()), jsonFile("b.json", second), jsonFile("c.json", v3Card())]);
  await ws.createBlank("card");
  const other = await Workspace.open({ store: new MemoryStore(), uuid: () => "src" });
  await other.importFiles([jsonFile("src.json", stCard())]);
  await other.reject("src", RATING);
  await other.editDecision("src", ENTRY1, "two, edited");
  const file = JSON.parse(new TextDecoder().decode(await other.decisionsFile("src")));
  // One more decision that matches no card here.
  file.decisions["nothing/data/nowhere0000"] = { kind: "accept" };
  return { ws, store, bytes: encoder.encode(JSON.stringify(file)) };
}

describe("applyDecisionsFile (§3.5)", () => {
  test("applies to pending judgements only; counts decisions, cards and misses; one undo step per changed card", async () => {
    const { ws, bytes } = await setup();
    await ws.accept("id-2", RATING); // decided already: stays accepted
    const result = await ws.applyDecisionsFile(["id-1", "id-2", "id-3", "id-4"], bytes);
    expect(result).toEqual({ applied: 2, total: 3, cards: 3, unmatched: 1, failed: [] });
    const one = (await ws.card("id-1"))!;
    expect(one.upgrade?.decisions).toEqual({ [RATING]: { kind: "reject" }, [ENTRY1]: { kind: "edit", value: "two, edited" } });
    expect(one.upgrade?.pending).toEqual([ENTRY0]);
    expect(getAt(one.card, "/data/rating")).toBeUndefined();
    expect(getAt(one.card, "/data/character_book/entries/1/content")).toBe("two, edited");
    const two = (await ws.card("id-2"))!;
    expect(two.upgrade?.decisions[RATING]).toEqual({ kind: "accept" });
    expect(two.upgrade?.decisions[ENTRY1]).toEqual({ kind: "edit", value: "two, edited" });
    expect((await ws.card("id-3"))!.upgrade?.decisions).toEqual({ [RATING]: { kind: "reject" } });
    expect((await ws.card("id-4"))!.upgrade).toBeUndefined();
    expect(await ws.undo("id-1")).toBe(true);
    expect((await ws.card("id-1"))!.upgrade?.pending).toEqual([RATING, ENTRY0, ENTRY1]);
    expect(ws.canUndo("id-1")).toBe(false);
    expect(await ws.undo("id-3")).toBe(true);
    expect(ws.canUndo("id-3")).toBe(false);
  });

  test("a card with nothing to apply gets no undo step; no ids at all is fine", async () => {
    const { ws, bytes } = await setup();
    await ws.applyDecisionsFile(["id-3"], bytes);
    expect(await ws.applyDecisionsFile(["id-3", "id-4"], bytes)).toEqual({ applied: 0, total: 3, cards: 0, unmatched: 3, failed: [] });
    expect(await ws.undo("id-3")).toBe(true);
    expect(ws.canUndo("id-3")).toBe(false);
    expect(await ws.applyDecisionsFile([], bytes)).toEqual({ applied: 0, total: 3, cards: 0, unmatched: 3, failed: [] });
  });

  test("a malformed file, or one of another version, is refused with the reason before anything changes", async () => {
    const { ws } = await setup();
    const refused = async (bytes: Uint8Array) => {
      const e = await ws.applyDecisionsFile(["id-1"], bytes).then(() => undefined, (x: unknown) => x);
      expect(e).toBeInstanceOf(DecisionsFileError);
      return (e as Error).message;
    };
    expect(await refused(encoder.encode("{ not json"))).toBe("the file is not JSON");
    expect(await refused(encoder.encode(JSON.stringify({ tool: "ccedit", version: 2, decisions: {} })))).toBe("decisions file version 2 is not 1");
    expect(await refused(encoder.encode(JSON.stringify({ tool: "ccedit", version: 1, decisions: { k: { kind: "maybe" } } })))).toMatch(/^the decision for k is not/);
    expect((await ws.card("id-1"))!.upgrade?.pending.length).toBe(3);
    expect(ws.canUndo("id-1")).toBe(false);
  });

  test("refused read-only", async () => {
    const flaky = new FlakyStore();
    const { ws, bytes } = await setup(flaky);
    flaky.readOnly = true;
    await expect(ws.applyDecisionsFile(["id-1"], bytes)).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
  });

  test("a card whose apply throws is reported in `failed`; the others still get theirs", async () => {
    class Failing extends MemoryStore {
      failFor: string | undefined;
      override async getRecord(id: string) {
        if (id === this.failFor) throw new Error("disk");
        return super.getRecord(id);
      }
    }
    const store = new Failing();
    const { ws, bytes } = await setup(store);
    await ws.flush();
    ws.evictIdle([]);
    store.failFor = "id-2";
    const result = await ws.applyDecisionsFile(["id-1", "id-2", "id-3"], bytes);
    expect(result).toEqual({ applied: 2, total: 3, cards: 2, unmatched: 1, failed: ["id-2"] });
    store.failFor = undefined;
    expect((await ws.card("id-2"))!.upgrade?.pending.length).toBe(3);
  });

  test("a card removed meanwhile fails only itself: the others still get theirs", async () => {
    const { ws, bytes } = await setup();
    await ws.remove(["id-2"]);
    const result = await ws.applyDecisionsFile(["id-1", "id-2", "id-3"], bytes);
    expect(result).toEqual({ applied: 2, total: 3, cards: 2, unmatched: 1, failed: [] });
  });
});

// Phase 19 final review M1: #applyDecisions kept the sidecar's pending ids in a Set. A crafted backup's ids aren't
// length-capped, and a Set hashes a string longer than 16,383 characters by its length alone, so 3,000 such ids cost
// their number squared (5.7 s, where 750 took 0.14 s). They are kept in a name set, as withDecisionStates keeps them.
test("applyDecisionsFile is linear in long pending ids", async () => {
  const bytes = encoder.encode(JSON.stringify({ tool: "ccedit", version: 1, decisions: { "nothing/data/nowhere": { kind: "accept" } } }));
  const run = async (n: number): Promise<number> => {
    // Fresh strings each run, as a restored backup's JSON gives them: V8 keeps what it learns about a string it compared.
    const ids: string[] = JSON.parse(JSON.stringify(Array.from({ length: n }, (_, i) => "c".repeat(16_392) + String(i).padStart(8, "0"))));
    const changes = ids.map((id) => ({ id, step: "s", kind: "judgement" as const, path: "/data/name", before: undefined, after: 1, specRef: "", message: "" }));
    const upgrade: UpgradeSidecar = { report: { form: "v3", specVersion: [3, 0], changes, specLosses: [] }, pending: JSON.parse(JSON.stringify(ids)), decisions: {} };
    const stored = storedCard("c1");
    const store = new MemoryStore();
    await store.putCard({ ...stored, record: { ...stored.record, upgrade } });
    const ws = await Workspace.open({ store });
    await ws.card("c1"); // opened before the clock starts
    const t = performance.now();
    const result = await ws.applyDecisionsFile(["c1"], bytes);
    const took = performance.now() - t;
    expect(result).toEqual({ applied: 0, total: 1, cards: 0, unmatched: 1, failed: [] });
    return took;
  };
  const best = async (n: number): Promise<number> => Math.min(await run(n), await run(n), await run(n));
  const tSmall = await best(750);
  const tBig = await best(3000);
  // A guard against a collapse only; the ratio is the check (quadratic: 16 times the small run, linear: 4).
  expect(tBig).toBeLessThan(10_000);
  expect(tBig).toBeLessThan(8 * tSmall + 50);
}, 120_000);
