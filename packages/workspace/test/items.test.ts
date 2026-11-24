import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { ReadError, type JsonObject } from "@ccedit/core";
import { Workspace } from "../src/workspace.ts";
import { MemoryStore } from "../src/memory-store.ts";
import { IdbStore } from "../src/idb-store.ts";
import type { Store } from "../src/store.ts";

// Phase 7 §2.4: one file, several items. The Voxta package holds two characters and two books (Task 3's fixture).
const fixture = (path: string) => ({ name: path.slice(path.lastIndexOf("/") + 1), bytes: new Uint8Array(readFileSync(new URL(`../../../fixtures/apps/${path}`, import.meta.url))) });
const PACKAGE = fixture("voxta/harbour.voxpkg");
const AGNAI = fixture("agnai/character-wpp.json");
const MIRA = { id: "6b1d2f3e-0000-4000-8000-000000000002", label: "Mira" };
const TOMAS = { id: "7c2e3a4f-0000-4000-8000-000000000003", label: "Tomas" };
const SALTMARSH = { id: "8d3f4b5a-0000-4000-8000-000000000004", label: "Saltmarsh" };
const MEMORIES = { id: "9e4a5c6b-0000-4000-8000-000000000005", label: "Mira's memories" };
const nameOf = (card: JsonObject | undefined): unknown => (card?.data as JsonObject | undefined)?.name;

async function setup(store: Store = new MemoryStore()) {
  let n = 0;
  return Workspace.open({ store, uuid: () => `id-${++n}`, now: () => "2026-11-23T12:00:00.000Z", autosaveMs: 0 });
}

describe("importFiles with a multi-item file", () => {
  test("each item is its own record, named after its item; the original is the whole file plus the item", async () => {
    const ws = await setup();
    const result = await ws.importFiles([PACKAGE]);
    expect(result).toEqual({ imported: ["id-1", "id-2", "id-3", "id-4"], duplicates: [], failed: [] });
    const expected = [[MIRA, "card"], [TOMAS, "card"], [SALTMARSH, "lorebook"], [MEMORIES, "lorebook"]] as const;
    for (const [n, [item, kind]] of expected.entries()) {
      const id = `id-${n + 1}`;
      const record = await ws.card(id);
      expect(record?.kind).toBe(kind);
      expect(record?.summary).toMatchObject({ name: item.label, item: { ...item, fileName: "harbour.voxpkg" } });
      expect(nameOf(record?.card)).toBe(item.label);
      const original = await ws.original(id);
      expect(original).toMatchObject({ fileName: "harbour.voxpkg", item, container: "charx", form: kind === "card" ? "voxta-character" : "voxta-book" });
      expect(original!.bytes).toEqual(PACKAGE.bytes);
      expect(await ws.downloadOriginal(id)).toEqual({ name: "harbour.voxpkg", bytes: PACKAGE.bytes });
    }
    expect((await ws.summaries()).map((s) => s.name)).toEqual(["Mira", "Mira's memories", "Saltmarsh", "Tomas"]);
  });

  test("a single-item file has no item, as before", async () => {
    const ws = await setup();
    await ws.importFiles([AGNAI]);
    const record = await ws.card("id-1");
    expect(record?.summary.item).toBeUndefined();
    expect(Object.hasOwn((await ws.original("id-1"))!, "item")).toBe(false);
  });

  test("re-upgrade and reset pick the record's own item out of the file again", async () => {
    const ws = await setup();
    await ws.importFiles([PACKAGE]);
    for (const id of ["id-1", "id-2", "id-3", "id-4"]) expect(await ws.reupgrade(id)).toEqual([]);
    await ws.edit("id-2", [{ op: "replace", path: "/data/name", value: "Tom" }], "Rename");
    expect((await ws.reupgrade("id-2")).map((e) => [e.path, e.before, e.after])).toEqual([["/data/name", "Tom", "Tomas"]]);
    await ws.reset("id-2");
    expect(nameOf((await ws.card("id-2"))?.card)).toBe("Tomas");
    expect((await ws.card("id-2"))?.summary.item).toEqual({ ...TOMAS, fileName: "harbour.voxpkg" });
  });

  test("an original whose item the file no longer gives can't be re-upgraded", async () => {
    const store = new MemoryStore();
    const ws = await setup(store);
    await ws.importFiles([PACKAGE]);
    const original = (await store.getOriginal("id-2"))!;
    await store.putCard({ record: { ...(await store.getRecord("id-2"))!, id: "gone" }, original: { ...original, item: { id: "missing", label: "Nobody" } }, binaries: await store.getBinaries("id-2") });
    const again = await setup(store);
    await expect(again.reupgrade("gone")).rejects.toThrow(ReadError);
    await expect(again.reupgrade("gone")).rejects.toThrow("harbour.voxpkg no longer holds the item Nobody (missing).");
  });
});

describe("duplicates are the file's sha256 plus the item id", () => {
  for (const [name, make] of [["memory", () => new MemoryStore()], ["IndexedDB", async () => IdbStore.open({ name: `items-${Math.random()}` })]] as const) {
    test(`${name}: importing the file again finds every item; a removed item comes back alone`, async () => {
      const ws = await setup(await make());
      await ws.importFiles([PACKAGE]);
      expect(await ws.importFiles([PACKAGE])).toEqual({
        imported: [],
        duplicates: [MIRA, TOMAS, SALTMARSH, MEMORIES].map((item, n) => ({ fileName: "harbour.voxpkg", existing: `id-${n + 1}`, item })),
        failed: [],
      });
      await ws.remove(["id-2"]);
      const result = await ws.importFiles([PACKAGE]);
      expect(result.imported).toEqual(["id-5"]);
      expect(result.duplicates.map((d) => d.existing)).toEqual(["id-1", "id-3", "id-4"]);
      expect((await ws.original("id-5"))?.item).toEqual(TOMAS);
      // A single-item file is a duplicate by its sha256 alone, as before.
      await ws.importFiles([AGNAI]);
      expect((await ws.importFiles([AGNAI])).duplicates).toEqual([{ fileName: "character-wpp.json", existing: "id-6" }]);
    });
  }
});

describe("backups keep the item", () => {
  test("backup and restore round-trip each item's original and list row", async () => {
    const ws = await setup();
    await ws.importFiles([PACKAGE]);
    const { bytes } = await ws.backup();
    const other = await setup();
    const result = await other.restore(bytes, async () => "replace");
    // The backup lists cards by name: Mira, Mira's memories, Saltmarsh, Tomas.
    expect(result.imported).toEqual(["id-1", "id-4", "id-3", "id-2"]);
    for (const id of result.imported) {
      expect(await other.original(id)).toEqual(await ws.original(id));
      expect((await other.card(id))?.summary.item).toEqual((await ws.card(id))?.summary.item);
    }
    expect(await other.reupgrade("id-3")).toEqual([]);
  });

  test("a backup whose original item isn't an id and a label fails that card only", async () => {
    const ws = await setup();
    await ws.importFiles([PACKAGE]);
    const files = unzipSync((await ws.backup()).bytes);
    const cardFile = JSON.parse(strFromU8(files["cards/id-2/card.json"]!));
    cardFile.original.item = { id: 7 };
    files["cards/id-2/card.json"] = strToU8(JSON.stringify(cardFile));
    const result = await (await setup()).restore(zipSync(files), async () => "replace");
    expect(result.imported).toEqual(["id-1", "id-4", "id-3"]);
    expect(result.failed).toEqual([{ fileName: "cards/id-2", reason: "card.json has an original item that isn't an id and a label." }]);
  });
});

describe("exports name each item", () => {
  test("<file base>.<item slug>.<target>.<ext>, the provenance naming the file and the item id", async () => {
    const ws = await setup();
    await ws.importFiles([PACKAGE]);
    const one = await ws.exportCards(["id-4"], { format: "json", target: "v4", provenance: true });
    expect(one.files.map((f) => f.name)).toEqual(["harbour.Mira-s-memories.v4.json"]);
    expect(JSON.parse(new TextDecoder().decode(one.files[0]!.bytes)).data.extensions.ccedit.source).toMatchObject({ fileName: "harbour.voxpkg", item: MEMORIES.id, form: "voxta-book" });
    const all = await ws.exportCards(["id-1", "id-2", "id-3", "id-4"], { format: "charx", target: "v4+v31", provenance: false });
    expect(Object.keys(unzipSync(all.files[0]!.bytes)).sort()).toEqual([
      "harbour.Mira-s-memories.v4.json", "harbour.Mira.v4+v31.charx", "harbour.Saltmarsh.v4.json", "harbour.Tomas.v4+v31.charx",
    ]);
  });
});
