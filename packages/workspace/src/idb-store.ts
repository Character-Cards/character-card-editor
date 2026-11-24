import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction } from "idb";
import { CORE_VERSION, type Binaries } from "@ccedit/core";
import { binariesFrom, binaryEntries, IMAGE_KEY, type Store } from "./store.ts";
import type { CardId, CardRecord, CardSummary, OriginalRecord, StoredCard } from "./types.ts";

export const DB_NAME = "ccedit";
export const SCHEMA_VERSION = 1;

interface BinaryRow {
  cardId: CardId;
  key: string;
  bytes: Uint8Array;
}

interface MetaRow {
  version: number;
  converter: string;
}

/** Schema version 1 (spec §4.1). */
interface CceditV1 extends DBSchema {
  cards: { key: CardId; value: CardRecord };
  originals: { key: CardId; value: OriginalRecord; indexes: { bySha256: string } };
  binaries: { key: [CardId, string]; value: BinaryRow; indexes: { byCard: CardId } };
  meta: { key: string; value: MetaRow };
}

type WriteTx = IDBPTransaction<CceditV1, ("cards" | "originals" | "binaries")[], "readwrite">;
type UpgradeTx = IDBPTransaction<unknown, string[], "versionchange">;

/** Brings an open database from version `target - 1` to `target`, inside the upgrade transaction. Await only
 * requests of `tx` (any other await lets the transaction commit early). Throwing aborts the whole upgrade, so the
 * database stays at its old version with its old records. */
export type Migration = (db: IDBPDatabase<unknown>, tx: UpgradeTx) => Promise<void>;

const v1: Migration = async (db) => {
  db.createObjectStore("cards");
  const originals = db.createObjectStore("originals");
  originals.createIndex("bySha256", "sha256");
  const binaries = db.createObjectStore("binaries", { keyPath: ["cardId", "key"] });
  binaries.createIndex("byCard", "cardId");
  db.createObjectStore("meta");
};

/** Migrations by the version they produce. A later version adds `2: async (db, tx) => { …copyForward… }`. */
export const MIGRATIONS: Readonly<Record<number, Migration>> = { 1: v1 };

/**
 * Copy every record of store `from` into store `to` (created by the caller), changed by `transform`, and only
 * then clear `from`. Inside an upgrade transaction a failure at any record aborts the upgrade, so nothing is lost.
 */
export async function copyForward(tx: UpgradeTx, from: string, to: string, transform: (value: unknown, key: IDBValidKey) => unknown): Promise<void> {
  const source = tx.objectStore(from);
  const target = tx.objectStore(to);
  const keys = await source.getAllKeys();
  const values = await source.getAll();
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]!;
    const value = transform(values[i], key);
    if (target.keyPath === null) await target.put(value, key);
    else await target.put(value);
  }
  await source.clear();
}

/** A migration threw: the upgrade was aborted and the database is still at its old version with its old records. */
export class MigrationError extends Error {
  constructor(cause: unknown) {
    super(`The workspace database couldn't be upgraded to this version of the editor (it was left as it was): ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = "MigrationError";
  }
}

export class ReadOnlyStoreError extends Error {
  constructor() {
    super("This workspace was saved by a newer version of the editor, so it is open read-only here.");
    this.name = "ReadOnlyStoreError";
  }
}

export class StoreClosedError extends Error {
  constructor() {
    super("A newer version of the editor opened this workspace in another tab; reload to continue.");
    this.name = "StoreClosedError";
  }
}

export interface IdbStoreOptions {
  /** Database name; default "ccedit". */
  name?: string;
  /** Schema version to open; default SCHEMA_VERSION. */
  version?: number;
  /** Migrations table; default MIGRATIONS. */
  migrations?: Readonly<Record<number, Migration>>;
  /** Storage estimate; default navigator.storage.estimate when the browser has it. */
  estimate?: () => Promise<{ usage?: number; quota?: number }>;
}

async function openUpgraded(name: string, version: number, migrations: Readonly<Record<number, Migration>>, blocking: () => void): Promise<IDBPDatabase<CceditV1>> {
  let failure: unknown;
  try {
    return await openDB<CceditV1>(name, version, {
      blocking,
      upgrade(db, oldVersion, newVersion, tx) {
        const raw = db as unknown as IDBPDatabase<unknown>;
        const utx = tx as unknown as UpgradeTx;
        tx.done.catch(() => undefined); // an aborted upgrade rejects open(); this promise must not go unhandled
        const run = async (): Promise<void> => {
          for (let v = oldVersion + 1; v <= (newVersion ?? version); v++) {
            const migrate = migrations[v];
            if (!migrate) throw new Error(`No migration to schema version ${v}.`);
            await migrate(raw, utx);
          }
          await utx.objectStore("meta").put({ version: newVersion ?? version, converter: CORE_VERSION }, "schema");
        };
        run().catch((e: unknown) => {
          failure = e;
          try {
            tx.abort();
          } catch {
            /* already finished */
          }
        });
      },
    });
  } catch (e) {
    if (failure !== undefined) throw new MigrationError(failure);
    throw e;
  }
}

/** The IndexedDB Store: database "ccedit", schema version 1, stores cards / originals / binaries / meta (§4.1). */
export class IdbStore implements Store {
  readonly mode = "idb" as const;
  /** True when the database was written by a newer app version: reads work, every write rejects. */
  readonly readOnly: boolean;
  readonly #db: IDBPDatabase<CceditV1>;
  readonly #estimate: (() => Promise<{ usage?: number; quota?: number }>) | undefined;
  /** Set when another tab asked to upgrade the database: the connection is closed and every call rejects. */
  #closed = false;

  private constructor(db: IDBPDatabase<CceditV1>, readOnly: boolean, estimate: IdbStoreOptions["estimate"]) {
    this.#db = db;
    this.readOnly = readOnly;
    this.#estimate = estimate;
  }

  static async open(options: IdbStoreOptions = {}): Promise<IdbStore> {
    const name = options.name ?? DB_NAME;
    const nav = globalThis.navigator as Navigator | undefined;
    const estimate = options.estimate ?? (nav?.storage?.estimate ? () => nav.storage.estimate() : undefined);
    // A newer app version opening the database elsewhere (versionchange): let it upgrade by closing ours.
    const holder: { store?: IdbStore } = {};
    const blocking = (): void => {
      const store = holder.store;
      if (store) store.#shutDown();
    };
    try {
      const db = await openUpgraded(name, options.version ?? SCHEMA_VERSION, options.migrations ?? MIGRATIONS, blocking);
      return (holder.store = new IdbStore(db, false, estimate));
    } catch (e) {
      if (!(e instanceof Error && e.name === "VersionError")) throw e;
      // A newer app upgraded this database: open it as it is, without upgrading, and never write.
      const db = await openDB<CceditV1>(name, undefined, { blocking });
      return (holder.store = new IdbStore(db, true, estimate));
    }
  }

  /** True after another tab's upgrade made this store close its connection. */
  get closed(): boolean {
    return this.#closed;
  }

  #shutDown(): void {
    this.#closed = true;
    this.#db.close();
  }

  close(): void {
    this.#db.close();
  }

  #writable(): void {
    if (this.#closed) throw new StoreClosedError();
    if (this.readOnly) throw new ReadOnlyStoreError();
  }

  async listSummaries(): Promise<CardSummary[]> {
    return (await this.#db.getAll("cards")).map((r) => r.summary);
  }

  async getRecord(id: CardId): Promise<CardRecord | undefined> {
    return this.#db.get("cards", id);
  }

  async getOriginal(id: CardId): Promise<OriginalRecord | undefined> {
    return this.#db.get("originals", id);
  }

  async getBinaries(id: CardId): Promise<Binaries> {
    const rows = await this.#db.getAllFromIndex("binaries", "byCard", id);
    return binariesFrom(rows.map((r) => [r.key, r.bytes]));
  }

  async getImage(id: CardId): Promise<Uint8Array | undefined> {
    return (await this.#db.get("binaries", [id, IMAGE_KEY]))?.bytes;
  }

  async findBySha256(sha256: string, item?: string): Promise<CardId | undefined> {
    // Every original of the file, in id order; the one of the same item (or, without one, with none) answers.
    const index = this.#db.transaction("originals").store.index("bySha256");
    for (let cursor = await index.openCursor(sha256); cursor; cursor = await cursor.continue()) {
      if (cursor.value.item?.id === item) return cursor.primaryKey;
    }
    return undefined;
  }

  /** Run `body` in one readwrite transaction over cards, originals and binaries; if it throws, abort so none of it is kept. Await
   * every request inside `body` (a request left unawaited would reject unhandled when the transaction aborts). */
  async #write(body: (tx: WriteTx) => Promise<void>): Promise<void> {
    this.#writable();
    const tx = this.#db.transaction(["cards", "originals", "binaries"], "readwrite");
    const done = tx.done;
    done.catch(() => undefined);
    try {
      await body(tx);
    } catch (e) {
      try {
        tx.abort();
      } catch {
        /* already finished */
      }
      throw e;
    }
    await done;
  }

  async #replaceBinaries(tx: WriteTx, id: CardId, binaries: Binaries): Promise<void> {
    const store = tx.objectStore("binaries");
    for (const key of await store.index("byCard").getAllKeys(id)) await store.delete(key);
    for (const [key, bytes] of binaryEntries(binaries)) await store.put({ cardId: id, key, bytes });
  }

  async putCard(card: StoredCard): Promise<void> {
    const id = card.record.id;
    await this.#write(async (tx) => {
      await tx.objectStore("cards").put(card.record, id);
      if (card.original) await tx.objectStore("originals").put(card.original, id);
      else await tx.objectStore("originals").delete(id);
      await this.#replaceBinaries(tx, id, card.binaries);
    });
  }

  async putRecord(record: CardRecord): Promise<void> {
    await this.#write(async (tx) => {
      await tx.objectStore("cards").put(record, record.id);
    });
  }

  async replaceCard(record: CardRecord, binaries: Binaries): Promise<void> {
    await this.#write(async (tx) => {
      await tx.objectStore("cards").put(record, record.id);
      await this.#replaceBinaries(tx, record.id, binaries);
    });
  }

  async putBinary(id: CardId, key: string, bytes: Uint8Array | undefined): Promise<void> {
    await this.#write(async (tx) => {
      const store = tx.objectStore("binaries");
      if (bytes) await store.put({ cardId: id, key, bytes });
      else await store.delete([id, key]);
    });
  }

  async remove(ids: CardId[]): Promise<void> {
    await this.#write(async (tx) => {
      for (const id of ids) {
        await tx.objectStore("cards").delete(id);
        await tx.objectStore("originals").delete(id);
        const binaries = tx.objectStore("binaries");
        for (const key of await binaries.index("byCard").getAllKeys(id)) await binaries.delete(key);
      }
    });
  }

  async usage(): Promise<{ used: number; quota: number } | undefined> {
    if (!this.#estimate) return undefined;
    try {
      const e = await this.#estimate();
      return e.usage === undefined || e.quota === undefined ? undefined : { used: e.usage, quota: e.quota };
    } catch {
      return undefined;
    }
  }
}
