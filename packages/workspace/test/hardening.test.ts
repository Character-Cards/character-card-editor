import { describe, expect, test } from "vitest";
import { getAt, type Json } from "@ccedit/core";
import { MemoryStore } from "../src/memory-store.ts";
import { CardReloadedError, Workspace } from "../src/workspace.ts";
import { jsonFile, v3Card } from "./fixtures.ts";

const ICON = { type: "icon", uri: "ccdefault:", name: "main", ext: "png" };
const DESCRIPTION = "/data/description";
const describeAs = (value: string) => [{ op: "replace" as const, path: DESCRIPTION, value }];
const rename = (value: string) => [{ op: "replace" as const, path: "/data/name", value }];
const at = async (ws: Workspace, id: string, path: string): Promise<Json | undefined> => getAt((await ws.card(id))!.card, path);
const idle = () => new Promise((r) => setTimeout(r, 20));
const png = (size: number) => {
  const bytes = new Uint8Array(size);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return bytes;
};

/** How many steps card `id` can undo (undoes them all). */
async function undoCount(ws: Workspace, id: string): Promise<number> {
  let n = 0;
  while (await ws.undo(id)) n++;
  return n;
}

async function cards(count: number, options: { store?: MemoryStore; historyBytes?: number; autosaveMs?: number } = {}) {
  let n = 0;
  const store = options.store ?? new MemoryStore();
  const ws = await Workspace.open({ store, uuid: () => `id-${++n}`, autosaveMs: options.autosaveMs ?? 10, ...(options.historyBytes ? { historyBytes: options.historyBytes } : {}) });
  await ws.importFiles(Array.from({ length: count }, (_, i) => jsonFile(`c${i + 1}.json`, v3Card({ name: `Card ${i + 1}`, tags: [], assets: [ICON] }))));
  return { ws, store };
}

/** A MemoryStore whose next getRecord (or getBinaries) waits for `release()` before it reads. */
class Gated extends MemoryStore {
  #recordGate: Promise<void> | undefined;
  binaryReads = 0;
  gateNextRecord(): () => void {
    let release!: () => void;
    this.#recordGate = new Promise<void>((r) => (release = r));
    return release;
  }
  override async getRecord(id: string) {
    const gate = this.#recordGate;
    this.#recordGate = undefined;
    if (gate) await gate;
    return super.getRecord(id);
  }
  override async getBinaries(id: string) {
    this.binaryReads++;
    return super.getBinaries(id);
  }
}

describe("one history budget for the whole workspace (§3.1.1)", () => {
  const big = (c: string) => c.repeat(10_000);

  test("over budget, the oldest steps of the least recently used card go first", async () => {
    const { ws } = await cards(2, { historyBytes: 110_000 });
    await ws.edit("id-1", describeAs(big("a")), "Edit");
    await ws.edit("id-1", describeAs(big("b")), "Edit");
    await ws.edit("id-2", describeAs(big("c")), "Edit");
    await ws.edit("id-2", describeAs(big("d")), "Edit");
    expect(ws.historyBytes).toBeLessThanOrEqual(110_000);
    expect(await undoCount(ws, "id-2")).toBe(2);
    expect(await undoCount(ws, "id-1")).toBe(1);
  });

  test("histories of cards set aside to save memory count too, and are dropped first", async () => {
    const { ws } = await cards(2, { historyBytes: 110_000, autosaveMs: 1 });
    await ws.edit("id-1", describeAs(big("a")), "Edit");
    await ws.edit("id-1", describeAs(big("b")), "Edit");
    await ws.flush();
    expect(ws.evictIdle(["id-2"])).toEqual(["id-1"]);
    await ws.edit("id-2", describeAs(big("c")), "Edit");
    await ws.edit("id-2", describeAs(big("d")), "Edit");
    expect(ws.canUndo("id-1")).toBe(true);
    await ws.edit("id-2", describeAs(big("e")), "Edit");
    expect(ws.canUndo("id-1")).toBe(false);
    expect(ws.historyBytes).toBeLessThanOrEqual(110_000);
    expect(await undoCount(ws, "id-2")).toBe(3);
  });

  test("a picture step larger than the budget is kept only while it is the newest step", async () => {
    const { ws } = await cards(2, { historyBytes: 50_000 });
    await ws.replaceAssetFile("id-1", 0, png(60_000));
    expect(ws.canUndo("id-1")).toBe(true);
    await ws.edit("id-2", rename("Two"), "Rename");
    expect(ws.canUndo("id-1")).toBe(false);
    expect(ws.canUndo("id-2")).toBe(true);
    expect(ws.historyBytes).toBeLessThanOrEqual(50_000);
  });

  test("removed and reloaded cards' histories no longer count", async () => {
    const { ws } = await cards(2, { historyBytes: 110_000 });
    await ws.edit("id-1", describeAs(big("a")), "Edit");
    await ws.edit("id-1", describeAs(big("b")), "Edit");
    await ws.remove(["id-1"]);
    expect(ws.historyBytes).toBe(0);
    await ws.edit("id-2", describeAs(big("c")), "Edit");
    await ws.reload();
    expect(ws.historyBytes).toBe(0);
  });
});

describe("a commit queued before a reload is refused (§3.1.2)", () => {
  test("edit with a `since` from before reload() throws CardReloadedError and changes nothing", async () => {
    const { ws } = await cards(1);
    const since = ws.reloads;
    await ws.reload();
    expect(ws.reloads).toBe(since + 1);
    const failure = ws.edit("id-1", rename("Stale"), "Rename", { since });
    await expect(failure).rejects.toBeInstanceOf(CardReloadedError);
    await expect(failure).rejects.toThrow("This card was reloaded; your last change wasn't applied.");
    expect(await at(ws, "id-1", "/data/name")).toBe("Card 1");
    expect(ws.canUndo("id-1")).toBe(false);
    expect(ws.unsaved()).toEqual([]);
    await ws.edit("id-1", rename("Fresh"), "Rename", { since: ws.reloads });
    expect(await at(ws, "id-1", "/data/name")).toBe("Fresh");
  });

  test("a reload while the edit reads the card from storage refuses it too", async () => {
    const store = new Gated();
    const { ws } = await cards(1, { store });
    const release = store.gateNextRecord();
    const editing = ws.edit("id-1", rename("Stale"), "Rename", { since: ws.reloads });
    await idle();
    await ws.reload();
    release();
    await expect(editing).rejects.toBeInstanceOf(CardReloadedError);
    expect(await at(ws, "id-1", "/data/name")).toBe("Card 1");
    expect(ws.unsaved()).toEqual([]);
  });
});

describe("restore starts a fresh queue for an id it re-imports (§3.1.3)", () => {
  test("an operation queued for the removed card neither delays nor touches the restored one", async () => {
    const store = new Gated();
    const { ws } = await cards(1, { store });
    const { bytes } = await ws.backup();
    await ws.remove(["id-1"]);
    const release = store.gateNextRecord();
    const stale = ws.addAsset("id-1", { name: "stale.png", bytes: new Uint8Array([1]), type: "emotion" }).then(() => "ran", () => "rejected");
    await idle();
    const restored = await ws.restore(bytes, async () => "replace");
    expect(restored.imported).toEqual(["id-1"]);
    let added = false;
    const fresh = ws.addAsset("id-1", { name: "fresh.png", bytes: new Uint8Array([2]), type: "emotion" }).then(() => (added = true));
    await idle();
    expect(added).toBe(true);
    release();
    expect(await stale).toBe("rejected");
    await fresh;
    const names = ((await ws.card("id-1"))!.card.data as { assets: { name: string }[] }).assets.map((a) => a.name);
    expect(names).toEqual(["main", "fresh"]);
  });
});

describe("no change lands on a card while restore replaces it (§3.4.6's race, restore side)", () => {
  test("an edit made during restore Replace's write is refused; the stored card is the backup's", async () => {
    class SlowPut extends MemoryStore {
      began: (() => void) | undefined;
      override async putCard(card: Parameters<MemoryStore["putCard"]>[0]) {
        const began = this.began;
        this.began = undefined;
        began?.();
        await idle();
        return super.putCard(card);
      }
    }
    const store = new SlowPut();
    const { ws } = await cards(1, { store, autosaveMs: 60_000 });
    const { bytes } = await ws.backup();
    await ws.edit("id-1", describeAs("Before restore"), "Describe");
    await ws.flush();
    const begun = new Promise<void>((r) => (store.began = r));
    const restoring = ws.restore(bytes, async () => "replace");
    await begun;
    const edited = await ws.edit("id-1", rename("During restore"), "Rename").then(() => "applied", () => "refused");
    await Promise.all([restoring, ws.flush()]);
    await ws.flush();
    expect(edited).toBe("refused");
    expect(getAt((await store.getRecord("id-1"))!.card, DESCRIPTION)).toBe("A mechanic.");
    expect(await at(ws, "id-1", DESCRIPTION)).toBe("A mechanic.");
  });
});

describe("undo pressed during an asset operation (§3.1.4)", () => {
  test("waits for it, then undoes the step that was newest when undo was pressed", async () => {
    const store = new Gated();
    const { ws } = await cards(1, { store });
    await ws.card("id-1");
    await ws.edit("id-1", rename("Renamed"), "Rename");
    const release = store.gateNextRecord(); // holds addAsset in #writeFile
    const adding = ws.addAsset("id-1", { name: "late.png", bytes: new Uint8Array([1]), type: "emotion" });
    await idle();
    const undoing = ws.undo("id-1");
    await idle();
    release();
    await adding;
    expect(await undoing).toBe(true);
    expect(await at(ws, "id-1", "/data/name")).toBe("Card 1");
    expect(await at(ws, "id-1", "/data/assets/1/name")).toBe("late");
    expect(ws.canRedo("id-1")).toBe(true);
    expect(await ws.redo("id-1")).toBe(true);
    expect(await at(ws, "id-1", "/data/name")).toBe("Renamed");
    expect(await at(ws, "id-1", "/data/assets/1/name")).toBe("late");
    // Redone, the rename is the newest step again; beneath it is the asset's.
    expect(await ws.undo("id-1")).toBe(true);
    expect(await at(ws, "id-1", "/data/name")).toBe("Card 1");
    expect(await at(ws, "id-1", "/data/assets/1/name")).toBe("late");
    expect(await ws.undo("id-1")).toBe(true);
    expect(await at(ws, "id-1", "/data/assets/1")).toBeUndefined();
    expect(ws.canUndo("id-1")).toBe(false);
  });

  test("two undos pressed during the operation undo the two steps that were newest then", async () => {
    const store = new Gated();
    const { ws } = await cards(1, { store });
    await ws.card("id-1");
    await ws.edit("id-1", rename("One"), "Rename");
    await ws.edit("id-1", describeAs("Two"), "Describe");
    const release = store.gateNextRecord();
    const adding = ws.addAsset("id-1", { name: "late.png", bytes: new Uint8Array([1]), type: "emotion" });
    await idle();
    const first = ws.undo("id-1");
    const second = ws.undo("id-1");
    release();
    await adding;
    expect([await first, await second]).toEqual([true, true]);
    expect(await at(ws, "id-1", "/data/name")).toBe("Card 1");
    expect(await at(ws, "id-1", DESCRIPTION)).toBe("A mechanic.");
    expect(await at(ws, "id-1", "/data/assets/1/name")).toBe("late");
  });
});

describe("previewExport reads the binaries once (§3.1.5)", () => {
  test("one getBinaries per preview", async () => {
    const store = new Gated();
    const { ws } = await cards(1, { store });
    await ws.card("id-1");
    store.binaryReads = 0;
    await ws.previewExport("id-1", { format: "charx", target: "v4" });
    expect(store.binaryReads).toBe(1);
  });
});
