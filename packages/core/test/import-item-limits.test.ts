// Phase 18 final review M1: every import that carries lorebook entries is held to the 50,000-entry limit with the
// reference's text, as World Info is, before the first step builds anything for an entry (the reference reads none of
// these forms). An Agnai text-generation card carries no entries.
import { describe, expect, test } from "vitest";
import { liftJson, ReadError, type Json, type JsonObject } from "../src/index.ts";
import { detect } from "../src/detect.ts";
import { MAX_LOREBOOK_ENTRIES } from "../src/container/safe.ts";
import { setVoxtaContext } from "../src/container/voxpkg.ts";
import { aiccDoc } from "./helpers/aicc-docs.ts";

const REF_ENTRIES = "more than 50000 lorebook entries";
const list = (n: number): Json[] => new Array<Json>(n).fill({});
const over = MAX_LOREBOOK_ENTRIES + 1;

function refusal(run: () => unknown): { error: ReadError; ms: number } {
  const start = performance.now();
  try {
    run();
  } catch (e) {
    if (e instanceof ReadError) return { error: e, ms: performance.now() - start };
    throw e;
  }
  throw new Error("expected a ReadError");
}

const voxtaCharacter = (books: number[]): JsonObject => {
  const json: JsonObject = { $type: "character", Name: "V", MemoryBooks: books.map((_, i) => `b${i}`) };
  setVoxtaContext(json, { books: books.map((n, i) => ({ $type: "book", Name: `b${i}`, Items: list(n) })), bookIds: books.map((_, i) => `b${i}`) });
  return json;
};

const cases: [string, string, () => JsonObject, () => JsonObject][] = [
  ["a RisuAI lorebook", "risu-lorebook", () => ({ type: "risu", data: list(over) }), () => ({ type: "risu", data: list(MAX_LOREBOOK_ENTRIES) })],
  ["a RisuAI module", "risu-module", () => ({ type: "risuModule", name: "m", lorebook: list(over) }), () => ({ type: "risuModule", name: "m", lorebook: list(MAX_LOREBOOK_ENTRIES) })],
  ["a wrapped RisuAI module", "risu-module", () => ({ type: "risuModule", module: { name: "m", lorebook: list(over) } }),
    () => ({ type: "risuModule", module: { name: "m", lorebook: list(MAX_LOREBOOK_ENTRIES) } })],
  ["a Voxta memory book", "voxta-book", () => ({ $type: "book", Name: "b", Items: list(over) }), () => ({ $type: "book", Name: "b", Items: list(MAX_LOREBOOK_ENTRIES) })],
  ["a Voxta character's linked books, merged", "voxta-character", () => voxtaCharacter([30_000, 20_001]), () => voxtaCharacter([30_000, 20_000])],
  ["an AICC card's worldbook", "aicc-card", () => aiccDoc({ world: { worldbook_name: "w", worldbook_entries: list(over) } }),
    () => aiccDoc({ world: { worldbook_name: "w", worldbook_entries: list(MAX_LOREBOOK_ENTRIES) } })],
  ["an AICC card's embedded original", "aicc-card",
    () => aiccDoc({}, { imported_from: { original: { spec: "chara_card_v3", spec_version: "3.0", data: { name: "O", character_book: { entries: list(over) } } } } }),
    () => aiccDoc({}, { imported_from: { original: { spec: "chara_card_v3", spec_version: "3.0", data: { name: "O", character_book: { entries: list(MAX_LOREBOOK_ENTRIES) } } } } })],
];

describe("the other imports' entry limit", () => {
  for (const [name, form, make, atLimit] of cases) {
    test(`${name}: refused past 50,000 entries with the reference's text, in under a second, extras on or off`, { timeout: 60_000 }, () => {
      expect(detect(make()).form).toBe(form);
      for (const extras of [false, true]) {
        const { error, ms } = refusal(() => liftJson(make(), { extras }));
        expect(error.code).toBe("too-large");
        expect(error.message).toBe(REF_ENTRIES);
        expect(ms).toBeLessThan(1000);
      }
      expect(() => liftJson(atLimit(), { extras: false })).not.toThrow();
    });
  }
  test("the limit comes before the numbers that aren't finite", () => {
    const { error } = refusal(() => liftJson({ type: "risu", data: list(over), bad: new Array<Json>(1001).fill(Number.NaN) }));
    expect(error.message).toBe(REF_ENTRIES);
  });
  test("an Agnai text-generation card carries no entries, so nothing is counted", () => {
    const textgen = { char_name: "T", char_persona: "p", char_greeting: "hi", world_scenario: "", example_dialogue: "", entries: list(over) };
    expect(detect(textgen).form).toBe("agnai-textgen");
    expect(() => liftJson(textgen)).not.toThrow();
  });
});
