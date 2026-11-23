import { describe, expect, test } from "vitest";
import fc from "fast-check";
import { diff, takeDiff, type DiffEntry } from "../src/diff.ts";
import { deepEqual, type Json, type JsonObject } from "../src/json.ts";
import { applyPatch } from "../src/patch.ts";

/** Takes every entry in order, each computed against the document as changed so far. */
const takeAll = (a: JsonObject, entries: DiffEntry[]): JsonObject =>
  entries.reduce((doc, e) => applyPatch(doc, takeDiff(doc, e)), a);

const card = (data: JsonObject): JsonObject => ({ spec: "chara_card_v4", spec_version: "4.0", data });
const entry = (id: string | number, content: string, extra: JsonObject = {}): JsonObject => ({ id, keys: [], content, ...extra });

describe("diff", () => {
  test("equal documents have no differences", () => {
    const a = card({ name: "Ada", tags: ["x"] });
    expect(diff(a, structuredClone(a))).toEqual([]);
  });
  test("the deepest differing key or index", () => {
    const a = card({ name: "Ada", tags: ["x", "y"], extensions: { a: 1 } });
    const b = card({ name: "Bea", tags: ["x", "z", "w"], extensions: {}, nickname: "B" });
    expect(diff(a, b)).toEqual([
      { path: "/data/name", before: "Ada", after: "Bea" },
      { path: "/data/tags/1", before: "y", after: "z" },
      { path: "/data/tags/2", before: undefined, after: "w" },
      { path: "/data/extensions/a", before: 1, after: undefined },
      { path: "/data/nickname", before: undefined, after: "B" },
    ]);
  });
  test("keys with / and ~ are escaped", () => {
    expect(diff({ "a/b": 1, "c~d": 1 }, { "a/b": 2, "c~d": 2 }).map((e) => e.path)).toEqual(["/a~1b", "/c~0d"]);
  });
  test("a value of another type is one difference", () => {
    expect(diff(card({ tags: ["x"] }), card({ tags: "x" }))).toEqual([{ path: "/data/tags", before: ["x"], after: "x" }]);
  });
  test("lorebook entries are matched by id (card)", () => {
    const a = card({ character_book: { entries: [entry("a", "A"), entry("b", "B"), entry("c", "C")] } });
    const b = card({ character_book: { entries: [entry("n", "N"), entry("a", "A"), entry("c", "C2")] } });
    expect(diff(a, b)).toEqual([
      { path: "/data/character_book/entries/2/content", before: "C", after: "C2" },
      { path: "/data/character_book/entries/1", before: entry("b", "B"), after: undefined },
      { path: "/data/character_book/entries/0", before: undefined, after: entry("n", "N") },
    ]);
  });
  test("lorebook entries are matched by id (standalone lorebook), 1 and \"1\" kept apart", () => {
    const a = { spec: "lorebook_v4", data: { entries: [entry(1, "one"), entry("2", "two")] } };
    const b = { spec: "lorebook_v4", data: { entries: [entry("1", "one"), entry("2", "TWO")] } };
    expect(diff(a, b)).toEqual([
      { path: "/data/entries/1/content", before: "two", after: "TWO" },
      { path: "/data/entries/0", before: entry(1, "one"), after: undefined },
      { path: "/data/entries/0", before: undefined, after: entry("1", "one") },
    ]);
  });
  test("reordered entries are one difference for the whole list", () => {
    const a = card({ character_book: { entries: [entry("a", "A"), entry("b", "B")] } });
    const b = card({ character_book: { entries: [entry("b", "B"), entry("a", "A")] } });
    expect(diff(a, b)).toEqual([{ path: "/data/character_book/entries", before: [entry("a", "A"), entry("b", "B")], after: [entry("b", "B"), entry("a", "A")] }]);
  });
  test("entries without ids or with repeated ids are compared by index", () => {
    const a = card({ character_book: { entries: [entry("a", "A"), { content: "x" }] } });
    const b = card({ character_book: { entries: [entry("a", "A2"), { content: "y" }] } });
    expect(diff(a, b).map((e) => e.path)).toEqual(["/data/character_book/entries/0/content", "/data/character_book/entries/1/content"]);
  });
  test("other arrays are compared by index", () => {
    const a = card({ alternate_greetings: ["a", "b", "c"] });
    const b = card({ alternate_greetings: ["b"] });
    expect(diff(a, b)).toEqual([
      { path: "/data/alternate_greetings/0", before: "a", after: "b" },
      { path: "/data/alternate_greetings/2", before: "c", after: undefined },
      { path: "/data/alternate_greetings/1", before: "b", after: undefined },
    ]);
  });
});

describe("takeDiff", () => {
  test("one entry at a time", () => {
    const a = card({ name: "Ada", tags: ["x"] });
    expect(takeDiff(a, { path: "/data/name", before: "Ada", after: "Bea" })).toEqual([{ op: "add", path: "/data/name", value: "Bea" }]);
    expect(takeDiff(a, { path: "/data/name", before: "Ada", after: undefined })).toEqual([{ op: "remove", path: "/data/name" }]);
    expect(takeDiff(a, { path: "/data/tags/0", before: "x", after: "y" })).toEqual([{ op: "replace", path: "/data/tags/0", value: "y" }]);
    expect(takeDiff(a, { path: "/data/tags/1", before: undefined, after: "y" })).toEqual([{ op: "add", path: "/data/tags/1", value: "y" }]);
  });
  test("an item past the end of a shorter array is appended; a removed one already gone is nothing", () => {
    const a = card({ tags: ["x"] });
    expect(takeDiff(a, { path: "/data/tags/5", before: undefined, after: "y" })).toEqual([{ op: "add", path: "/data/tags/-", value: "y" }]);
    expect(takeDiff(a, { path: "/data/tags/5", before: "z", after: undefined })).toEqual([]);
  });
  test("the value is a copy", () => {
    const after = { deep: [1] };
    const [op] = takeDiff(card({}), { path: "/data/x", before: undefined, after });
    expect(op).toEqual({ op: "add", path: "/data/x", value: { deep: [1] } });
    expect((op as { value: unknown }).value).not.toBe(after);
  });
  test("taking every entry of the id-matched example gives b", () => {
    const a = card({ character_book: { entries: [entry("a", "A"), entry("b", "B"), entry("c", "C")] } });
    const b = card({ character_book: { entries: [entry("n", "N"), entry("a", "A"), entry("c", "C2"), entry("m", "M")] } });
    expect(takeAll(a, diff(a, b))).toEqual(b);
  });

  const leaf = fc.oneof(fc.string({ maxLength: 4 }), fc.integer({ min: -3, max: 3 }), fc.boolean(), fc.constant(null));
  const value: fc.Arbitrary<Json> = fc.letrec<{ v: Json }>((tie) => ({
    v: fc.oneof(
      { depthSize: "small", withCrossShrink: true },
      leaf,
      fc.array(tie("v"), { maxLength: 3 }),
      fc.dictionary(fc.constantFrom("k", "x", "a/b", "c~d", "id"), tie("v"), { maxKeys: 3 }),
    ),
  })).v;
  const loreEntry = fc.record(
    { id: fc.constantFrom<Json>("a", "b", "c", "d", "e", 1, 2), content: fc.string({ maxLength: 4 }), enabled: fc.boolean(), extra: value },
    { requiredKeys: ["id"] },
  );
  const entries = fc.uniqueArray(loreEntry, { selector: (e) => `${typeof e.id}:${String(e.id)}`, maxLength: 5 });
  const anyEntries = fc.oneof(entries, fc.array(loreEntry, { maxLength: 4 }));
  const cardArb = fc.record(
    {
      spec: fc.constant("chara_card_v4"),
      data: fc.record(
        { name: fc.string({ maxLength: 3 }), tags: fc.array(fc.string({ maxLength: 2 }), { maxLength: 3 }), other: value, character_book: fc.record({ name: fc.string({ maxLength: 2 }), entries: anyEntries }, { requiredKeys: [] }) },
        { requiredKeys: [] },
      ),
    },
    { requiredKeys: ["spec"] },
  ) as fc.Arbitrary<JsonObject>;
  const bookArb = fc.record({ spec: fc.constant("lorebook_v4"), data: fc.record({ entries: anyEntries, name: fc.string({ maxLength: 2 }) }, { requiredKeys: [] }) }) as fc.Arbitrary<JsonObject>;
  // b is often a small change of a, so the interesting cases (one entry edited, added, removed) come up a lot.
  const pair = (doc: fc.Arbitrary<JsonObject>) => fc.oneof(fc.tuple(doc, doc), doc.chain((a) => fc.tuple(fc.constant(a), doc.map((b) => ({ ...a, ...b })))));

  test("applying takeDiff for every entry of diff(a, b) to a gives b (cards and lorebooks)", () => {
    fc.assert(
      fc.property(fc.oneof(pair(cardArb), pair(bookArb)), ([a, b]) => {
        const out = takeAll(a, diff(a, b));
        expect(deepEqual(out, b)).toBe(true);
        expect(diff(out, b)).toEqual([]);
      }),
      { numRuns: 1000 },
    );
  });
  test("diff(a, b) is empty exactly when a and b are equal", () => {
    fc.assert(fc.property(cardArb, cardArb, (a, b) => (diff(a, b).length === 0) === deepEqual(a, b)));
  });
});
