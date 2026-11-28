import { describe, expect, test, vi } from "vitest";
import { readFileSync } from "node:fs";
import { PatchError, pointer, writeV4, liftJson, type JsonObject } from "@ccedit/core";
import { ReadOnlyWorkspaceError, Workspace, type WorkspaceEvent } from "../src/workspace.ts";
import { MemoryStore } from "../src/memory-store.ts";
import { FlakyStore } from "./flaky-store.ts";
import { cardChunk, jsonFile, makePng, v3Card, v3Lorebook } from "./fixtures.ts";

const NAME = pointer("data", "name");
const nameOf = (card: JsonObject | undefined): unknown => (card?.data as JsonObject | undefined)?.name;

async function setup(store = new MemoryStore()) {
  let n = 0;
  const ws = await Workspace.open({ store, uuid: () => `id-${++n}`, now: () => "2026-11-22T12:00:00.000Z", autosaveMs: 400 });
  const events: WorkspaceEvent[] = [];
  ws.on((e) => events.push(e));
  return { ws, store, events };
}

describe("open", () => {
  test("without a store and without IndexedDB it runs in memory", async () => {
    vi.stubGlobal("indexedDB", undefined);
    try {
      const ws = await Workspace.open();
      expect(ws.mode).toBe("memory");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("binaries, usage and saveState pass through", async () => {
    class Quota extends MemoryStore {
      override async usage() {
        return { used: 7, quota: 70 };
      }
    }
    const { ws } = await setup(new Quota());
    expect(await ws.usage()).toEqual({ used: 7, quota: 70 });
    expect(await (await setup()).ws.usage()).toBeUndefined();
    expect(ws.saveState("nope")).toBe("saved");
    expect(await ws.binaries("nope")).toEqual({ assets: new Map() });
  });
});

describe("importFiles", () => {
  test("a picture with no card fails, marked as a plain picture; any other failure is not", async () => {
    const { ws } = await setup();
    const result = await ws.importFiles([{ name: "joy.png", bytes: makePng() }, { name: "broken.json", bytes: new TextEncoder().encode("{") }]);
    expect(result.failed).toEqual([
      { fileName: "joy.png", reason: "The picture holds no card.", plainPicture: true },
      { fileName: "broken.json", reason: expect.any(String) },
    ]);
  });
  test("a V3 card becomes a V4 record with its original and an upgrade sidecar", async () => {
    const { ws, events } = await setup();
    const file = jsonFile("kaylee.json", v3Card());
    const result = await ws.importFiles([file]);
    expect(result).toEqual({ imported: ["id-1"], duplicates: [], failed: [] });
    const record = await ws.card("id-1");
    expect(record?.card.spec).toBe("chara_card_v4");
    expect(record?.kind).toBe("card");
    expect(record?.upgrade?.pending).toEqual(["tags-rating:/data/rating"]);
    expect(record?.summary).toMatchObject({ id: "id-1", name: "Kaylee", creator: "sam", form: "v3", pending: 1, errors: 0, hasImage: false });
    const original = await ws.original("id-1");
    expect(original).toMatchObject({ fileName: "kaylee.json", container: "json", form: "v3", converter: "0.1.0", importedAt: "2026-11-22T12:00:00.000Z" });
    expect(original!.bytes).toEqual(file.bytes);
    expect(events).toContainEqual({ type: "listChanged" });
    expect((await ws.summaries()).map((s) => s.id)).toEqual(["id-1"]);
  });

  test("a V4 card with no changes gets no sidecar", async () => {
    const { ws } = await setup();
    const v4 = writeV4(liftJson(v3Card()).doc, { assets: new Map() }, "json").bytes;
    await ws.importFiles([{ name: "kaylee.v4.json", bytes: v4 }]);
    const record = await ws.card("id-1");
    expect(record?.upgrade).toBeUndefined();
    expect(record?.summary.form).toBe("v4");
  });

  test("a PNG card keeps its picture; a lorebook is a lorebook", async () => {
    const { ws } = await setup();
    const png = makePng([cardChunk("ccv3", v3Card())]);
    await ws.importFiles([{ name: "k.png", bytes: png }, jsonFile("world.json", v3Lorebook())]);
    expect((await ws.card("id-1"))?.summary.hasImage).toBe(true);
    expect((await ws.binaries("id-1")).image).toBeInstanceOf(Uint8Array);
    expect((await ws.original("id-1"))?.container).toBe("png");
    expect((await ws.card("id-2"))?.kind).toBe("lorebook");
    expect((await ws.card("id-2"))?.summary.name).toBe("World");
  });

  test("SillyTavern World Info imports as a lorebook, form st-world-info", async () => {
    const { ws } = await setup();
    const bytes = new Uint8Array(readFileSync(new URL("../../../fixtures/world-info/saltmarsh.json", import.meta.url)));
    await ws.importFiles([{ name: "saltmarsh.json", bytes }]);
    const stored = await ws.card("id-1");
    expect(stored?.kind).toBe("lorebook");
    // Four Appendix F judgements: the fifth entry's settings are §13.4 step 6's, a mechanical change.
    expect(stored?.summary).toMatchObject({ kind: "lorebook", form: "st-world-info", errors: 0, pending: 4 });
  });

  test("a file already in the workspace is a duplicate, also within one batch", async () => {
    const { ws } = await setup();
    const file = jsonFile("kaylee.json", v3Card());
    await ws.importFiles([file]);
    const result = await ws.importFiles([{ ...file, name: "copy.json" }, jsonFile("other.json", v3Card({ name: "Other" })), { ...file, name: "again.json" }]);
    expect(result.imported).toEqual(["id-2"]);
    expect(result.duplicates).toEqual([{ fileName: "copy.json", existing: "id-1" }, { fileName: "again.json", existing: "id-1" }]);
  });

  test("a file that can't be read fails alone, with the reason", async () => {
    const { ws } = await setup();
    const result = await ws.importFiles([
      { name: "broken.json", bytes: new TextEncoder().encode("{ not json") },
      jsonFile("good.json", v3Card()),
      { name: "noise.png", bytes: new Uint8Array([137, 80, 78, 71, 1, 2, 3]) },
    ]);
    expect(result.imported).toEqual(["id-1"]);
    expect(result.failed.map((f) => f.fileName)).toEqual(["broken.json", "noise.png"]);
    for (const f of result.failed) expect(f.reason.length).toBeGreaterThan(0);
  });

  test("a store that refuses the write fails that file only", async () => {
    const store = new FlakyStore();
    const { ws } = await setup(store);
    const put = store.putCard.bind(store);
    let calls = 0;
    store.putCard = async (card) => {
      if (calls++ === 0) store.failing = true;
      try {
        return await put(card);
      } finally {
        store.failing = false;
      }
    };
    const result = await ws.importFiles([jsonFile("a.json", v3Card()), jsonFile("b.json", v3Card({ name: "B" }))]);
    expect(result.failed.map((f) => f.fileName)).toEqual(["a.json"]);
    expect(result.failed[0]?.reason).toMatch(/couldn't store/);
    expect(result.imported).toHaveLength(1);
  });

  test("a throwing store lookup fails that file only", async () => {
    class LookupFails extends MemoryStore {
      calls = 0;
      override async findBySha256(sha: string) {
        if (this.calls++ === 0) throw new Error("index broken");
        return super.findBySha256(sha);
      }
    }
    const { ws } = await setup(new LookupFails());
    const result = await ws.importFiles([jsonFile("a.json", v3Card()), jsonFile("b.json", v3Card({ name: "B" }))]);
    expect(result.failed.map((f) => f.fileName)).toEqual(["a.json"]);
    expect(result.imported).toHaveLength(1);
  });
});

describe("edit, undo, redo", () => {
  test("an edit changes the working copy and can be undone and redone", async () => {
    const { ws, events } = await setup();
    await ws.importFiles([jsonFile("k.json", v3Card())]);
    const before = (await ws.card("id-1"))!.card;
    await ws.edit("id-1", [{ op: "replace", path: NAME, value: "Kay" }], "Rename");
    expect(nameOf((await ws.card("id-1"))?.card)).toBe("Kay");
    expect(events).toContainEqual({ type: "cardChanged", id: "id-1" });
    expect(ws.canUndo("id-1")).toBe(true);
    expect(await ws.undo("id-1")).toBe(true);
    expect((await ws.card("id-1"))?.card).toEqual(before);
    expect(ws.canRedo("id-1")).toBe(true);
    expect(await ws.redo("id-1")).toBe(true);
    expect(nameOf((await ws.card("id-1"))?.card)).toBe("Kay");
    expect(await ws.redo("id-1")).toBe(false);
  });

  test("a new edit drops the redo stack; undo stops at the cap of 500", async () => {
    const { ws } = await setup();
    await ws.importFiles([jsonFile("k.json", v3Card())]);
    for (let i = 0; i < 501; i++) await ws.edit("id-1", [{ op: "replace", path: NAME, value: `n${i}` }], "Rename");
    await ws.undo("id-1");
    await ws.edit("id-1", [{ op: "replace", path: NAME, value: "x" }], "Rename");
    expect(ws.canRedo("id-1")).toBe(false);
    let undone = 0;
    while (await ws.undo("id-1")) undone++;
    expect(undone).toBe(500);
    expect(nameOf((await ws.card("id-1"))?.card)).toBe("n0");
  });

  test("a bad op throws and changes nothing", async () => {
    const { ws } = await setup();
    await ws.importFiles([jsonFile("k.json", v3Card())]);
    const before = (await ws.card("id-1"))!.card;
    await expect(ws.edit("id-1", [{ op: "replace", path: "/data/nope/deeper", value: 1 }], "Bad")).rejects.toThrow(PatchError);
    expect((await ws.card("id-1"))!.card).toBe(before);
    expect(ws.canUndo("id-1")).toBe(false);
  });

  test("unknown cards", async () => {
    const { ws } = await setup();
    expect(await ws.card("nope")).toBeUndefined();
    await expect(ws.edit("nope", [], "x")).rejects.toThrow(/no card/);
    expect(await ws.undo("nope")).toBe(false);
    expect(ws.canUndo("nope")).toBe(false);
  });
});

describe("autosave", () => {
  test("flush writes the record with a fresh summary", async () => {
    const { ws, store, events } = await setup();
    await ws.importFiles([jsonFile("k.json", v3Card())]);
    await ws.edit("id-1", [{ op: "replace", path: NAME, value: 5 }], "Break the name");
    expect(ws.saveState("id-1")).toBe("pending");
    await ws.flush();
    expect(ws.saveState("id-1")).toBe("saved");
    const stored = await store.getRecord("id-1");
    expect(nameOf(stored?.card)).toBe(5);
    expect(stored?.summary.errors).toBeGreaterThan(0);
    expect((await ws.summaries())[0]?.errors).toBeGreaterThan(0);
    expect(events).toContainEqual({ type: "saveState", id: "id-1", state: "pending" });
    expect(events).toContainEqual({ type: "saveState", id: "id-1", state: "saved" });
  });

  test("a failed write keeps the card in memory as 'failed' and is retried", async () => {
    const store = new FlakyStore();
    const { ws } = await setup(store);
    await ws.importFiles([jsonFile("k.json", v3Card())]);
    store.failing = true;
    await ws.edit("id-1", [{ op: "replace", path: NAME, value: "Kay" }], "Rename");
    await ws.flush();
    expect(ws.saveState("id-1")).toBe("failed");
    expect(nameOf((await ws.card("id-1"))?.card)).toBe("Kay");
    expect(nameOf((await store.getRecord("id-1"))?.card)).toBe("Kaylee");
    store.failing = false;
    await ws.flush();
    expect(ws.saveState("id-1")).toBe("saved");
    expect(nameOf((await store.getRecord("id-1"))?.card)).toBe("Kay");
  });
});

describe("read-only", () => {
  test("a read-only store makes a read-only workspace: reads work, changes reject", async () => {
    const store = new FlakyStore();
    const { ws } = await setup(store);
    await ws.importFiles([jsonFile("k.json", v3Card())]);
    await ws.edit("id-1", [{ op: "replace", path: NAME, value: "Kay" }], "Rename");
    expect(ws.readOnly).toBe(false);
    store.readOnly = true;
    expect(ws.readOnly).toBe(true);
    await expect(ws.importFiles([jsonFile("b.json", v3Card({ name: "B" }))])).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
    await expect(ws.edit("id-1", [{ op: "replace", path: NAME, value: "X" }], "Rename")).rejects.toThrow(/read-only/);
    await expect(ws.undo("id-1")).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
    await expect(ws.remove(["id-1"])).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
    expect(nameOf((await ws.card("id-1"))?.card)).toBe("Kay");
    expect((await ws.summaries()).map((s) => s.id)).toEqual(["id-1"]);
  });
});

test("reload drops stale working copies and history without writing them", async () => {
  const store = new MemoryStore();
  const a = await setup(store);
  await a.ws.importFiles([jsonFile("k.json", v3Card())]);
  const b = await Workspace.open({ store });
  const bEvents: WorkspaceEvent[] = [];
  b.on((e) => bEvents.push(e));
  await b.edit("id-1", [{ op: "replace", path: NAME, value: "Stale" }], "Rename"); // B's copy, never saved
  await a.ws.edit("id-1", [{ op: "replace", path: NAME, value: "From A" }], "Rename");
  await a.ws.flush();
  await b.reload();
  expect(nameOf((await b.card("id-1"))?.card)).toBe("From A");
  expect(b.canUndo("id-1")).toBe(false);
  expect(b.saveState("id-1")).toBe("saved");
  await b.flush();
  expect(nameOf((await store.getRecord("id-1"))?.card)).toBe("From A");
  expect(bEvents).toContainEqual({ type: "listChanged" });
  expect(bEvents).toContainEqual({ type: "cardChanged", id: "id-1" });
});

test("remove deletes the workspace copies only", async () => {
  const { ws, store } = await setup();
  await ws.importFiles([jsonFile("a.json", v3Card()), jsonFile("b.json", v3Card({ name: "B" }))]);
  await ws.edit("id-1", [{ op: "replace", path: NAME, value: "Kay" }], "Rename");
  await ws.remove(["id-1"]);
  await ws.flush();
  expect(await ws.card("id-1")).toBeUndefined();
  expect(await store.getOriginal("id-1")).toBeUndefined();
  expect((await ws.summaries()).map((s) => s.id)).toEqual(["id-2"]);
});

test("a card() read that finishes after remove() does not bring the card back", async () => {
  class Slow extends MemoryStore {
    gate: Promise<void> | undefined;
    override async getRecord(id: string) {
      const r = await super.getRecord(id);
      if (this.gate) await this.gate;
      return r;
    }
  }
  const store = new Slow();
  const { ws } = await setup(store);
  await ws.importFiles([jsonFile("a.json", v3Card())]);
  let release!: () => void;
  store.gate = new Promise<void>((r) => (release = r));
  const pending = ws.card("id-1");
  await ws.remove(["id-1"]);
  release();
  expect(await pending).toBeUndefined();
  store.gate = undefined;
  await expect(ws.edit("id-1", [], "x")).rejects.toThrow(/no card/);
});

test("edit keeps its own copy of the op values", async () => {
  const { ws } = await setup();
  await ws.importFiles([jsonFile("a.json", v3Card())]);
  const value = { deep: ["a"] };
  await ws.edit("id-1", [{ op: "add", path: "/data/extra", value }], "Add");
  value.deep.push("b");
  expect(((await ws.card("id-1"))!.card.data as JsonObject).extra).toEqual({ deep: ["a"] });
  await ws.undo("id-1");
  await ws.redo("id-1");
  expect(((await ws.card("id-1"))!.card.data as JsonObject).extra).toEqual({ deep: ["a"] });
});
