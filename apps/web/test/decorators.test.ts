import { describe, expect, test } from "vitest";
import { parseRun, serializeRun } from "@ccedit/core";
import {
  conditions, forcingSetAside, formLines, hasFlag, placementSetAside, replaceRaw, setCondition, setDecorator, setFlag, setOneOf,
} from "../src/editor/lorebook/decorators.ts";
import { entryMatches, entryTitle, freshId } from "../src/editor/lorebook/book.ts";

const CONTENT = "@@additional_keys a ,b\n@@depth 2\n@@myapp_x  1\n\nBody text";
const round = (c: string, f: (r: ReturnType<typeof parseRun>) => ReturnType<typeof parseRun>) => serializeRun(f(parseRun(c)));

describe("decorator form helpers", () => {
  test("the form shows the first fitting line of each name and every @@additional_keys line", () => {
    const run = parseRun("@@depth 2\n@@depth 3\n@@additional_keys a\n@@additional_keys b\n@@myapp 1\n@@position somewhere\n@@role nobody\n\nBody");
    expect(formLines(run)).toEqual([true, false, true, true, false, true, false]); // @@position is an open enum (V4 §9.3)
  });

  test("setting one decorator re-emits only that line", () => {
    expect(round(CONTENT, (r) => setDecorator(r, "depth", ["5"]))).toBe("@@additional_keys a ,b\n@@depth 5\n@@myapp_x  1\n\nBody text");
    expect(round(CONTENT, (r) => setDecorator(r, "depth", undefined))).toBe("@@additional_keys a ,b\n@@myapp_x  1\n\nBody text");
  });

  test("a new decorator is added to the run; the body stays the body", () => {
    const out = round(CONTENT, (r) => setDecorator(r, "role", ["system"]));
    const run = parseRun(out);
    expect(run.lines.map((l) => l.raw)).toEqual(["@@additional_keys a ,b", "@@depth 2", "@@myapp_x  1", "@@role system"]);
    expect(run.body.trim()).toBe("Body text");
  });

  test("flags and one-of groups", () => {
    let run = setFlag(parseRun("Body"), "activate", true);
    expect(hasFlag(run, "activate")).toBe(true);
    run = setOneOf(run, ["recursive", "unrecursive"], "recursive");
    run = setOneOf(run, ["recursive", "unrecursive"], "unrecursive");
    expect(run.lines.map((l) => l.name)).toEqual(["activate", "unrecursive"]);
    run = setFlag(run, "activate", false);
    expect(run.lines.map((l) => l.name)).toEqual(["unrecursive"]);
  });

  test("@@additional_keys conditions: one per line, edited, added and removed by line", () => {
    const run = parseRun("@@additional_keys a,b\n@@depth 1\n@@additional_keys c\n\nBody");
    expect(conditions(run)).toEqual([{ index: 0, keys: ["a", "b"] }, { index: 2, keys: ["c"] }]);
    expect(serializeRun(setCondition(run, 2, ["c", "d, e"]))).toBe("@@additional_keys a,b\n@@depth 1\n@@additional_keys c,d\\, e\n\nBody");
    expect(serializeRun(setCondition(run, 0, []))).toBe("@@depth 1\n@@additional_keys c\n\nBody");
    expect(conditions(setCondition(run, undefined, ["z"])).map((c) => c.keys)).toEqual([["a", "b"], ["c"], ["z"]]);
  });

  test("raw lines: replaced as typed, removed when emptied, refused when not decorator lines", () => {
    const run = parseRun(CONTENT);
    expect(serializeRun(replaceRaw(run, 2, "@@myapp_x 2\n@@@activate"))).toBe("@@additional_keys a ,b\n@@depth 2\n@@myapp_x 2\n@@@activate\n\nBody text");
    expect(serializeRun(replaceRaw(run, 2, ""))).toBe("@@additional_keys a ,b\n@@depth 2\n\nBody text");
    expect(() => replaceRaw(run, 2, "not a decorator")).toThrow(/must start with @@/);
  });

  test("the §9.3 order rules mark what is set aside", () => {
    expect([...placementSetAside(parseRun("@@depth 2\n@@position after_char\n@@reverse_depth 1\n\nx"))].sort()).toEqual(["depth", "reverse_depth"]);
    expect([...placementSetAside(parseRun("@@reverse_depth 1\n@@depth 2\n\nx"))]).toEqual(["reverse_depth"]);
    expect([...forcingSetAside(parseRun("@@dont_activate\n@@activate\n\nx"))]).toEqual(["dont_activate"]);
    expect([...forcingSetAside(parseRun("@@keep_activate_after_match\n@@dont_activate_after_match\n\nx"))]).toEqual(["keep_activate_after_match"]);
  });
});

describe("book helpers", () => {
  test("freshId uses the lift's scheme (core freshEntryId) and skips ids in use, compared as text", () => {
    expect(freshId({}, 3, [{ id: 1 }, { id: 2 }])).toBe("entry-3");
    expect(freshId({}, 1, [{ id: "entry-1" }])).toBe("entry-1-2");
    expect(freshId({ comment: "North Wing!" }, 2, [{ id: 1 }])).toBe("north-wing");
    expect(freshId({ comment: "north wing" }, 2, [{ id: "north-wing" }])).toBe("north-wing-2");
  });

  test("search covers keys, comment and content; the title falls back to keys and id", () => {
    const e = { id: 3, keys: ["Castle"], comment: "north wing", content: "Stone walls." };
    expect(entryMatches(e, "castle")).toBe(true);
    expect(entryMatches(e, "NORTH")).toBe(true);
    expect(entryMatches(e, "walls")).toBe(true);
    expect(entryMatches(e, "tower")).toBe(false);
    expect(entryTitle(e)).toBe("north wing");
    expect(entryTitle({ id: 3, keys: ["a", "b"] })).toBe("a, b");
    expect(entryTitle({ id: 3, keys: [] })).toBe("Entry 3");
  });
});
