import { describe, expect, test, vi } from "vitest";
import { getAt, pointer, type JsonObject } from "@ccedit/core";
import { Workspace } from "../src/workspace.ts";
import { MemoryStore } from "../src/memory-store.ts";
import type { CardRecord } from "../src/types.ts";
import { cardChunk, jsonFile, makePng, v3Card } from "./fixtures.ts";

const NAME = pointer("data", "name");
const DESCRIPTION = pointer("data", "description");
const nameOf = (r: CardRecord | undefined): unknown => (r?.card.data as JsonObject | undefined)?.name;
const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function setup(store = new MemoryStore(), autosaveMs = 10) {
  let n = 0;
  const ws = await Workspace.open({ store, uuid: () => `id-${++n}`, now: () => "2026-11-22T12:00:00.000Z", autosaveMs });
  await ws.importFiles([jsonFile("k.json", v3Card())]);
  return { ws, store };
}

describe("pauseWrites / resumeWrites", () => {
  test("while paused edits apply in memory and stay pending; resume writes them; undo history is kept", async () => {
    const { ws, store } = await setup();
    ws.pauseWrites();
    await ws.edit("id-1", [{ op: "replace", path: NAME, value: "Kay" }], "Rename");
    await tick(40);
    await ws.flush();
    expect(ws.saveState("id-1")).toBe("pending");
    expect(nameOf(await store.getRecord("id-1"))).toBe("Kaylee");
    expect(nameOf(await ws.card("id-1"))).toBe("Kay");
    ws.resumeWrites();
    await vi.waitFor(() => expect(ws.saveState("id-1")).toBe("saved"));
    expect(nameOf(await store.getRecord("id-1"))).toBe("Kay");
    expect(ws.canUndo("id-1")).toBe(true);
    await ws.undo("id-1");
    expect(nameOf(await ws.card("id-1"))).toBe("Kaylee");
  });

  test("pausing cancels a write already scheduled", async () => {
    const { ws, store } = await setup(new MemoryStore(), 20);
    await ws.edit("id-1", [{ op: "replace", path: NAME, value: "Kay" }], "Rename");
    ws.pauseWrites();
    await tick(60);
    expect(nameOf(await store.getRecord("id-1"))).toBe("Kaylee");
    ws.resumeWrites();
    await ws.flush();
    expect(nameOf(await store.getRecord("id-1"))).toBe("Kay");
  });

  test("a write check that says no holds the write back; reload then drops it unwritten", async () => {
    const { ws, store } = await setup();
    let allowed = false;
    const check = vi.fn(() => allowed);
    ws.setWriteCheck(check);
    await ws.edit("id-1", [{ op: "replace", path: NAME, value: "Stale" }], "Rename");
    await ws.flush();
    expect(check).toHaveBeenCalled();
    expect(ws.saveState("id-1")).toBe("pending");
    expect(nameOf(await store.getRecord("id-1"))).toBe("Kaylee");
    await ws.reload();
    allowed = true;
    await ws.flush();
    expect(nameOf(await store.getRecord("id-1"))).toBe("Kaylee");
    expect(ws.saveState("id-1")).toBe("saved");
  });
});

describe("replacing a card cancels the old copy's autosave first", () => {
  /** putRecord can be held; replaceCard / putCard take a while to commit after writing (as an IndexedDB transaction does). */
  class Gated extends MemoryStore {
    gate: Promise<void> | undefined;
    override async putRecord(record: CardRecord): Promise<void> {
      if (this.gate) await this.gate;
      return super.putRecord(record);
    }
    override async replaceCard(...args: Parameters<MemoryStore["replaceCard"]>): Promise<void> {
      await super.replaceCard(...args);
      await tick(60);
    }
    override async putCard(...args: Parameters<MemoryStore["putCard"]>): Promise<void> {
      await super.putCard(...args);
      await tick(60);
    }
  }

  /** An edit tried while the flush before the replace is writing is refused (phase 4: no change lands on a card
   * being replaced), so no autosave of the old copy is armed when the flush ends. */
  async function editDuringFlush(ws: Workspace, store: Gated, replace: () => Promise<unknown>) {
    await ws.edit("id-1", [{ op: "replace", path: NAME, value: "First" }], "Rename");
    let release!: () => void;
    store.gate = new Promise<void>((r) => (release = r));
    const done = replace();
    await tick(5);
    await expect(ws.edit("id-1", [{ op: "replace", path: NAME, value: "Second" }], "Rename")).rejects.toThrow("This card is being reset or restored; your change wasn't applied. Try again.");
    store.gate = undefined;
    release();
    await done;
    await tick(80);
  }

  test("reset", async () => {
    const store = new Gated();
    const { ws } = await setup(store);
    await editDuringFlush(ws, store, () => ws.reset("id-1"));
    expect(nameOf(await store.getRecord("id-1"))).toBe("Kaylee");
    expect(nameOf(await ws.card("id-1"))).toBe("Kaylee");
  });

  test("restore with replace", async () => {
    const store = new Gated();
    const { ws } = await setup(store);
    const { bytes } = await ws.backup();
    await editDuringFlush(ws, store, () => ws.restore(bytes, async () => "replace"));
    expect(nameOf(await store.getRecord("id-1"))).toBe("Kaylee");
    expect(nameOf(await ws.card("id-1"))).toBe("Kaylee");
  });
});

test("takeReupgrade diffs the card as it is after reading the original: an edit made meanwhile that already took the value leaves nothing to take", async () => {
  class SlowOriginal extends MemoryStore {
    gate: Promise<void> | undefined;
    override async getOriginal(id: string) {
      const o = await super.getOriginal(id);
      if (this.gate) await this.gate;
      return o;
    }
  }
  const store = new SlowOriginal();
  let n = 0;
  const ws = await Workspace.open({ store, uuid: () => `id-${++n}` });
  await ws.importFiles([{ name: "k.png", bytes: makePng([cardChunk("ccv3", v3Card())]) }]);
  await ws.edit("id-1", [{ op: "replace", path: NAME, value: "Kay" }], "Rename");
  const entries = (await ws.reupgrade("id-1")).filter((e) => e.path === NAME);
  expect(entries).toHaveLength(1);
  let release!: () => void;
  store.gate = new Promise<void>((r) => (release = r));
  const taking = ws.takeReupgrade("id-1", entries);
  await tick(0);
  await ws.edit("id-1", [{ op: "replace", path: NAME, value: "Kaylee" }], "Rename back");
  release();
  await taking;
  // No empty "Take from re-upgrade" step was recorded: one undo reverts the rename back.
  await ws.undo("id-1");
  expect(nameOf(await ws.card("id-1"))).toBe("Kay");
});

test("takeReupgrade keeps an edit made while it read the original", async () => {
  class SlowOriginal extends MemoryStore {
    gate: Promise<void> | undefined;
    override async getOriginal(id: string) {
      const o = await super.getOriginal(id);
      if (this.gate) await this.gate;
      return o;
    }
  }
  const store = new SlowOriginal();
  let n = 0;
  const ws = await Workspace.open({ store, uuid: () => `id-${++n}` });
  await ws.importFiles([{ name: "k.png", bytes: makePng([cardChunk("ccv3", v3Card())]) }]);
  const description = getAt((await ws.card("id-1"))!.card, DESCRIPTION);
  await ws.edit("id-1", [{ op: "replace", path: DESCRIPTION, value: "Changed" }], "Describe");
  const entries = (await ws.reupgrade("id-1")).filter((e) => e.path === DESCRIPTION);
  expect(entries).toHaveLength(1);
  let release!: () => void;
  store.gate = new Promise<void>((r) => (release = r));
  const taking = ws.takeReupgrade("id-1", entries);
  await tick(0);
  await ws.edit("id-1", [{ op: "replace", path: NAME, value: "Kay" }], "Rename");
  release();
  await taking;
  const card = (await ws.card("id-1"))!.card;
  expect(getAt(card, NAME)).toBe("Kay");
  expect(getAt(card, DESCRIPTION)).toBe(description);
});
