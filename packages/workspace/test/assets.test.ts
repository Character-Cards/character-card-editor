import { describe, expect, test } from "vitest";
import { strToU8, unzipSync, zipSync } from "fflate";
import { getAt, type Json, type JsonObject } from "@ccedit/core";
import { Workspace, ReadOnlyWorkspaceError } from "../src/workspace.ts";
import { MemoryStore } from "../src/memory-store.ts";
import { ASSET_FILE_LIMIT } from "../src/asset-files.ts";
import { FlakyStore } from "./flaky-store.ts";
import { cardChunk, jsonFile, makePng, v3Card, v3Lorebook } from "./fixtures.ts";

const ICON = { type: "icon", uri: "ccdefault:", name: "main", ext: "png" };
const bytes = (...b: number[]) => new Uint8Array(b);
const released = (changes: { step: string; path: string }[]): string[] => changes.filter((c) => c.step === "write.released").map((c) => c.path);

async function setup(store: MemoryStore = new MemoryStore()) {
  let n = 0;
  const ws = await Workspace.open({ store, uuid: () => `id-${++n}`, now: () => "2026-11-23T12:00:00.000Z", autosaveMs: 10 });
  await ws.importFiles([
    jsonFile("kaylee.json", v3Card({ assets: [ICON] })),
    { name: "river.png", bytes: makePng([cardChunk("ccv3", v3Card({ name: "River", assets: [ICON] }))]) },
    jsonFile("world.json", v3Lorebook()),
    jsonFile("bare.json", { spec: "chara_card_v4", spec_version: "4.0", data: { name: "Bare", extensions: {} } }),
  ]);
  return { ws, store };
}

const at = async (ws: Workspace, id: string, path: string): Promise<Json | undefined> => getAt((await ws.card(id))!.card, path);
const charxNames = async (ws: Workspace, id: string): Promise<string[]> => {
  const { files, failed } = await ws.exportCards([id], { format: "charx", target: "v4", provenance: false });
  expect(failed).toEqual([]);
  return Object.keys(unzipSync(files[0]!.bytes)).sort();
};

describe("addAsset", () => {
  test("the file becomes embeded://assets/<type>/<folder>/<name> and a new asset; undo keeps the binary for redo", async () => {
    const { ws, store } = await setup();
    await ws.addAsset("id-1", { name: "smile.png", bytes: bytes(1, 2), type: "emotion" });
    const uri = "embeded://assets/emotion/images/smile.png";
    expect(await at(ws, "id-1", "/data/assets")).toEqual([ICON, { type: "emotion", uri, name: "smile", ext: "png" }]);
    expect((await store.getBinaries("id-1")).assets.get(uri)).toEqual(bytes(1, 2));
    await ws.undo("id-1");
    expect(await at(ws, "id-1", "/data/assets")).toEqual([ICON]);
    expect((await store.getBinaries("id-1")).assets.get(uri)).toEqual(bytes(1, 2));
    await ws.redo("id-1");
    expect(await at(ws, "id-1", "/data/assets/1/uri")).toBe(uri);
  });

  test("names are made safe and unique; an extension-less file is 'unknown'", async () => {
    const { ws } = await setup();
    await ws.addAsset("id-1", { name: "My Pic!.PNG", bytes: bytes(1), type: "background" });
    await ws.addAsset("id-1", { name: "My Pic!.PNG", bytes: bytes(2), type: "background" });
    await ws.addAsset("id-1", { name: "notes", bytes: bytes(3), type: "x_mine" });
    const uris = ((await at(ws, "id-1", "/data/assets")) as JsonObject[]).map((a) => a.uri);
    expect(uris).toEqual(["ccdefault:", "embeded://assets/background/images/My_Pic_.png", "embeded://assets/background/images/My_Pic_-2.png",
      "embeded://assets/x_mine/other/notes.unknown"]);
    expect(await at(ws, "id-1", "/data/assets/3/ext")).toBe("unknown");
  });

  test("a card without assets keeps its default icon (V4 §7.1) when one is added", async () => {
    const { ws } = await setup();
    await ws.addAsset("id-4", { name: "bg.webp", bytes: bytes(1), type: "background" });
    expect(await at(ws, "id-4", "/data/assets")).toEqual([ICON, { type: "background", uri: "embeded://assets/background/images/bg.webp", name: "bg", ext: "webp" }]);
    await ws.undo("id-4");
    expect(await at(ws, "id-4", "/data/assets")).toBeUndefined();
  });

  test("removing the default icon of a card without a list writes an empty list", async () => {
    const { ws } = await setup();
    await ws.removeAsset("id-4", 0);
    expect(await at(ws, "id-4", "/data/assets")).toEqual([]);
    await ws.undo("id-4");
    expect(await at(ws, "id-4", "/data/assets")).toBeUndefined();
  });

  test("a file over 512 MiB is refused and the card is unchanged", async () => {
    const { ws } = await setup();
    const big = bytes(1);
    Object.defineProperty(big, "length", { get: () => ASSET_FILE_LIMIT + 1 });
    await expect(ws.addAsset("id-1", { name: "huge.mp4", bytes: big, type: "other" })).rejects.toThrow(/larger than 512 MiB/);
    expect(await at(ws, "id-1", "/data/assets")).toEqual([ICON]);
    expect(ws.canUndo("id-1")).toBe(false);
  });

  test("a failed binary write leaves the card unchanged", async () => {
    const store = new FlakyStore();
    const { ws } = await setup(store);
    store.failing = true;
    await expect(ws.addAsset("id-1", { name: "a.png", bytes: bytes(1), type: "icon" })).rejects.toThrow(/quota/);
    expect(await at(ws, "id-1", "/data/assets")).toEqual([ICON]);
    expect(ws.canUndo("id-1")).toBe(false);
  });

  test("lorebooks have no assets; a read-only workspace refuses", async () => {
    const { ws } = await setup();
    await expect(ws.addAsset("id-3", { name: "a.png", bytes: bytes(1), type: "icon" })).rejects.toThrow(/lorebook/);
    const store = new FlakyStore();
    const second = await setup(store);
    store.readOnly = true;
    await expect(second.ws.addAsset("id-1", { name: "a.png", bytes: bytes(1), type: "icon" })).rejects.toThrow(ReadOnlyWorkspaceError);
    await expect(second.ws.removeAsset("id-1", 0)).rejects.toThrow(ReadOnlyWorkspaceError);
    await expect(second.ws.replaceAssetFile("id-1", 0, makePng())).rejects.toThrow(ReadOnlyWorkspaceError);
  });
});

describe("removeAsset and exports", () => {
  test("the binary stays; exports leave it out and the preview lists it as a loss; undo brings it all back", async () => {
    const { ws, store } = await setup();
    await ws.addAsset("id-1", { name: "smile.png", bytes: bytes(1), type: "emotion" });
    const uri = "embeded://assets/emotion/images/smile.png";
    expect(await charxNames(ws, "id-1")).toContain("assets/emotion/images/smile.png");
    await ws.removeAsset("id-1", 1);
    expect(await at(ws, "id-1", "/data/assets")).toEqual([ICON]);
    expect((await store.getBinaries("id-1")).assets.get(uri)).toEqual(bytes(1));
    expect(await charxNames(ws, "id-1")).not.toContain("assets/emotion/images/smile.png");
    const preview = (await ws.previewExport("id-1", { format: "charx", target: "v4" })).filter((c) => c.step === "write.released");
    expect(preview.map((c) => [c.step, c.kind, c.path])).toEqual([["write.released", "loss", uri]]);
    await ws.undo("id-1");
    expect((await ws.previewExport("id-1", { format: "charx", target: "v4" })).filter((c) => c.step === "write.released")).toEqual([]);
    expect(await charxNames(ws, "id-1")).toContain("assets/emotion/images/smile.png");
  });

  test("a JSON export of a removed asset's card does not carry the file", async () => {
    const { ws } = await setup();
    await ws.addAsset("id-1", { name: "smile.png", bytes: bytes(1), type: "emotion" });
    await ws.removeAsset("id-1", 1);
    const { files } = await ws.exportCards(["id-1"], { format: "json", target: "v4", provenance: false });
    expect(new TextDecoder().decode(files[0]!.bytes)).not.toContain("smile");
  });

  test("a file the original archive held without an asset is still carried (only the Assets tab's files are let go)", async () => {
    let n = 0;
    const ws = await Workspace.open({ store: new MemoryStore(), uuid: () => `id-${++n}` });
    const charx = zipSync({ "card.json": strToU8(JSON.stringify(v3Card({ assets: [ICON] }))), "x_meta/notes.json": strToU8("{}") });
    await ws.importFiles([{ name: "k.charx", bytes: charx }]);
    await ws.addAsset("id-1", { name: "a.png", bytes: bytes(1), type: "other" });
    await ws.removeAsset("id-1", 1);
    const names = await charxNames(ws, "id-1");
    expect(names).toContain("x_meta/notes.json");
    expect(names).not.toContain("assets/other/images/a.png");
  });
});

describe("replaceAssetFile", () => {
  test("an embedded asset gets a new file under a new key; the old one stays for undo and is let go on export", async () => {
    const { ws, store } = await setup();
    await ws.addAsset("id-1", { name: "smile.png", bytes: bytes(1), type: "emotion" });
    await ws.replaceAssetFile("id-1", 1, bytes(2));
    const first = "embeded://assets/emotion/images/smile.png";
    const second = "embeded://assets/emotion/images/smile-2.png";
    expect(await at(ws, "id-1", "/data/assets/1/uri")).toBe(second);
    const all = (await store.getBinaries("id-1")).assets;
    expect([all.get(first), all.get(second)]).toEqual([bytes(1), bytes(2)]);
    expect(released(await ws.previewExport("id-1", { format: "json", target: "v4" }))).toEqual([first]);
    await ws.undo("id-1");
    expect(await at(ws, "id-1", "/data/assets/1/uri")).toBe(first);
    expect(released(await ws.previewExport("id-1", { format: "json", target: "v4" }))).toEqual([second]);
  });

  test("the picture icon (ccdefault:) replaces the picture: thumbnails reload, undo and redo swap it back", async () => {
    const { ws, store } = await setup();
    const old = (await store.getImage("id-2"))!;
    const rev = async () => (await ws.summaries()).find((s) => s.id === "id-2")!.imageRev ?? 0;
    const r0 = await rev();
    const fresh = makePng([cardChunk("tEXt-free", { x: 1 })]);
    await ws.replaceAssetFile("id-2", 0, fresh);
    expect(await store.getImage("id-2")).toEqual(fresh);
    expect(await at(ws, "id-2", "/data/assets/0")).toEqual(ICON);
    expect(await rev()).toBe(r0 + 1);
    await ws.undo("id-2");
    expect(await store.getImage("id-2")).toEqual(old);
    expect(await rev()).toBe(r0 + 2);
    await ws.redo("id-2");
    expect(await store.getImage("id-2")).toEqual(fresh);
    expect(await rev()).toBe(r0 + 3);
  });

  test("a card with no picture gets one; undo takes it away again", async () => {
    const { ws, store } = await setup();
    const has = async () => (await ws.summaries()).find((s) => s.id === "id-1")!.hasImage;
    expect(await has()).toBe(false);
    await ws.replaceAssetFile("id-1", 0, makePng());
    expect(await has()).toBe(true);
    await ws.undo("id-1");
    expect(await store.getImage("id-1")).toBeUndefined();
    expect(await has()).toBe(false);
  });

  test("the picture must be a PNG; a missing asset is an error", async () => {
    const { ws } = await setup();
    await expect(ws.replaceAssetFile("id-2", 0, bytes(0xff, 0xd8, 0xff))).rejects.toThrow(/must be a PNG/);
    await expect(ws.replaceAssetFile("id-2", 5, makePng())).rejects.toThrow(/no asset 6/);
    expect(ws.canUndo("id-2")).toBe(false);
  });

  test("a failed picture write on undo leaves the step undoable", async () => {
    const store = new FlakyStore();
    const { ws } = await setup(store);
    await ws.replaceAssetFile("id-2", 0, makePng());
    store.failing = true;
    await expect(ws.undo("id-2")).rejects.toThrow(/quota/);
    expect(ws.canUndo("id-2")).toBe(true);
    store.failing = false;
    expect(await ws.undo("id-2")).toBe(true);
  });
});

describe("fix round 1", () => {
  test("two concurrent adds of the same name get two keys and keep both files", async () => {
    const { ws, store } = await setup();
    await Promise.all([
      ws.addAsset("id-1", { name: "smile.png", bytes: bytes(1), type: "emotion" }),
      ws.addAsset("id-1", { name: "smile.png", bytes: bytes(2), type: "emotion" }),
    ]);
    const uris = ((await at(ws, "id-1", "/data/assets")) as JsonObject[]).map((a) => a.uri);
    expect(new Set(uris).size).toBe(3);
    const files = (await store.getBinaries("id-1")).assets;
    expect(uris.slice(1).map((u) => files.get(u as string)![0]).sort()).toEqual([1, 2]);
    await ws.undo("id-1");
    await ws.undo("id-1");
    expect([...(await store.getBinaries("id-1")).assets.values()].map((b) => b[0]).sort()).toEqual([1, 2]);
  });

  test("a crash after the binary write leaves an orphan the export lets go of", async () => {
    const store = new MemoryStore();
    let n = 0;
    const ws = await Workspace.open({ store, uuid: () => `id-${++n}`, autosaveMs: 100000 });
    await ws.importFiles([jsonFile("k.json", v3Card({ assets: [ICON] }))]);
    await ws.addAsset("id-1", { name: "secret.png", bytes: bytes(9), type: "emotion" });
    const again = await Workspace.open({ store, uuid: () => "x" });
    expect(await charxNames(again, "id-1")).not.toContain("assets/emotion/images/secret.png");
    const preview = await again.previewExport("id-1", { format: "charx", target: "v4" });
    expect(preview.filter((c) => c.step === "write.released").map((c) => c.path)).toEqual(["embeded://assets/emotion/images/secret.png"]);
  });

  test("writes held back by the lock refuse the operations and write nothing", async () => {
    const { ws, store } = await setup();
    ws.pauseWrites();
    await expect(ws.addAsset("id-1", { name: "a.png", bytes: bytes(1), type: "icon" })).rejects.toThrow(/Writes are paused/);
    await expect(ws.replaceAssetFile("id-2", 0, makePng())).rejects.toThrow(/Writes are paused/);
    expect([...(await store.getBinaries("id-1")).assets.keys()]).toEqual([]);
    expect(await at(ws, "id-1", "/data/assets")).toEqual([ICON]);
  });

  test("removing an asset whose file never existed records no loss", async () => {
    const { ws } = await setup();
    await ws.edit("id-1", [{ op: "add", path: "/data/assets/-", value: { type: "emotion", uri: "embeded://assets/emotion/images/ghost.png", name: "g", ext: "png" } }], "x");
    await ws.removeAsset("id-1", 1);
    expect((await ws.previewExport("id-1", { format: "json", target: "v4" })).filter((c) => c.step === "write.released")).toEqual([]);
  });

  test("a file that doesn't match the extension is taken with an info change", async () => {
    const { ws } = await setup();
    await ws.addAsset("id-1", { name: "a.png", bytes: makePng(), type: "emotion" });
    const changes = await ws.replaceAssetFile("id-1", 1, bytes(0xff, 0xd8, 0xff));
    expect(changes.map((c) => [c.kind, c.step])).toEqual([["info", "asset.content"]]);
  });

  test("picture history is bounded: past the budget the oldest steps can't be undone", async () => {
    const { History, HISTORY_BYTES } = await import("../src/history.ts");
    const h = new History();
    const MiB = 1024 * 1024;
    const pic = (): Uint8Array => new Uint8Array(20 * MiB);
    for (let i = 0; i < 5; i++) h.push({ ops: [], inverse: [], label: `p${i}`, decisions: [], image: { before: undefined, after: pic() } });
    expect(h.size).toBe(3); // 3 x 20 MiB fits in 64 MiB, a fourth doesn't
    h.push({ ops: [], inverse: [], label: "huge", decisions: [], image: { before: undefined, after: new Uint8Array(HISTORY_BYTES + 5) } });
    expect(h.size).toBe(1); // the newest always stays
  });

  test("a picture shared by two steps (one's after is the next one's before) is counted once", async () => {
    const { History } = await import("../src/history.ts");
    const MiB = 1024 * 1024;
    const h = new History();
    let before: Uint8Array | undefined;
    for (let i = 0; i < 4; i++) {
      const after = new Uint8Array(4 * MiB);
      h.push({ ops: [], inverse: [], label: `r${i}`, decisions: [], image: { before, after } });
      before = after;
    }
    expect(h.size).toBe(4); // 4 buffers of 4 MiB = 16 MiB, not 28
    expect(h.bytes).toBeLessThan(17 * MiB);
    for (let i = 4; i < 40; i++) {
      const after = new Uint8Array(4 * MiB);
      h.push({ ops: [], inverse: [], label: `r${i}`, decisions: [], image: { before, after } });
      before = after;
    }
    expect(h.size).toBeLessThanOrEqual(16); // past 64 MiB the oldest go
    expect(h.size).toBeGreaterThan(10);
  });
});

describe("fix round 2", () => {
  test("undo during an in-flight picture replace waits for it; the pictures restored are the right ones", async () => {
    const { ws, store } = await setup();
    const old = (await store.getImage("id-2"))!;
    const a = makePng([cardChunk("tEXt-free", { x: 1 })]);
    const b = makePng([cardChunk("tEXt-free", { x: 2 })]);
    await ws.replaceAssetFile("id-2", 0, a);
    const second = ws.replaceAssetFile("id-2", 0, b);
    const undone = ws.undo("id-2");
    await second;
    expect(await undone).toBe(true);
    expect(await store.getImage("id-2")).toEqual(a);
    await ws.undo("id-2");
    expect(await store.getImage("id-2")).toEqual(old);
    await ws.redo("id-2");
    await ws.redo("id-2");
    expect(await store.getImage("id-2")).toEqual(b);
  });

  test("a refused write releases the reserved name for the next add", async () => {
    const { ws } = await setup();
    ws.pauseWrites();
    await expect(ws.addAsset("id-1", { name: "a.png", bytes: bytes(1), type: "icon" })).rejects.toThrow(/Writes are paused/);
    ws.resumeWrites();
    await ws.addAsset("id-1", { name: "a.png", bytes: bytes(1), type: "icon" });
    expect(await at(ws, "id-1", "/data/assets/1/uri")).toBe("embeded://assets/icon/images/a.png");
  });
});
