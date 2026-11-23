import { afterEach, describe, expect, test, vi } from "vitest";
import { openStore, requestPersist } from "../src/open.ts";

describe("openStore", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test("uses IndexedDB when the probe succeeds", async () => {
    const store = await openStore({ name: "ccedit-open-1" });
    expect(store.mode).toBe("idb");
  });

  test("falls back to memory without IndexedDB", async () => {
    vi.stubGlobal("indexedDB", undefined);
    const store = await openStore({ name: "ccedit-open-2" });
    expect(store.mode).toBe("memory");
  });

  test("falls back to memory when opening fails", async () => {
    vi.stubGlobal("indexedDB", { open: () => { throw new DOMException("denied", "SecurityError"); } });
    const store = await openStore({ name: "ccedit-open-3" });
    expect(store.mode).toBe("memory");
  });

  test("falls back to memory when IndexedDB never answers", async () => {
    vi.stubGlobal("indexedDB", { open: () => ({}) });
    const store = await openStore({ name: "ccedit-open-4", timeoutMs: 20 });
    expect(store.mode).toBe("memory");
  });
});

describe("requestPersist", () => {
  test("returns the browser's answer", async () => {
    expect(await requestPersist({ storage: { persist: async () => true } })).toBe(true);
    expect(await requestPersist({ storage: { persist: async () => false } })).toBe(false);
  });

  test("gives up on a promise that never settles (Firefox from file://)", async () => {
    const never = new Promise<boolean>(() => undefined);
    expect(await requestPersist({ storage: { persist: () => never }, timeoutMs: 20 })).toBeUndefined();
  });

  test("undefined without the API, never rejects", async () => {
    expect(await requestPersist({ storage: { persist: () => Promise.reject(new Error("no")) } })).toBeUndefined();
  });
});
