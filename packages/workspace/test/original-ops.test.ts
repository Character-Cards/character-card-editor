import { describe, expect, test } from "vitest";
import { getAt, liftFile, pointer } from "@ccedit/core";
import { Workspace } from "../src/workspace.ts";
import { MemoryStore } from "../src/memory-store.ts";
import { cardChunk, makePng, v3Card } from "./fixtures.ts";

const NAME = pointer("data", "name");

async function withPng() {
  let n = 0;
  const store = new MemoryStore();
  const ws = await Workspace.open({ store, uuid: () => `id-${++n}`, now: () => "2026-11-22T12:00:00.000Z" });
  const png = makePng([cardChunk("ccv3", v3Card())]);
  await ws.importFiles([{ name: "kaylee.png", bytes: png }]);
  return { ws, store, png };
}

test("downloadOriginal gives the exact bytes and file name", async () => {
  const { ws, png } = await withPng();
  await ws.edit("id-1", [{ op: "replace", path: NAME, value: "Kay" }], "Rename");
  const got = await ws.downloadOriginal("id-1");
  expect(got.name).toBe("kaylee.png");
  expect(got.bytes).toEqual(png);
  await expect(ws.downloadOriginal("nope")).rejects.toThrow();
});

describe("reset", () => {
  test("lifts the original again; card, binaries and sidecar replaced, history cleared, original untouched", async () => {
    const { ws, store, png } = await withPng();
    const originalBefore = await store.getOriginal("id-1");
    await ws.edit("id-1", [{ op: "replace", path: NAME, value: "Kay" }], "Rename");
    await ws.accept("id-1", "tags-rating:/data/rating");
    await store.replaceCard((await store.getRecord("id-1"))!, { assets: new Map() }); // binaries lost somehow
    await ws.reset("id-1");
    const fresh = liftFile(png, "kaylee.png");
    const r = (await ws.card("id-1"))!;
    expect(r.card).toEqual(fresh.doc);
    expect(r.upgrade?.pending).toEqual(["tags-rating:/data/rating"]);
    expect(r.upgrade?.decisions).toEqual({});
    expect(ws.canUndo("id-1")).toBe(false);
    expect(await ws.binaries("id-1")).toEqual(fresh.binaries);
    expect(await store.getRecord("id-1")).toEqual(r);
    expect(await store.getOriginal("id-1")).toEqual(originalBefore);
    expect(ws.saveState("id-1")).toBe("saved");
  });
});

describe("reupgrade", () => {
  test("diffs the working card against a fresh lift; taking entries is one undoable edit", async () => {
    const { ws } = await withPng();
    expect(await ws.reupgrade("id-1")).toEqual([]);
    await ws.edit("id-1", [{ op: "replace", path: NAME, value: "Kay" }, { op: "add", path: "/data/nickname", value: "K" }], "Edit");
    const entries = await ws.reupgrade("id-1");
    expect(entries).toContainEqual({ path: NAME, before: "Kay", after: "Kaylee" });
    const name = entries.filter((e) => e.path === NAME);
    await ws.takeReupgrade("id-1", name);
    let card = (await ws.card("id-1"))!.card;
    expect(getAt(card, NAME)).toBe("Kaylee");
    expect(getAt(card, "/data/nickname")).toBe("K");
    await ws.undo("id-1");
    card = (await ws.card("id-1"))!.card;
    expect(getAt(card, NAME)).toBe("Kay");
    await ws.takeReupgrade("id-1", await ws.reupgrade("id-1"));
    expect(await ws.reupgrade("id-1")).toEqual([]);
  });
});

test("takeReupgrade takes chosen entries in diff order, whatever order they come in", async () => {
  const { ws } = await withPng();
  await ws.edit("id-1", [{ op: "add", path: "/data/tags/-", value: "x" }, { op: "add", path: "/data/tags/-", value: "y" }], "Tags");
  const entries = (await ws.reupgrade("id-1")).filter((e) => e.path.startsWith("/data/tags/"));
  expect(entries.map((e) => e.path)).toEqual(["/data/tags/2", "/data/tags/1"]);
  await ws.takeReupgrade("id-1", [...entries].reverse());
  expect(getAt((await ws.card("id-1"))!.card, "/data/tags")).toEqual(["nsfw"]);
  await ws.undo("id-1");
  expect(getAt((await ws.card("id-1"))!.card, "/data/tags")).toEqual(["nsfw", "x", "y"]);
});

test("reset doesn't resurrect a card removed while it was reading the original", async () => {
  let n = 0;
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  class SlowStore extends MemoryStore {
    slow = false;
    entered!: () => void;
    override async getOriginal(id: string) {
      const got = await super.getOriginal(id);
      if (this.slow) this.entered();
      if (this.slow) await gate;
      return got;
    }
  }
  const store = new SlowStore();
  const ws = await Workspace.open({ store, uuid: () => `id-${++n}` });
  await ws.importFiles([{ name: "k.png", bytes: makePng([cardChunk("ccv3", v3Card())]) }]);
  await ws.card("id-1");
  store.slow = true;
  const inside = new Promise<void>((r) => (store.entered = r));
  const resetting = ws.reset("id-1");
  await inside;
  const removing = ws.remove(["id-1"]); // waits for the reset, which is running on the card
  release();
  await Promise.all([resetting, removing]);
  expect(await store.getRecord("id-1")).toBeUndefined();
  expect(await ws.card("id-1")).toBeUndefined();
});
