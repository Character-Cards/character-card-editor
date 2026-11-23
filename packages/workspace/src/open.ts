import { IdbStore, MigrationError, type IdbStoreOptions } from "./idb-store.ts";
import { MemoryStore } from "./memory-store.ts";
import type { Store, StoreFallback } from "./store.ts";

export const PROBE_DB = "ccedit-probe";

/** `promise`, or undefined after `ms`. */
function within<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  return new Promise<T | undefined>((resolve, reject) => {
    const timer = globalThis.setTimeout(() => resolve(undefined), ms);
    promise.then(
      (v) => {
        globalThis.clearTimeout(timer);
        resolve(v);
      },
      (e: unknown) => {
        globalThis.clearTimeout(timer);
        reject(e);
      },
    );
  });
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Open a throwaway database and write one record; resolves when the browser lets the page keep data, rejects
 * with the browser's reason when it doesn't. */
async function probe(factory: IDBFactory, name: string): Promise<true> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = factory.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("probe");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB open failed"));
    request.onblocked = () => reject(new Error("IndexedDB open blocked"));
  });
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("probe", "readwrite");
      tx.objectStore("probe").put(Date.now(), "probe");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB write failed"));
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB write aborted"));
    });
  } finally {
    db.close();
  }
  return true;
}

export interface OpenStoreOptions extends IdbStoreOptions {
  /** Name of the probe database; default "ccedit-probe". */
  probeName?: string;
  /** Give up on IndexedDB after this long; default 5000 ms. */
  timeoutMs?: number;
}

/** A MemoryStore that says why IndexedDB isn't used. */
const fallBack = (fallback: StoreFallback): MemoryStore => new MemoryStore({ fallback });

/**
 * The IndexedDB store when the probe (open a test database, one write) succeeds; otherwise a MemoryStore whose
 * `fallback` says why: no IndexedDB at all, the probe failed (or didn't answer within timeoutMs), opening the
 * editor's database failed (or didn't answer), or upgrading it to this version's schema failed (the database is
 * left as it was).
 */
export async function openStore(options: OpenStoreOptions = {}): Promise<Store> {
  const ms = options.timeoutMs ?? 5000;
  const factory = globalThis.indexedDB as IDBFactory | undefined;
  if (!factory) return fallBack({ reason: "no-indexeddb", detail: "This browser offers no IndexedDB here." });
  try {
    if (!(await within(probe(factory, options.probeName ?? PROBE_DB), ms))) {
      return fallBack({ reason: "probe-failed", detail: `IndexedDB didn't answer a test write within ${ms} ms.` });
    }
  } catch (e) {
    return fallBack({ reason: "probe-failed", detail: message(e) });
  }
  const opening = IdbStore.open(options);
  try {
    const store = await within(opening, ms);
    if (!store) {
      // Too late: if the open succeeds after all, don't leave its connection open.
      opening.then((s) => s.close(), () => undefined);
      return fallBack({ reason: "open-failed", detail: `The editor's database didn't open within ${ms} ms.` });
    }
    return store;
  } catch (e) {
    if (e instanceof MigrationError) return fallBack({ reason: "migration-failed", detail: e.message });
    return fallBack({ reason: "open-failed", detail: message(e) });
  }
}

/**
 * Ask the browser to keep the data (navigator.storage.persist()). Resolves true / false with the answer, or
 * undefined when there is no API or no answer within `timeoutMs` (Firefox leaves the promise pending from file://).
 * Never rejects.
 */
export async function requestPersist(options: { timeoutMs?: number; storage?: Pick<StorageManager, "persist"> } = {}): Promise<boolean | undefined> {
  const nav = globalThis.navigator as Navigator | undefined;
  const storage = options.storage ?? nav?.storage;
  if (!storage || typeof storage.persist !== "function") return undefined;
  try {
    return await within(storage.persist(), options.timeoutMs ?? 2000);
  } catch {
    return undefined;
  }
}
