import { afterEach, describe, expect, test, vi } from "vitest";
import { strToU8, unzipSync, zipSync } from "fflate";
import { History, entryBytes, type HistoryEntry } from "../src/history.ts";
import { IdbStore, MIGRATIONS, type Migration } from "../src/idb-store.ts";
import { MemoryStore } from "../src/memory-store.ts";
import { openStore } from "../src/open.ts";
import { checkSidecar, readBackup } from "../src/backup.ts";
import { LOCK_WAIT_MS, NotEditorError, Workspace } from "../src/workspace.ts";
import { FlakyStore } from "./flaky-store.ts";
import { jsonFile, storedCard, v3Card } from "./fixtures.ts";

const NAME = "/data/name";
const rename = (value: string) => [{ op: "replace" as const, path: NAME, value }];
const nameOf = (card: { data?: unknown } | undefined) => (card?.data as { name?: unknown } | undefined)?.name;
let dbs = 0;
const freshName = () => `ccedit-followups-${++dbs}-${Math.random()}`;

async function withCards(count = 1, options: { autosaveMs?: number; store?: MemoryStore } = {}) {
  let n = 0;
  const store = options.store ?? new MemoryStore();
  const ws = await Workspace.open({ store, uuid: () => `id-${++n}`, autosaveMs: options.autosaveMs ?? 10 });
  const files = Array.from({ length: count }, (_, i) => jsonFile(`c${i + 1}.json`, v3Card({ name: `Card ${i + 1}`, tags: [] })));
  await ws.importFiles(files);
  return { ws, store };
}

describe("openStore says why it fell back to memory", () => {
  afterEach(() => vi.unstubAllGlobals());

  test("no IndexedDB", async () => {
    vi.stubGlobal("indexedDB", undefined);
    const store = await openStore({ name: freshName() });
    expect(store.mode).toBe("memory");
    expect(store.fallback).toEqual({ reason: "no-indexeddb", detail: "This browser offers no IndexedDB here." });
  });

  test("the probe is refused, or never answers", async () => {
    vi.stubGlobal("indexedDB", { open: () => { throw new DOMException("The operation is insecure.", "SecurityError"); } });
    expect((await openStore({ name: freshName() })).fallback).toEqual({ reason: "probe-failed", detail: "The operation is insecure." });
    vi.stubGlobal("indexedDB", { open: () => ({}) });
    expect((await openStore({ name: freshName(), timeoutMs: 20 })).fallback).toEqual({
      reason: "probe-failed",
      detail: "IndexedDB didn't answer a test write within 20 ms.",
    });
  });

  test("the editor's own database fails to open while the probe works", async () => {
    const real = globalThis.indexedDB;
    const name = freshName();
    vi.stubGlobal("indexedDB", {
      open: (db: string, version?: number) => {
        if (db === name) throw new DOMException("Disk is full.", "UnknownError");
        return real.open(db, version);
      },
      deleteDatabase: (db: string) => real.deleteDatabase(db),
    });
    const store = await openStore({ name, probeName: freshName() });
    expect(store.mode).toBe("memory");
    expect(store.fallback).toEqual({ reason: "open-failed", detail: "Disk is full." });
  });

  test("a failing migration: memory, and the database is left at its old version", async () => {
    const name = freshName();
    const v1 = await IdbStore.open({ name });
    await v1.putCard(storedCard("a"));
    v1.close();
    const broken: Migration = async () => {
      throw new Error("bad record");
    };
    const store = await openStore({ name, version: 2, migrations: { ...MIGRATIONS, 2: broken } });
    expect(store.mode).toBe("memory");
    expect(store.fallback?.reason).toBe("migration-failed");
    expect(store.fallback?.detail).toMatch(/couldn't be upgraded.*bad record/);
    const again = await IdbStore.open({ name });
    expect((await again.getRecord("a"))?.id).toBe("a");
    again.close();
  });

  test("IndexedDB in use: no fallback; Workspace.fallback mirrors the store", async () => {
    const store = await openStore({ name: freshName() });
    expect(store.mode).toBe("idb");
    expect(store.fallback).toBeUndefined();
    const memory = new MemoryStore({ fallback: { reason: "no-indexeddb", detail: "none" } });
    expect((await Workspace.open({ store: memory })).fallback).toEqual({ reason: "no-indexeddb", detail: "none" });
    expect((await Workspace.open({ store: new MemoryStore() })).fallback).toBeUndefined();
  });
});

describe("undo history bounded by size", () => {
  const entry = (label: string, text = ""): HistoryEntry => ({
    ops: [{ op: "replace", path: "/data/description", value: text }],
    inverse: [{ op: "replace", path: "/data/description", value: "" }],
    label,
    decisions: [],
  });

  test("entryBytes is 2 bytes per UTF-16 unit of ops, inverse, decisions and label", () => {
    const e = entry("Edit", "abc");
    const units = JSON.stringify(e.ops).length + JSON.stringify(e.inverse).length + JSON.stringify(e.decisions).length + 4;
    expect(entryBytes(e)).toBe(2 * units);
    const withPicture: HistoryEntry = { ...e, image: { before: new Uint8Array(1000), after: undefined } };
    expect(entryBytes(withPicture)).toBe(2 * units + 1000); // a replaced picture kept for undo counts byte for byte
  });

  test("past the byte cap the oldest entries go; the newest always stays", () => {
    const big = "x".repeat(1000);
    const one = entryBytes(entry("1", big));
    const h = new History(500, one * 3);
    for (const l of ["1", "2", "3", "4", "5"]) h.push(entry(l, big));
    expect(h.size).toBe(3);
    expect(h.bytes).toBe(one * 3);
    expect([h.undo()?.label, h.undo()?.label, h.undo()?.label, h.undo()]).toEqual(["5", "4", "3", undefined]);
    const tiny = new History(500, 10);
    tiny.push(entry("huge", big));
    expect(tiny.size).toBe(1);
    tiny.push(entry("next", big));
    expect(tiny.size).toBe(1);
    expect(tiny.undo()?.label).toBe("next");
  });

  test("undo and redo move bytes between the stacks; a new edit drops the redo bytes", () => {
    const h = new History();
    h.push(entry("1", "aaaa"));
    h.push(entry("2", "bbbbbbbb"));
    const total = h.bytes;
    h.undo();
    expect(h.bytes).toBe(total);
    h.push(entry("3", "c"));
    expect(h.bytes).toBe(entryBytes(entry("1", "aaaa")) + entryBytes(entry("3", "c")));
    h.clear();
    expect(h.bytes).toBe(0);
  });
});

describe("idle working copies are evicted", () => {
  test("saved copies other than the kept one leave memory; unsaved ones stay; undo still works", async () => {
    const { ws } = await withCards(3, { autosaveMs: 60_000 });
    for (const id of ["id-1", "id-2", "id-3"]) await ws.card(id);
    await ws.edit("id-1", rename("One"), "Rename");
    await ws.edit("id-2", rename("Two"), "Rename");
    await ws.flush();
    await ws.edit("id-3", rename("Three, unsaved"), "Rename");
    expect(ws.unsaved()).toEqual(["id-3"]);
    expect(ws.evictIdle(["id-1"])).toEqual(["id-2"]);
    expect(ws.openCount).toBe(2);
    expect(ws.canUndo("id-2")).toBe(true);
    expect(nameOf((await ws.card("id-2"))?.card)).toBe("Two");
    expect(await ws.undo("id-2")).toBe(true);
    expect(nameOf((await ws.card("id-2"))?.card)).toBe("Card 2");
    expect(nameOf((await ws.card("id-3"))?.card)).toBe("Three, unsaved");
  });

  test("an edit already running when its card is evicted still lands and is saved", async () => {
    const { ws, store } = await withCards(1);
    await ws.card("id-1");
    const editing = ws.edit("id-1", rename("During eviction"), "Rename");
    expect(ws.evictIdle([])).toEqual(["id-1"]);
    await editing;
    await ws.flush();
    expect(nameOf((await store.getRecord("id-1"))?.card)).toBe("During eviction");
    expect(ws.canUndo("id-1")).toBe(true);
  });

  test("reload and remove drop parked histories too", async () => {
    const { ws } = await withCards(2);
    await ws.edit("id-1", rename("A"), "Rename");
    await ws.edit("id-2", rename("B"), "Rename");
    await ws.flush();
    ws.evictIdle([]);
    await ws.remove(["id-2"]);
    expect(ws.canUndo("id-2")).toBe(false);
    await ws.reload();
    expect(ws.canUndo("id-1")).toBe(false);
  });
});

describe("unsaved()", () => {
  test("lists cards with a waiting change or a failed write, and nothing once stored", async () => {
    const store = new FlakyStore();
    const { ws } = await withCards(2, { autosaveMs: 60_000, store });
    await ws.edit("id-1", rename("Waiting"), "Rename");
    expect(ws.unsaved()).toEqual(["id-1"]);
    store.failing = true;
    await ws.flush();
    expect(ws.saveState("id-1")).toBe("failed");
    expect(ws.unsaved()).toEqual(["id-1"]);
    store.failing = false;
    await ws.flush();
    expect(ws.unsaved()).toEqual([]);
  });
});

describe("restore and reset check the editing lock before each write", () => {
  test("restore stops with NotEditorError when the tab lost the lock during a conflict question", async () => {
    const { ws, store } = await withCards(2);
    const { bytes } = await ws.backup();
    await ws.edit("id-1", rename("Mine"), "Rename");
    await ws.flush();
    let editor = true;
    ws.setWriteCheck(() => editor);
    const asked: string[] = [];
    const restoring = ws.restore(bytes, async (id) => {
      asked.push(id);
      editor = false; // another tab took over while the dialog was open
      return "replace";
    });
    await expect(restoring).rejects.toBeInstanceOf(NotEditorError);
    await expect(ws.restore(bytes, async () => "replace")).rejects.toThrow(
      "This tab is no longer the editor: another tab took over editing. Nothing was restored.",
    );
    expect(asked).toEqual(["id-1"]);
    expect(nameOf((await store.getRecord("id-1"))?.card)).toBe("Mine");
  });

  test("the stop message counts what was restored before it", async () => {
    const source = await withCards(2);
    const { bytes } = await source.ws.backup();
    const { ws } = await withCards(1); // id-1 here clashes; id-2 is new
    let editor = true;
    ws.setWriteCheck(() => editor);
    const restoring = ws.restore(bytes, async () => {
      editor = false;
      return "replace";
    });
    await expect(restoring).rejects.toThrow(
      "This tab is no longer the editor: another tab took over editing. The restore stopped after 0 of 2 cards; restore the rest in the tab that edits now.",
    );
  });

  test("while writes are paused (the lock is checking) restore waits, then goes on as the editor", async () => {
    const source = await withCards(1);
    const { bytes } = await source.ws.backup();
    const { ws } = await withCards(0);
    let state: "editor" | "checking" = "checking";
    ws.setWriteCheck(() => state === "editor");
    ws.pauseWrites();
    let done = false;
    const restoring = ws.restore(bytes, async () => "replace").then((r) => {
      done = true;
      return r;
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(done).toBe(false);
    state = "editor";
    ws.resumeWrites();
    expect((await restoring).imported).toEqual(["id-1"]);
  });

  test("... and stops when the check ends read-only", async () => {
    const source = await withCards(1);
    const { bytes } = await source.ws.backup();
    const { ws } = await withCards(0);
    ws.setWriteCheck(() => false);
    ws.pauseWrites();
    const restoring = ws.restore(bytes, async () => "replace");
    await new Promise((r) => setTimeout(r, 20));
    ws.resumeWrites();
    await expect(restoring).rejects.toBeInstanceOf(NotEditorError);
    expect(await ws.summaries()).toEqual([]);
  });

  test("reset refuses when the tab is no longer the editor, and leaves the card as it was", async () => {
    const { ws, store } = await withCards(1);
    await ws.edit("id-1", rename("Edited"), "Rename");
    await ws.flush();
    ws.setWriteCheck(() => false);
    await expect(ws.reset("id-1")).rejects.toThrow("This tab is no longer the editor: another tab took over editing. The card was not reset.");
    expect(nameOf((await store.getRecord("id-1"))?.card)).toBe("Edited");
    expect(nameOf((await ws.card("id-1"))?.card)).toBe("Edited");
    ws.setWriteCheck(undefined);
    await ws.reset("id-1");
    expect(nameOf((await ws.card("id-1"))?.card)).toBe("Card 1");
  });
});

describe("restore checks the backup instead of trusting it", () => {
  async function tamper(change: (files: Record<string, Uint8Array>) => void) {
    let n = 0;
    const ws = await Workspace.open({ store: new MemoryStore(), uuid: () => `id-${++n}` });
    await ws.importFiles([jsonFile("k.json", v3Card())]); // the nsfw tag: one pending judgement
    const files = unzipSync((await ws.backup()).bytes);
    change(files);
    return zipSync(files);
  }
  const json = (bytes: Uint8Array | undefined) => JSON.parse(new TextDecoder().decode(bytes));

  test("the list row is recomputed: name, errors, pending and picture come from the card itself", async () => {
    const bytes = await tamper((files) => {
      const cardFile = json(files["cards/id-1/card.json"]);
      cardFile.record.summary = { ...cardFile.record.summary, name: "Forged", errors: 7, pending: 0, hasImage: true, creator: "nobody" };
      files["cards/id-1/card.json"] = strToU8(JSON.stringify(cardFile));
    });
    const restored = readBackup(bytes).cards[0]!;
    expect(restored.ok && restored.card.record.summary).toMatchObject({ name: "Kaylee", creator: "sam", errors: 0, pending: 1, hasImage: false });
    const other = await Workspace.open({ store: new MemoryStore() });
    await other.restore(bytes, async () => "replace");
    expect((await other.summaries())[0]).toMatchObject({ name: "Kaylee", pending: 1, errors: 0, hasImage: false });
  });

  test("assetFiles are kept through backup and restore, and a malformed list fails that card", async () => {
    const kept = await tamper((files) => {
      const cardFile = json(files["cards/id-1/card.json"]);
      cardFile.record.assetFiles = ["embeded://assets/icon/images/a.png"];
      files["cards/id-1/card.json"] = strToU8(JSON.stringify(cardFile));
    });
    const restored = readBackup(kept).cards[0]!;
    expect(restored.ok && restored.card.record.assetFiles).toEqual(["embeded://assets/icon/images/a.png"]);
    const bad = await tamper((files) => {
      const cardFile = json(files["cards/id-1/card.json"]);
      cardFile.record.assetFiles = ["x", 3];
      files["cards/id-1/card.json"] = strToU8(JSON.stringify(cardFile));
    });
    expect(readBackup(bad).cards[0]).toMatchObject({ ok: false, reason: "card.json has assetFiles that aren't a list of distinct file keys." });
  });

  test("a sidecar of the wrong shape fails that card with the reason", async () => {
    const cases: [unknown, string][] = [
      [[], "no report with a list of changes"],
      [{ report: { changes: [{ id: "x" }] }, pending: [], decisions: {} }, "a change without its id, step, path or message"],
      [{ report: { changes: [] }, pending: ["ghost"], decisions: {} }, "pending ghost is not a judgement of the report"],
      [{ report: { changes: [] }, pending: [], decisions: { ghost: { kind: "accept" } } }, "decision ghost names no change of the report"],
    ];
    for (const [sidecar, reason] of cases) {
      const bytes = await tamper((files) => { files["cards/id-1/sidecar.json"] = strToU8(JSON.stringify(sidecar)); });
      const other = await Workspace.open({ store: new MemoryStore() });
      const result = await other.restore(bytes, async () => "replace");
      expect(result.failed).toEqual([{ fileName: "cards/id-1", reason: `sidecar.json has the wrong shape: ${reason}.` }]);
    }
  });

  test("checkSidecar accepts what the workspace writes, and refuses a bad decision", async () => {
    let n = 0;
    const ws = await Workspace.open({ store: new MemoryStore(), uuid: () => `id-${++n}` });
    await ws.importFiles([jsonFile("k.json", v3Card())]);
    const sidecar = (await ws.card("id-1"))!.upgrade!;
    expect(checkSidecar(structuredClone(sidecar))).toEqual(sidecar);
    const id = sidecar.pending[0]!;
    expect(() => checkSidecar({ ...sidecar, decisions: { [id]: { kind: "edit" } } })).toThrow(`decision ${id} is not accept, reject or edit with a value`);
    expect(() => checkSidecar({ ...sidecar, pending: [id, id] })).toThrow("pending names a change twice");
  });
});

describe("reset runs after the card's asset operations", () => {
  const ICON = { type: "icon", uri: "ccdefault:", name: "main", ext: "png" };
  class Gated extends MemoryStore {
    gate: ((key: string) => boolean) | undefined;
    release!: () => void;
    hit!: Promise<void>;
    #hit!: () => void;
    arm(pred: (key: string) => boolean) {
      this.gate = pred;
      this.hit = new Promise((r) => (this.#hit = r));
    }
    override async putBinary(id: string, key: string, bytes: Uint8Array | undefined) {
      if (this.gate?.(key)) {
        this.gate = undefined;
        const wait = new Promise<void>((r) => (this.release = r));
        this.#hit();
        await wait;
      }
      return super.putBinary(id, key, bytes);
    }
  }
  async function start() {
    const store = new Gated();
    let n = 0;
    const ws = await Workspace.open({ store, uuid: () => `id-${++n}`, autosaveMs: 10 });
    await ws.importFiles([jsonFile("j.json", v3Card({ assets: [ICON] }))]);
    return { ws, store };
  }

  test("a picture replace in flight lands first; the reset then restores the original picture", async () => {
    const { ws, store } = await start();
    const before = await store.getImage("id-1");
    store.arm((k) => !k.startsWith("embeded://"));
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    const replacing = ws.replaceAssetFile("id-1", 0, png);
    await store.hit;
    const resetting = ws.reset("id-1");
    await new Promise((r) => setTimeout(r, 20));
    store.release();
    await Promise.all([replacing, resetting]);
    await ws.flush();
    expect(await store.getImage("id-1")).toEqual(before);
    expect((await store.getRecord("id-1"))?.summary.hasImage).toBe(before !== undefined);
  });

  test("an addAsset in flight leaves no orphan binary after the reset", async () => {
    const { ws, store } = await start();
    store.arm((k) => k.startsWith("embeded://"));
    const adding = ws.addAsset("id-1", { name: "smile.png", bytes: new Uint8Array([1, 2]), type: "emotion" });
    await store.hit;
    const resetting = ws.reset("id-1");
    await new Promise((r) => setTimeout(r, 20));
    store.release();
    await Promise.all([adding, resetting]);
    await ws.flush();
    expect(Object.keys((await store.getBinaries("id-1")).assets)).toEqual([]);
    expect((await store.getRecord("id-1"))?.assetFiles).toBeUndefined();
  });
});

describe("waiting for the lock is bounded", () => {
  test("a check that never ends stops the restore after LOCK_WAIT_MS", async () => {
    const source = await withCards(1);
    const { bytes } = await source.ws.backup();
    const { ws } = await withCards(0);
    ws.setWriteCheck(() => true);
    ws.pauseWrites();
    vi.useFakeTimers();
    try {
      const restoring = ws.restore(bytes, async () => "replace");
      const settled = expect(restoring).rejects.toThrow("The editing lock didn't answer; try again.");
      await vi.advanceTimersByTimeAsync(LOCK_WAIT_MS + 1);
      await settled;
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("round 2: queue per card, restore timeout, shared pictures", () => {
  test("an addAsset called while a reset runs lands on the reset card or leaves nothing", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    class SlowReplace extends MemoryStore {
      override async replaceCard(...args: Parameters<MemoryStore["replaceCard"]>) {
        await gate;
        return super.replaceCard(...args);
      }
    }
    const store = new SlowReplace();
    let n = 0;
    const ws = await Workspace.open({ store, uuid: () => `id-${++n}`, autosaveMs: 10 });
    await ws.importFiles([jsonFile("j.json", v3Card())]);
    const resetting = ws.reset("id-1");
    await new Promise((r) => setTimeout(r, 10));
    const adding = ws.addAsset("id-1", { name: "late.png", bytes: new Uint8Array([1, 2]), type: "emotion" }).then(() => "ok", () => "rejected");
    await new Promise((r) => setTimeout(r, 10));
    release();
    await resetting;
    const outcome = await adding;
    await ws.flush();
    const keys = Object.keys((await store.getBinaries("id-1")).assets);
    const card = (await store.getRecord("id-1"))!;
    const listed = JSON.stringify(card.card);
    if (outcome === "ok") for (const k of keys) expect(listed).toContain(k);
    else expect(keys).toEqual([]);
  });

  test("restore rethrows the lock timeout instead of recording a failed card and waiting again", async () => {
    const source = await withCards(2);
    const { bytes } = await source.ws.backup();
    const { ws } = await withCards(2); // both ids clash
    ws.setWriteCheck(() => true);
    vi.useFakeTimers();
    try {
      let asked = 0;
      const restoring = ws.restore(bytes, async () => {
        asked++;
        ws.pauseWrites(); // the lock starts a check that never ends
        return "replace";
      });
      const settled = expect(restoring).rejects.toThrow("The editing lock didn't answer; try again.");
      await vi.advanceTimersByTimeAsync(LOCK_WAIT_MS + 1);
      await settled;
      expect(asked).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  test("a shared picture is counted again once the step that shared it has been dropped", () => {
    const MiB = 1024 * 1024;
    const [a1, a2, a3] = [new Uint8Array(MiB), new Uint8Array(MiB), new Uint8Array(MiB)];
    const step = (label: string, before: Uint8Array | undefined, after: Uint8Array): HistoryEntry => ({ ops: [], inverse: [], label, decisions: [], image: { before, after } });
    const h = new History(2);
    const [A, B, C] = [step("A", undefined, a1), step("B", a1, a2), step("C", a2, a3)];
    h.push(A);
    h.push(B);
    h.push(C); // A is dropped; B's before (a1) is still alive through B
    expect(h.size).toBe(2);
    expect(h.bytes).toBe(entryBytes(B) + entryBytes(C) - MiB); // a2 shared by B and C, a1 by B alone
  });
});

describe("restore and remove wait for the card's running writes", () => {
  const ICON = { type: "icon", uri: "ccdefault:", name: "main", ext: "png" };
  class Held extends MemoryStore {
    recordGate: Promise<void> | undefined;
    binaryGate: { hit: () => void; wait: Promise<void>; match: (key: string) => boolean } | undefined;
    override async getRecord(id: string) {
      const got = await super.getRecord(id);
      if (this.recordGate) await this.recordGate;
      return got;
    }
    override async putBinary(id: string, key: string, bytes: Uint8Array | undefined) {
      const g = this.binaryGate;
      if (g?.match(key)) {
        this.binaryGate = undefined;
        g.hit();
        await g.wait;
      }
      return super.putBinary(id, key, bytes);
    }
  }
  const png = (fill: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, fill, fill]);
  async function start(store: Held) {
    let n = 0;
    const ws = await Workspace.open({ store, uuid: () => `id-${++n}`, autosaveMs: 10 });
    await ws.importFiles([jsonFile("j.json", v3Card({ name: "BackedUp", assets: [ICON] }))]);
    return ws;
  }
  const idle = () => new Promise((r) => setTimeout(r, 20));

  test("restore Replace during an in-flight addAsset: the stored card is the backup's", async () => {
    const store = new Held();
    const ws = await start(store);
    const { bytes } = await ws.backup();
    await ws.edit("id-1", rename("Later"), "Rename");
    await ws.flush();
    let release!: () => void;
    store.recordGate = new Promise<void>((r) => (release = r));
    const adding = ws.addAsset("id-1", { name: "late.png", bytes: new Uint8Array([1, 2]), type: "emotion" });
    await idle();
    const restoring = ws.restore(bytes, async () => "replace");
    await idle();
    store.recordGate = undefined;
    release();
    await Promise.all([adding, restoring]);
    await ws.flush();
    expect(nameOf((await store.getRecord("id-1"))?.card)).toBe("BackedUp");
    expect(Object.keys((await store.getBinaries("id-1")).assets)).toEqual([]);
    expect((await store.getRecord("id-1"))?.assetFiles).toBeUndefined();
  });

  test("remove during an in-flight addAsset: the card is gone, nothing is left, backup still works", async () => {
    const store = new Held();
    const ws = await start(store);
    await ws.card("id-1"); // open: the gate lands on #writeFile's getRecord, not on opening the card
    let release!: () => void;
    store.recordGate = new Promise<void>((r) => (release = r));
    const adding = ws.addAsset("id-1", { name: "late.png", bytes: new Uint8Array([1, 2]), type: "emotion" }).catch(() => undefined);
    await idle();
    const removing = ws.remove(["id-1"]);
    await idle();
    store.recordGate = undefined;
    release();
    await Promise.all([adding, removing]);
    await ws.flush();
    expect(await store.getRecord("id-1")).toBeUndefined();
    expect(await store.getOriginal("id-1")).toBeUndefined();
    expect(Object.keys((await store.getBinaries("id-1")).assets)).toEqual([]);
    await ws.reload();
    expect(await ws.summaries()).toEqual([]);
    expect((await ws.backup()).bytes.length).toBeGreaterThan(0);
  });

  test("a picture undo running during a restore writes before it, so the backup's picture wins", async () => {
    const store = new Held();
    const ws = await start(store);
    const original = await store.getImage("id-1");
    const { bytes } = await ws.backup();
    await ws.replaceAssetFile("id-1", 0, png(1));
    await ws.replaceAssetFile("id-1", 0, png(2));
    let release!: () => void;
    let hit!: () => void;
    const entered = new Promise<void>((r) => (hit = r));
    store.binaryGate = { hit, wait: new Promise<void>((r) => (release = r)), match: (k) => !k.startsWith("embeded://") };
    const undoing = ws.undo("id-1"); // writes png(1) back, held
    await entered;
    const restoring = ws.restore(bytes, async () => "replace");
    await idle();
    release();
    await Promise.all([undoing, restoring]);
    await ws.flush();
    expect(await store.getImage("id-1")).toEqual(original);
  });

  test("operations queued behind a running one don't run once the card is removed", async () => {
    const store = new Held();
    const ws = await start(store);
    await ws.card("id-1");
    let release!: () => void;
    store.recordGate = new Promise<void>((r) => (release = r));
    const adding = ws.addAsset("id-1", { name: "late.png", bytes: new Uint8Array([1, 2]), type: "emotion" }).catch(() => undefined);
    await idle();
    const resetting = ws.reset("id-1").then(() => "ran", () => "rejected");
    const addingToo = ws.addAsset("id-1", { name: "later.png", bytes: new Uint8Array([3]), type: "emotion" }).then(() => "ran", () => "rejected");
    const undoing = ws.undo("id-1").then(() => "ran", () => "rejected");
    const removing = ws.remove(["id-1"]);
    await idle();
    store.recordGate = undefined;
    release();
    await Promise.all([adding, removing]);
    expect(await Promise.all([resetting, addingToo, undoing])).toEqual(["rejected", "rejected", "rejected"]);
    await ws.flush();
    expect(await store.getRecord("id-1")).toBeUndefined();
    expect(Object.keys((await store.getBinaries("id-1")).assets)).toEqual([]);
    expect(ws.openCount).toBe(0);
    await ws.reload();
    expect(await ws.summaries()).toEqual([]);
    expect((await ws.backup()).bytes.length).toBeGreaterThan(0);
  });
});
