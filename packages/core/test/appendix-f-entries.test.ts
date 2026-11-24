import { describe, expect, test } from "vitest";
import { liftJson } from "../src/lift/lift.ts";
import type { JsonObject } from "../src/json.ts";
import { applyGuesses } from "../src/lift/file.ts";
import { expectDisjointJudgements } from "./helpers/judgements.ts";

const card = (...entries: JsonObject[]) => ({
  spec: "chara_card_v2", spec_version: "2.0",
  data: { name: "ST", character_book: { entries: entries.map((e) => ({ keys: ["x"], ...e })) } },
});
const entriesOf = (doc: JsonObject) =>
  ((doc.data as JsonObject).character_book as JsonObject).entries as JsonObject[];
const contents = (doc: JsonObject) => entriesOf(doc).map((e) => e.content);

describe("selectiveLogic", () => {
  test.each([
    [0, "@@additional_keys a,b\n\nlore"],
    [1, "@@exclude_keys_all a,b\n\nlore"],
    [2, "@@exclude_keys a,b\n\nlore"],
    [3, "@@additional_keys a\n@@additional_keys b\n\nlore"],
  ])("logic %i", (logic, expected) => {
    const input = card({ content: "lore", secondary_keys: ["a", "b"], selective: true, extensions: { selectiveLogic: logic } });
    const { doc } = liftJson(input);
    expect(contents(doc)).toEqual([expected]);
  });
  test("logic 1 moves a locale's second keys out", () => {
    const input = card({
      content: "lore", secondary_keys: ["a"], selective: true,
      extensions: { selectiveLogic: 1, localizations: { fr: { secondary_keys: ["fa"], content: "fr lore" } } },
    });
    const entry = entriesOf(liftJson(input).doc);
    expect(entry[0]!.localizations).toEqual({ fr: { content: "fr lore" } });
    expect(((entry[0]!.extensions as JsonObject).ccedit as JsonObject).original).toEqual({
      "/extensions/localizations/fr/secondary_keys": ["fa"],
    });
  });
  test("the input is not changed", () => {
    const input = card({
      content: "lore", secondary_keys: ["a"], selective: true,
      extensions: { selectiveLogic: 1, localizations: { fr: { secondary_keys: ["fa"] } } },
    });
    const copy = structuredClone(input);
    liftJson(input);
    expect(input).toEqual(copy);
  });
});

describe("placement", () => {
  test("extensions.position 4 wins over the field", () => {
    const { doc } = liftJson(card({ content: "lore", position: "before_char", extensions: { position: 4, depth: 2, role: 1 } }));
    expect(contents(doc)).toEqual(["@@depth 2\n@@role user\n\nlore"]);
  });
  test("extensions.position 0 and defaults for 4", () => {
    const { doc } = liftJson(card({ content: "a", extensions: { position: 0 } }, { content: "b", extensions: { position: 4 } }));
    expect(contents(doc)).toEqual(["@@position before_char\n\na", "@@depth 4\n@@role system\n\nb"]);
  });
  test("no equivalent removes the field's line", () => {
    const { doc, report } = liftJson(card({ content: "a", position: "after_char", extensions: { position: 2 } }));
    expect(contents(doc)).toEqual(["a"]);
    expect(report.changes.find((c) => c.step === "appendix-f.sillytavern-entry")!.message).toMatch(/no V4 equivalent/);
  });
  test("a non-standard field reads as after_char", () => {
    const { doc } = liftJson(card({ content: "a", position: 1 }, { content: "b", position: "" }, { content: "c", position: "3" }));
    expect(contents(doc)).toEqual(["@@position after_char\n\na", "@@position after_char\n\nb", "@@position after_char\n\nc"]);
  });
  test("the author's own placement wins", () => {
    const { doc } = liftJson(card({ content: "@@depth 1\na", extensions: { position: 0 } }));
    expect(contents(doc)).toEqual(["@@depth 1\n\na"]);
  });
});

test("other settings", () => {
  const { doc } = liftJson(card({
    content: "lore",
    extensions: { useProbability: true, probability: 40, exclude_recursion: true, prevent_recursion: true, match_whole_words: false, delay: 3 },
  }));
  expect(contents(doc)).toEqual(["@@probability 40\n@@no_recursive_search\n@@unrecursive\n@@match_partial_word\n@@activate_only_after 3\n\nlore"]);
});

test("a decorator the entry already has is not added again", () => {
  const { doc } = liftJson(card({
    content: "@@probability 10\n@@match_full_word\nlore",
    extensions: { useProbability: true, probability: 40, match_whole_words: false },
  }));
  expect(contents(doc)).toEqual(["@@probability 10\n@@match_full_word\n\nlore"]);
});

test("rejecting every judgement gives the §13 result; judgements are disjoint", () => {
  const input = card(
    { content: "lore", secondary_keys: ["a", "b"], selective: true, extensions: { selectiveLogic: 2, delay: 2 } },
    { content: "x", position: 3, extensions: { selectiveLogic: 1 } },
    { content: "y", extensions: { position: 4, role: 2, localizations: { fr: { secondary_keys: ["q"] } } }, secondary_keys: ["s"], selective: true },
    { content: "z", secondary_keys: ["s"], selective: true, extensions: { selectiveLogic: 1, localizations: { fr: { secondary_keys: ["q"] } } } },
  );
  const on = liftJson(input);
  const off = liftJson(input, { appendixF: false });
  expectDisjointJudgements(on.report);
  expect(applyGuesses(on.doc, on.report, "reject")).toEqual(off.doc);
});

describe("agreeing settings record nothing but the derived record (phase 8 §2)", () => {
  test.each([
    ["position before_char with extensions.position 0", { content: "a", position: "before_char", extensions: { position: 0 } }, ["decorators"]],
    ["position after_char with extensions.position 1", { content: "a", position: "after_char", extensions: { position: 1 } }, ["decorators"]],
    ["selectiveLogic 3 with one second key", { content: "a", secondary_keys: ["k"], selective: true, extensions: { selectiveLogic: 3 } }, undefined],
  ])("%s", (_name, entry, derived) => {
    const on = liftJson(card(entry as JsonObject));
    const off = liftJson(card(entry as JsonObject), { appendixF: false });
    const ext = entriesOf(on.doc)[0]!.extensions as JsonObject;
    expect((ext.ccedit as JsonObject | undefined)?.derived).toEqual(derived);
    delete ext.ccedit;
    expect(on.doc).toEqual(off.doc);
    expect(on.report.changes.filter((c) => c.step === "appendix-f.sillytavern-entry")).toEqual([]);
  });
  test("a position with no V4 equivalent is only information when nothing else changes", () => {
    const { report } = liftJson(card({ content: "a", extensions: { position: 5 } }));
    expect(report.changes.filter((c) => c.step === "appendix-f.sillytavern-entry").map((c) => c.kind)).toEqual(["info"]);
  });
});

describe("kept locale keys", () => {
  const originals = (input: JsonObject) =>
    ((entriesOf(liftJson(input).doc)[0]!.extensions as JsonObject).ccedit as JsonObject).original;
  test("a tag with a slash is escaped in the pointer", () => {
    expect(originals(card({
      content: "l", secondary_keys: ["a"], selective: true,
      extensions: { selectiveLogic: 2, localizations: { "a/b": { secondary_keys: ["q"] } } },
    }))).toEqual({ "/extensions/localizations/a~1b/secondary_keys": ["q"] });
  });
  test("keys from the entry's own localizations are pointed at there", () => {
    expect(originals(card({
      content: "l", secondary_keys: ["a"], selective: true, localizations: { fr: { additional_keys: ["q"] } },
      extensions: { selectiveLogic: 1 },
    }))).toEqual({ "/localizations/fr/additional_keys": ["q"] });
  });
});

test("an existing @@role is named in the message and the judgement owns only what it changed", () => {
  const { report } = liftJson(card({ content: "@@role user\nl", extensions: { position: 4 } }));
  const j = report.changes.find((c) => c.step === "appendix-f.sillytavern-entry")!;
  expect(j.message).toMatch(/@@depth 4 \(the entry's own @@role stays\)/);
  // and the derived record it made (phase 8 §2), which a reject takes away with the decorators
  expect(j.alternatives![0]!.apply.map((o) => o.path)).toEqual(["/data/character_book/entries/0/content", "/data/character_book/entries/0/extensions/ccedit"]);
});
