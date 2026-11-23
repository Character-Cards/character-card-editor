import { expect, test } from "vitest";
import { MemoryStore } from "../src/memory-store.ts";
import { storeContract } from "./store-contract.ts";

storeContract("MemoryStore", async () => new MemoryStore());

test("MemoryStore reports mode memory and no usage", async () => {
  const store = new MemoryStore();
  expect(store.mode).toBe("memory");
  expect(await store.usage()).toBeUndefined();
});
