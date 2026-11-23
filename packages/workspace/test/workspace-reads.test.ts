import { describe, expect, test, vi } from "vitest";
import { pointer } from "@ccedit/core";
import { Workspace } from "../src/workspace.ts";
import { MemoryStore } from "../src/memory-store.ts";
import { cardChunk, jsonFile, makePng, v3Card } from "./fixtures.ts";

const NAME = pointer("data", "name");

async function setup() {
  const store = new MemoryStore();
  const list = vi.spyOn(store, "listSummaries");
  let n = 0;
  const ws = await Workspace.open({ store, uuid: () => `id-${++n}`, now: () => "2026-11-22T12:00:00.000Z", autosaveMs: 5 });
  return { ws, store, list };
}

describe("the card list is kept in memory", () => {
  test("listSummaries runs once at open; edits, imports, removals and restores update the list without it", async () => {
    const { ws, list } = await setup();
    expect(list).toHaveBeenCalledTimes(1);
    await ws.importFiles([jsonFile("k.json", v3Card()), jsonFile("r.json", v3Card({ name: "River" }))]);
    for (let i = 0; i < 20; i++) {
      await ws.edit("id-1", [{ op: "replace", path: NAME, value: `Kay ${i}` }], "Rename");
      await ws.summaries();
    }
    await ws.flush();
    expect((await ws.summaries()).map((s) => s.name)).toEqual(["Kay 19", "River"]);
    const { bytes } = await ws.backup();
    await ws.remove(["id-1"]);
    expect((await ws.summaries()).map((s) => s.name)).toEqual(["River"]);
    await ws.restore(bytes, async () => "keep-both");
    expect((await ws.summaries()).map((s) => s.name).sort()).toEqual(["Kay 19", "River", "River"]);
    await ws.reset("id-2");
    expect(list).toHaveBeenCalledTimes(1);
  });

  test("the summary written by autosave (errors, pending) shows in the list", async () => {
    const { ws } = await setup();
    await ws.importFiles([jsonFile("k.json", v3Card())]);
    await ws.edit("id-1", [{ op: "replace", path: NAME, value: 5 }], "Break the name");
    await ws.flush();
    await ws.reload(); // the working copy is gone: the list must still have the written summary
    expect((await ws.summaries())[0]?.errors).toBeGreaterThan(0);
  });

  test("reload re-reads the list: another workspace's import shows up", async () => {
    const { ws, store, list } = await setup();
    const other = await Workspace.open({ store });
    await other.importFiles([jsonFile("k.json", v3Card())]);
    expect(await ws.summaries()).toEqual([]);
    await ws.reload();
    expect(list).toHaveBeenCalledTimes(3); // ws open, other open, ws reload
    expect((await ws.summaries()).map((s) => s.name)).toEqual(["Kaylee"]);
  });
});

describe("imageRev", () => {
  test("absent at import, bumped by reset and by restore-replace, kept through edits and autosave", async () => {
    const { ws, store } = await setup();
    await ws.importFiles([{ name: "k.png", bytes: makePng([cardChunk("ccv3", v3Card())]) }]);
    const rev = async () => (await ws.summaries())[0]!.imageRev;
    expect(await rev()).toBeUndefined();
    await ws.reset("id-1");
    expect(await rev()).toBe(1);
    await ws.edit("id-1", [{ op: "replace", path: NAME, value: "Kay" }], "Rename");
    await ws.flush();
    expect(await rev()).toBe(1);
    expect((await store.getRecord("id-1"))!.summary.imageRev).toBe(1);
    const { bytes } = await ws.backup();
    await ws.restore(bytes, async () => "replace");
    expect(await rev()).toBe(2);
    expect((await store.getRecord("id-1"))!.summary.imageRev).toBe(2);
    await ws.restore(bytes, async () => "keep-both"); // a new id: its own revision, the old card's unchanged
    expect((await ws.summaries()).map((s) => s.imageRev)).toEqual([2, 1]);
  });
});

describe("image", () => {
  test("gives only the picture, without reading the other binaries", async () => {
    const { ws, store } = await setup();
    await ws.importFiles([{ name: "k.png", bytes: makePng([cardChunk("ccv3", v3Card())]) }, jsonFile("j.json", v3Card({ name: "J" }))]);
    const binaries = vi.spyOn(store, "getBinaries");
    const image = await ws.image("id-1");
    expect(image).toBeInstanceOf(Uint8Array);
    expect(image).toEqual((await store.getBinaries("id-1")).image);
    expect(await ws.image("id-2")).toBeUndefined();
    expect(await ws.image("nope")).toBeUndefined();
    expect(binaries).toHaveBeenCalledTimes(1); // the comparison above only
  });
});
