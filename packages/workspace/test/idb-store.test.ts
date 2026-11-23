import { describe, expect, test } from "vitest";
import { openDB } from "idb";
import { CORE_VERSION } from "@ccedit/core";
import { IdbStore, MIGRATIONS, ReadOnlyStoreError, SCHEMA_VERSION, StoreClosedError, copyForward, type Migration } from "../src/idb-store.ts";
import { storeContract } from "./store-contract.ts";
import { storedCard } from "./fixtures.ts";

let n = 0;
const fresh = (): string => `ccedit-test-${++n}`;

storeContract("IdbStore", () => IdbStore.open({ name: fresh() }));

describe("IdbStore", () => {
  test("schema v1 layout (spec §4.1)", async () => {
    const name = fresh();
    const store = await IdbStore.open({ name });
    expect(store.mode).toBe("idb");
    expect(store.readOnly).toBe(false);
    store.close();
    const db = await openDB(name);
    expect(db.version).toBe(1);
    expect([...db.objectStoreNames].sort()).toEqual(["binaries", "cards", "meta", "originals"]);
    const tx = db.transaction(["binaries", "originals"]);
    expect(tx.objectStore("binaries").keyPath).toEqual(["cardId", "key"]);
    expect([...tx.objectStore("binaries").indexNames]).toEqual(["byCard"]);
    expect([...tx.objectStore("originals").indexNames]).toEqual(["bySha256"]);
    expect(await db.get("meta", "schema")).toEqual({ version: 1, converter: CORE_VERSION });
    db.close();
  });

  test("data survives closing and reopening", async () => {
    const name = fresh();
    const store = await IdbStore.open({ name });
    await store.putCard(storedCard("a", { image: true }));
    store.close();
    const again = await IdbStore.open({ name });
    expect((await again.getRecord("a"))?.id).toBe("a");
    expect((await again.getBinaries("a")).image).toBeInstanceOf(Uint8Array);
    again.close();
  });

  test("usage() reads the injected estimate", async () => {
    const store = await IdbStore.open({ name: fresh(), estimate: async () => ({ usage: 10, quota: 100 }) });
    expect(await store.usage()).toEqual({ used: 10, quota: 100 });
    const none = await IdbStore.open({ name: fresh(), estimate: async () => ({}) });
    expect(await none.usage()).toBeUndefined();
  });

  test("a migration copies forward and deletes the old records only after the copy", async () => {
    const name = fresh();
    const v1 = await IdbStore.open({ name });
    await v1.putCard(storedCard("a"));
    await v1.putCard(storedCard("b"));
    v1.close();
    const toV2: Migration = async (db, tx) => {
      db.createObjectStore("cards2");
      await copyForward(tx, "cards", "cards2", (value) => ({ ...(value as object), migrated: true }));
    };
    const v2 = await IdbStore.open({ name, version: 2, migrations: { ...MIGRATIONS, 2: toV2 } });
    v2.close();
    const db = await openDB(name);
    expect(db.version).toBe(2);
    expect(await db.count("cards")).toBe(0);
    expect((await db.getAll("cards2")).map((r: { id: string; migrated: boolean }) => [r.id, r.migrated])).toEqual([["a", true], ["b", true]]);
    expect(await db.get("meta", "schema")).toEqual({ version: 2, converter: CORE_VERSION });
    db.close();
  });

  test("a failing migration leaves the database at its old version with all its records", async () => {
    const name = fresh();
    const v1 = await IdbStore.open({ name });
    await v1.putCard(storedCard("a"));
    await v1.putCard(storedCard("b"));
    v1.close();
    let seen = 0;
    const broken: Migration = async (db, tx) => {
      db.createObjectStore("cards2");
      await copyForward(tx, "cards", "cards2", (value) => {
        if (++seen === 2) throw new Error("bad record");
        return value;
      });
    };
    await expect(IdbStore.open({ name, version: 2, migrations: { ...MIGRATIONS, 2: broken } })).rejects.toThrow("bad record");
    const db = await openDB(name);
    expect(db.version).toBe(1);
    expect([...db.objectStoreNames]).not.toContain("cards2");
    expect(await db.count("cards")).toBe(2);
    db.close();
  });

  test("another tab upgrading the database closes this store; its next write rejects clearly", async () => {
    const name = fresh();
    const store = await IdbStore.open({ name });
    await store.putCard(storedCard("a"));
    const newer = await openDB(name, SCHEMA_VERSION + 1, { upgrade(db) { db.createObjectStore("future"); } });
    expect(newer.version).toBe(SCHEMA_VERSION + 1);
    expect(store.closed).toBe(true);
    await expect(store.putRecord(storedCard("a").record)).rejects.toBeInstanceOf(StoreClosedError);
    await expect(store.putRecord(storedCard("a").record)).rejects.toThrow("A newer version of the editor opened this workspace in another tab; reload to continue.");
    expect((await newer.get("cards", "a"))?.id).toBe("a");
    newer.close();
  });

  test("a database from a newer version opens read-only", async () => {
    const name = fresh();
    const v1 = await IdbStore.open({ name });
    await v1.putCard(storedCard("a"));
    v1.close();
    const newer = await openDB(name, SCHEMA_VERSION + 1, { upgrade(db) { db.createObjectStore("future"); } });
    newer.close();
    const store = await IdbStore.open({ name });
    expect(store.readOnly).toBe(true);
    expect((await store.getRecord("a"))?.id).toBe("a");
    await expect(store.putRecord(storedCard("a").record)).rejects.toBeInstanceOf(ReadOnlyStoreError);
    await expect(store.putCard(storedCard("c"))).rejects.toBeInstanceOf(ReadOnlyStoreError);
    await expect(store.remove(["a"])).rejects.toBeInstanceOf(ReadOnlyStoreError);
    expect((await store.getRecord("a"))?.id).toBe("a");
    store.close();
  });
});
