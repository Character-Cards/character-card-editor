// Every workspace test runs with an in-memory IndexedDB (globalThis.indexedDB and friends).
// A test that needs IndexedDB to be missing stubs it: vi.stubGlobal("indexedDB", undefined).
import "fake-indexeddb/auto";
