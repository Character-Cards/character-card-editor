import { IdbStore, type IdbStoreOptions } from "./idb-store.ts";
import { MemoryStore } from "./memory-store.ts";
import type { Store } from "./store.ts";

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

/** Open a throwaway database and write one record; true if the browser lets the page keep data. */
async function probe(name: string): Promise<boolean> {
  const factory = globalThis.indexedDB as IDBFactory | undefined;
  if (!factory) return false;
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

/** The IndexedDB store when the probe (open a test database, one write) succeeds; otherwise a MemoryStore. */
export async function openStore(options: OpenStoreOptions = {}): Promise<Store> {
  const ms = options.timeoutMs ?? 5000;
  try {
    if (!(await within(probe(options.probeName ?? PROBE_DB), ms))) return new MemoryStore();
    const opening = IdbStore.open(options);
    const store = await within(opening, ms);
    if (!store) {
      // Too late: if the open succeeds after all, don't leave its connection open.
      opening.then((s) => s.close(), () => undefined);
      return new MemoryStore();
    }
    return store;
  } catch {
    return new MemoryStore();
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
