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
  // Phase 4: an edit while the card is being replaced is refused instead of landing on the old copy.
  const editing = ws.edit(id, [{ op: "replace", path: pointer("data", "name"), value: "During reset" }], "Rename").then(() => "applied", () => "refused");
  const [, edited] = await Promise.all([resetting, editing]);
  await ws.flush();
  const stored = ((await store.getRecord(id))!.card.data as JsonObject).name;
  expect(edited).toBe("refused");
  expect(stored).toBe("Kaylee");
});

test("reset: an edit after replaceCard's transaction began is refused, so no autosave of the old copy lands over the reset card", async () => {
  const store = await IdbStore.open({ name: "ccedit-ws-reset-race-2" });
  const ws = await Workspace.open({ store, autosaveMs: 60_000 });
  const png = makePng([cardChunk("ccv3", v3Card())]);
  const id = (await ws.importFiles([{ name: "k.png", bytes: png }])).imported[0]!;
  await ws.edit(id, [{ op: "replace", path: pointer("data", "description"), value: "Before reset" }], "Describe");
  await ws.flush();
  const real = store.replaceCard.bind(store);
  let began!: () => void;
  const begun = new Promise<void>((r) => (began = r));
  store.replaceCard = (...args) => {
    // IdbStore opens its transaction synchronously inside the call: once real() returns, it has begun.
    const writing = real(...args);
    began();
    return writing;
  };
  const resetting = ws.reset(id);
  await begun;
  // Typed during the reset's write: the old working copy is changed and its autosave is written right away.
  const edited = await ws.edit(id, [{ op: "replace", path: pointer("data", "name"), value: "During reset" }], "Rename").then(() => "applied", () => "refused");
  const saving = ws.flush();
  await Promise.all([resetting, saving]);
  await ws.flush();
  const stored = (await store.getRecord(id))!.card.data as JsonObject;
  expect(edited).toBe("refused");
  expect(stored.description).not.toBe("Before reset");
  expect(stored.description).toBe(((await ws.card(id))!.card.data as JsonObject).description);
  store.close();
});
