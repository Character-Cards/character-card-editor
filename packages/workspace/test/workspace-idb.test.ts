import { expect, test } from "vitest";
import { pointer, type JsonObject } from "@ccedit/core";
import { Workspace } from "../src/workspace.ts";
import { IdbStore, SCHEMA_VERSION } from "../src/idb-store.ts";
import { openDB } from "idb";
import { cardChunk, makePng, v3Card } from "./fixtures.ts";

test("over IndexedDB: import, edit, flush, and a new session sees the edit", async () => {
  const name = "ccedit-ws-idb";
  const first = await IdbStore.open({ name });
  const ws = await Workspace.open({ store: first });
  expect(ws.mode).toBe("idb");
  const png = makePng([cardChunk("ccv3", v3Card())]);
  const { imported } = await ws.importFiles([{ name: "k.png", bytes: png }]);
  const id = imported[0]!;
  await ws.edit(id, [{ op: "replace", path: pointer("data", "name"), value: "Kay" }], "Rename");
  await ws.flush();
  first.close();

  const again = await Workspace.open({ store: await IdbStore.open({ name }) });
  expect(((await again.card(id))!.card.data as JsonObject).name).toBe("Kay");
  expect((await again.original(id))!.bytes).toEqual(png);
  expect((await again.binaries(id)).image).toBeInstanceOf(Uint8Array);
  expect((await again.summaries()).map((s) => s.name)).toEqual(["Kay"]);
});

test("a database from a newer version gives a read-only workspace", async () => {
  const name = "ccedit-ws-newer";
  const oldStore = await IdbStore.open({ name });
  const old = await Workspace.open({ store: oldStore });
  const { imported } = await old.importFiles([{ name: "k.png", bytes: makePng([cardChunk("ccv3", v3Card())]) }]);
  oldStore.close(); // an open connection would block the newer version's upgrade
  const newer = await openDB(name, SCHEMA_VERSION + 1, { upgrade(db) { db.createObjectStore("future"); } });
  newer.close();
  const ws = await Workspace.open({ store: await IdbStore.open({ name }) });
  expect(ws.readOnly).toBe(true);
  expect((await ws.card(imported[0]!))?.summary.name).toBe("Kaylee");
  await expect(ws.edit(imported[0]!, [{ op: "replace", path: "/data/name", value: "X" }], "Rename")).rejects.toThrow(/read-only/);
});

test("Workspace.open() without a store uses IndexedDB when the probe passes", async () => {
  const ws = await Workspace.open();
  expect(ws.mode).toBe("idb");
});

test("reset with a slow replaceCard: an edit made meanwhile never brings the pre-reset card back", async () => {
  const store = await IdbStore.open({ name: "ccedit-ws-reset-race" });
  const ws = await Workspace.open({ store, autosaveMs: 5 });
  const png = makePng([cardChunk("ccv3", v3Card())]);
  const id = (await ws.importFiles([{ name: "k.png", bytes: png }])).imported[0]!;
  await ws.edit(id, [{ op: "replace", path: pointer("data", "name"), value: "Before reset" }], "Rename");
  await ws.flush();
  const real = store.replaceCard.bind(store);
  store.replaceCard = async (...args) => {
    await new Promise((r) => setTimeout(r, 50));
    return real(...args);
  };
  const resetting = ws.reset(id);
  await new Promise((r) => setTimeout(r, 10));
  const editing = ws.edit(id, [{ op: "replace", path: pointer("data", "name"), value: "During reset" }], "Rename");
  await Promise.all([resetting, editing]);
  await ws.flush();
  const stored = ((await store.getRecord(id))!.card.data as JsonObject).name;
  expect(["Kaylee", "During reset"]).toContain(stored);
  expect(stored).not.toBe("Before reset");
});
