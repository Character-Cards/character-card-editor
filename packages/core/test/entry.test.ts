import { describe, expect, test } from "vitest";
import { v4Entry, type EntryContext } from "../src/lift/entry.ts";
import { convertBook } from "../src/lift/book.ts";
import { withoutOwn } from "./helpers/without-own.ts";
import { Recorder } from "../src/recorder.ts";
import { clone, isObject, type Json, type JsonObject } from "../src/json.ts";

const ctx = (over: Partial<EntryContext> = {}): EntryContext => ({
  newId: 0, path: "/data/character_book/entries/0", at: "/data/character_book/entries/0", rec: new Recorder(), fromV4: false, ...over,
});

describe("v4Entry follows §13.4", () => {
  test("gathering, second keys with escapes; position adds no line beside the entry's own placement (step 3)", () => {
    const e = { keys: ["a", 1], content: "@@depth 3\n\n@@role system\nText", secondary_keys: ["x, y", "b\\c"], selective: true, position: "after_char" };
    expect(withoutOwn(v4Entry(e, ctx()))).toEqual({
      content: "@@depth 3\n@@role system\n@@additional_keys x\\, y,b\\\\c\nText",
      enabled: true, extensions: {}, id: 0, insertion_order: 0, keys: ["a"], use_regex: false,
    });
  });
  test("@@end after @@depth: the @@depth line becomes @@depth 0 where it stands (step 9); new id from step 2; @@priority after body stays text", () => {
    const e = { content: "@@depth 2\n@@end\nhi\n@@priority 4", comment: "Old Keep!" };
    expect(withoutOwn(v4Entry(e, ctx()))).toEqual({
      comment: "Old Keep!", content: "@@depth 0\nhi\n@@priority 4", enabled: true, extensions: {}, id: 0,
      insertion_order: 0, keys: [], use_regex: false,
    });
  });
  test("@@end before @@depth, first @@priority wins, regex entry drops second keys", () => {
    const e = { content: "@@end\n@@depth 2\n@@priority 2\n@@priority 9\nbody", name: "N", secondary_keys: "a, b", selective: false, use_regex: true };
    expect(withoutOwn(v4Entry(e, ctx()))).toEqual({
      content: "@@depth 2\nbody", enabled: true, extensions: {}, id: 0, insertion_order: 0, keys: [], name: "N",
      priority: 2, use_regex: true,
    });
    // packages/CHOICES.md, "Step 9, `@@priority`": a value that is not a whole number leaves the lines and priority.
    const f = { content: "@@priority 2.5\n@@priority 9\nbody" };
    expect(withoutOwn(v4Entry(f, ctx()))).toMatchObject({ content: "@@priority 2.5\n@@priority 9\nbody" });
    expect("priority" in v4Entry(f, ctx())).toBe(false);
  });
  test("new second keys go before existing ones; entry locales move out of extensions", () => {
    const e = {
      content: "@@additional_keys z\nbody", secondary_keys: ["q"], selective: true, id: 5,
      extensions: { localizations: { fr: { content: "@@depth 1\n\n<BOT> fr", secondary_keys: ["fq"] } }, other: null },
    };
    expect(withoutOwn(v4Entry(e, ctx({ newId: undefined })))).toEqual({
      content: "@@additional_keys q\n@@additional_keys z\nbody", enabled: true, extensions: { other: null }, id: 5,
      // With extras on, a translation's decorators are left out (a locale can't carry its own) and the content kept;
      // with extras off it is copied as packages/CHOICES.md "Step 7, a locale" says (choices-conversion.test.ts).
      insertion_order: 0, keys: [], localizations: { fr: { additional_keys: ["fq"], content: "{{char}} fr" } }, use_regex: false,
    });
  });
  test("the id step 2 gave (book.ts); placeholders", () => {
    const e = { content: "plain <USER>", id: "a" };
    expect(withoutOwn(v4Entry(e, ctx({ newId: 7 })))).toEqual({
      content: "plain {{user}}", enabled: true, extensions: {}, id: 7, insertion_order: 0, keys: [], use_regex: false,
    });
  });
  test("existing @@position wins; null and wrong-typed defaults", () => {
    const e = { content: "@@position before_char\nx", position: "before_char", enabled: null, insertion_order: true };
    expect(withoutOwn(v4Entry(e, ctx()))).toEqual({
      content: "@@position before_char\nx", enabled: true, extensions: {}, id: 0, insertion_order: 0, keys: [], use_regex: false,
    });
  });
});

describe("losses are kept and recorded", () => {
  test("wrong-typed defaults are losses; absent ones are mechanical", () => {
    const c = ctx();
    const out = v4Entry({ content: "x", enabled: "no", use_regex: 1, insertion_order: "5" }, c);
    expect((out.extensions as JsonObject).ccedit).toEqual({ original: { "/enabled": "no", "/use_regex": 1, "/insertion_order": "5" } });
    expect(out.enabled).toBe(true);
    expect(c.rec.changes.filter((ch) => ch.kind === "loss").map((ch) => ch.path)).toEqual([
      "/data/character_book/entries/0/use_regex", "/data/character_book/entries/0/enabled", "/data/character_book/entries/0/insertion_order",
    ]);
    const d = ctx();
    v4Entry({ content: "x", insertion_order: true }, d);
    expect(d.rec.changes.some((ch) => ch.kind === "loss" && ch.path.endsWith("/insertion_order"))).toBe(true);
    const f = ctx();
    v4Entry({ content: "x" }, f);
    expect(f.rec.changes.some((ch) => ch.kind === "loss")).toBe(false);
  });
  test("wrong-typed secondary_keys and non-string items", () => {
    const c = ctx();
    const a = v4Entry({ content: "x", secondary_keys: 7, selective: true }, c);
    expect((a.extensions as JsonObject).ccedit).toEqual({ original: { "/secondary_keys": 7, "/selective": true } });
    const d = ctx();
    const b = v4Entry({ content: "x", secondary_keys: ["q", 3, null], selective: true }, d);
    expect(b.content).toBe("@@additional_keys q\nx");
    expect((b.extensions as JsonObject).ccedit).toEqual({ original: { "/secondary_keys": [3, null] } });
    expect(d.rec.changes.filter((ch) => ch.kind === "loss")).toHaveLength(1);
  });
  test("dropped second keys, numeric position, bad priority, non-string keys", () => {
    const c = ctx();
    const out = v4Entry({ keys: ["k", 2], content: "@@priority high\nx", secondary_keys: ["q"], selective: false, position: 1 }, c);
    expect((out.extensions as JsonObject).ccedit).toEqual({
      original: {
        "/keys": ["k", 2],
        "/secondary_keys": ["q"],
        "/selective": false,
        "/position": 1,
      },
    });
    // A @@priority line without a whole number stays (packages/CHOICES.md, "Step 9, `@@priority`").
    expect(out.content).toBe("@@priority high\nx");
    const losses = c.rec.changes.filter((ch) => ch.kind === "loss").map((ch) => ch.step);
    // In the order of §13.4's steps: 1, 3, 5.
    expect(losses).toEqual(["lorebook.defaults", "lorebook.position", "lorebook.secondary-keys"]);
    expect(c.rec.sortedSpecLosses()).toEqual([
      // packages/CHOICES.md, "Step 1": a keys item that isn't text, at its index (phase 11 Task 3).
      { pointer: "/data/character_book/entries/0/keys/1", kind: "dropped", rule: "§13.4 step 1" },
      { pointer: "/data/character_book/entries/0/position", kind: "dropped", rule: "§13.4 step 3" },
      { pointer: "/data/character_book/entries/0/secondary_keys", kind: "dropped", rule: "§13.4 step 5" },
    ]);
  });
  test("input is not mutated", () => {
    const e = { keys: ["a"], content: "<BOT>", extensions: { localizations: { fr: { content: "x" } } } };
    const before = clone(e);
    v4Entry(e, ctx());
    expect(e).toEqual(before);
  });
});

describe("fromV4", () => {
  test("content untouched when nothing is added", () => {
    expect(v4Entry({ id: "x", keys: [], content: "@@end\n<BOT>" }, ctx({ fromV4: true })).content).toBe("@@end\n<BOT>");
  });
  test("only reader duties and removed fields", () => {
    const e = { id: "x", keys: [], content: "@@end\n\n@@depth 2\n<BOT>", position: "before_char", extensions: { localizations: { a: 1 } } };
    // The run is §9.1's (the leading @@end, a placement decorator), so the removed position adds no line (step 3).
    const out = withoutOwn(v4Entry(e, ctx({ fromV4: true, newId: undefined })));
    expect(out).toEqual({
      id: "x", keys: [], content: "@@end\n\n@@depth 2\n<BOT>", use_regex: false, enabled: true,
      insertion_order: 0, extensions: { localizations: { a: 1 } },
    });
    const added = withoutOwn(v4Entry({ ...e, content: "@@scan_depth 2\n\n<BOT>" }, ctx({ fromV4: true, newId: undefined }))) as JsonObject;
    expect(added.content).toBe("@@scan_depth 2\n@@position before_char\n\n<BOT>");
  });
});

describe("convertBook", () => {
  test("non-object extensions are kept and recorded", () => {
    const rec = new Recorder();
    const out = convertBook({ entries: [], extensions: "x" }, rec, "/b", false);
    expect(out.extensions).toEqual({ ccedit: { original: { "/extensions": "x" } } });
    expect(rec.changes.some((c) => c.kind === "loss" && c.path === "/b/extensions")).toBe(true);
  });
  test("non-object entries, spoken ids, book fields", () => {
    const rec = new Recorder();
    const book: JsonObject = {
      name: null, scan_depth: null, token_budget: 500,
      entries: [{ keys: ["a"], content: "A", comment: "The Keep" }, { id: "the-keep", keys: ["b"], content: "B" }, "junk", { id: true, keys: [], content: "F", comment: "" }],
    };
    const out = convertBook(book, rec, "/data/character_book", false);
    // Step 2: each new id counts up from the entry's place in the source list (the junk entry keeps its place).
    expect((out.entries as JsonObject[]).map((e) => e.id)).toEqual([0, "the-keep", 3]);
    expect("name" in out).toBe(false);
    expect("scan_depth" in out).toBe(false);
    expect(out.token_budget).toBe(500);
    expect((withoutOwn(out) as JsonObject).extensions).toEqual({});
    expect(rec.changes.some((c) => c.kind === "loss" && c.path === "/data/character_book/entries")).toBe(true);
    expect(((out.extensions as JsonObject).ccedit as JsonObject).original).toEqual({ "/entries/2": "junk" });
    expect(book.extensions).toBeUndefined();
  });
  test("an id that is a number but not a whole one is rounded down, not reported, and kept (CHOICES \"Step 2, `id`\")", () => {
    const rec = new Recorder();
    const out = convertBook({ entries: [{ id: 1.5, keys: ["a"], content: "A" }, { id: 1, keys: [], content: "B" }] } as JsonObject, rec, "/data/character_book", false);
    expect((out.entries as JsonObject[]).map((e) => e.id)).toEqual([1, 2]);
    expect((((out.entries as JsonObject[])[0]!.extensions as JsonObject).ccedit as JsonObject).original).toEqual({ "/id": 1.5 });
    expect(rec.sortedSpecLosses()).toEqual([]);
  });
  test.each([true, { a: 1 }])("a wrong-typed id %j is a loss and kept", (id) => {
    const rec = new Recorder();
    const out = convertBook({ entries: [{ id, keys: ["a"], content: "A", comment: "Keep" }] } as JsonObject, rec, "/data/character_book", false);
    const entry = (out.entries as JsonObject[])[0]!;
    expect(entry.id).toBe(0);
    expect(((entry.extensions as JsonObject).ccedit as JsonObject).original).toEqual({ "/id": id });
    const change = rec.changes.find((c) => c.step === "lorebook.ids")!;
    expect([change.kind, change.path, change.before, change.after]).toEqual(["loss", "/data/character_book/entries/0/id", id, 0]);
  });
  test("a taken or missing id is renamed mechanically, with nothing to keep", () => {
    const rec = new Recorder();
    const out = convertBook({ entries: [{ id: "x", keys: [], content: "A" }, { id: "x", keys: [], content: "B", comment: "B" }, { keys: [], content: "C", comment: "C" }] } as JsonObject, rec, "/b", false);
    expect((out.entries as JsonObject[]).map((e) => e.id)).toEqual(["x", 1, 2]);
    expect(rec.changes.filter((c) => c.step === "lorebook.ids").map((c) => c.kind)).toEqual(["mechanical", "mechanical"]);
    expect((out.entries as JsonObject[]).every((e) => !("ccedit" in (e.extensions as JsonObject)))).toBe(true);
  });
  test("a null entry and a null key are read as absent, silently; pointers still index the source", () => {
    const rec = new Recorder();
    const out = convertBook({ entries: [null, { id: 1, keys: [null, "otter", "/eel/i"], content: "A", use_regex: true }] } as JsonObject, rec, "/data/character_book", false);
    expect((out.entries as JsonObject[]).map((e) => e.keys)).toEqual([["otter", "/eel/i"]]);
    expect(rec.changes.filter((c) => c.kind === "loss")).toEqual([]);
    expect((withoutOwn(out) as JsonObject).extensions).toEqual({});
    expect(rec.changes.find((c) => c.path === "/data/character_book/entries")).toMatchObject({ kind: "info", step: "nulls-and-types", specRef: "§2.3" });
    expect(rec.sortedSpecLosses()).toEqual([{ pointer: "/data/character_book/entries/1/keys/2", kind: "changed", rule: "§13.4 step 4" }]);
  });
  test("spec losses point into the source: a bare V2 lorebook's entries sit at /entries", () => {
    const rec = new Recorder();
    convertBook({ entries: ["junk", { id: 1, keys: [], content: "A", position: "x" }] } as JsonObject, rec, "/data", false, "");
    // packages/CHOICES.md, "Non-object items": the removed item too, rule §2.3 (phase 11 Task 3).
    expect(rec.sortedSpecLosses()).toEqual([
      { pointer: "/entries/0", kind: "dropped", rule: "§2.3" },
      { pointer: "/entries/1/position", kind: "dropped", rule: "§13.4 step 3" },
    ]);
  });
});
