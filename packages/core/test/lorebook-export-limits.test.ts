// Phase 18 Task 5 (parked from Task 3): the standalone lorebook export (v4AsV3 of kind "lorebook", which the reference
// export doesn't cover) holds the reference's entry limit and counts its changes, so its memory stays bounded. Extras
// on never refuses what extras off accepts.
import { describe, expect, test } from "vitest";
import { v4AsV3 } from "../src/down/down.ts";
import { WriteError } from "../src/errors.ts";
import { MAX_LOREBOOK_ENTRIES, TOO_MANY_ENTRIES } from "../src/container/safe.ts";
import { TOO_MANY_CHANGES } from "../src/recorder.ts";
import type { JsonObject } from "../src/json.ts";

const entry = (i: number): JsonObject => ({ keys: [`k${i}`], content: "c", enabled: true, insertion_order: i, use_regex: false, extensions: {} });
const book = (entries: JsonObject[]): JsonObject => ({ spec: "lorebook_v4", data: { name: "B", extensions: {}, entries } });
const refusal = (f: () => unknown): string => {
  try {
    f();
  } catch (e) {
    return e instanceof WriteError ? `${e.code}: ${e.message}` : `other: ${String(e)}`;
  }
  return "none";
};

describe("the standalone lorebook export's entry limit", () => {
  test("50,000 entries are exported; 50,001 are refused with the reference's text, in under 1 s", () => {
    const list = Array.from({ length: MAX_LOREBOOK_ENTRIES }, (_, i) => entry(i));
    expect(refusal(() => v4AsV3(book(list), "lorebook"))).toBe("none");
    list.push(entry(MAX_LOREBOOK_ENTRIES));
    const start = performance.now();
    for (const extras of [true, false]) {
      expect(refusal(() => v4AsV3(book(list), "lorebook", { extras }))).toBe(`too-large: The lorebook can't be exported to V3: ${TOO_MANY_ENTRIES}.`);
    }
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

describe("the standalone lorebook export counts its changes", () => {
  // Each translation's fingerprint is one change at a pointer of its tag: 1,700 tags of 20,000 characters are 34 million
  // characters of change paths, past the 32 million the change counter allows (twice the spec budget's 16 million);
  // 1,500 of them, 30 million, are within it.
  const translations = (n: number, length: number): JsonObject => {
    const out: JsonObject = {};
    for (let i = 0; i < n; i++) out[`${String(i).padStart(6, "0")}${"x".repeat(length - 6)}`] = { content: "t", base_hash: "h" };
    return out;
  };
  const withTranslations = (n: number, length: number): JsonObject => book([{ ...entry(0), localizations: translations(n, length) }]);
  test("past the budget it is refused with the reference's text, extras on and off", () => {
    for (const extras of [true, false]) {
      expect(refusal(() => v4AsV3(withTranslations(1700, 20_000), "lorebook", { extras }))).toBe(`too-large: The lorebook can't be exported to V3: ${TOO_MANY_CHANGES}.`);
      expect(refusal(() => v4AsV3(withTranslations(1500, 20_000), "lorebook", { extras }))).toBe("none");
    }
  });
  test("within it, extras on and off give the same changes", () => {
    const on = v4AsV3(withTranslations(100, 20_000), "lorebook", { extras: true });
    const off = v4AsV3(withTranslations(100, 20_000), "lorebook", { extras: false });
    expect(on.changes).toHaveLength(100);
    expect(off.changes.map((c) => c.path)).toEqual(on.changes.map((c) => c.path));
  });
});
