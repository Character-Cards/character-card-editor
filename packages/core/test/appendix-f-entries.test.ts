import { describe, expect, test } from "vitest";
import { liftJson } from "../src/lift/lift.ts";
import type { JsonObject } from "../src/json.ts";
import type { UpgradeReport } from "../src/model.ts";
import { applyGuesses } from "../src/lift/file.ts";
import { expectDisjointJudgements } from "./helpers/judgements.ts";

const card = (...entries: JsonObject[]) => ({
  spec: "chara_card_v2", spec_version: "2.0",
  data: { name: "ST", character_book: { entries: entries.map((e) => ({ keys: ["x"], ...e })) } },
});
const entriesOf = (doc: JsonObject) =>
  ((doc.data as JsonObject).character_book as JsonObject).entries as JsonObject[];
const contents = (doc: JsonObject) => entriesOf(doc).map((e) => e.content);
const judgements = (report: UpgradeReport) =>
  report.changes.filter((c) => c.step === "appendix-f.sillytavern-entry" && c.kind === "judgement");

// selectiveLogic is §13.4 step 5 now: a mechanical change of the base conversion, not an Appendix F judgement.
describe("selectiveLogic (§13.4 step 5, mechanical with extras on)", () => {
  test.each([
    [0, "@@additional_keys a,b\nlore"],
    [1, "@@exclude_keys_all a,b\nlore"],
    [2, "@@exclude_keys a,b\nlore"],
    [3, "@@additional_keys a\n@@additional_keys b\nlore"],
  ])("logic %i", (logic, expected) => {
    const input = card({ content: "lore", secondary_keys: ["a", "b"], selective: true, extensions: { selectiveLogic: logic } });
    const { doc, report } = liftJson(input);
    expect(contents(doc)).toEqual([expected]);
    expect(judgements(report)).toEqual([]);
    expect(report.changes.find((c) => c.step === "lorebook.secondary-keys")).toMatchObject({ kind: "mechanical", specRef: "§13.4 step 5" });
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
  test("extensions.position 4 wins over the field: §13.4 steps 3 and 6, mechanical with extras on", () => {
    const { doc, report } = liftJson(card({ content: "lore", position: "before_char", extensions: { position: 4, depth: 2, role: 1 } }));
    expect(contents(doc)).toEqual(["@@depth 2\n@@role user\nlore"]);
    expect(judgements(report)).toEqual([]);
    expect(report.changes.find((c) => c.step === "lorebook.st-settings")).toMatchObject({ kind: "mechanical", specRef: "§13.4 step 6" });
  });
  test("extensions.position 0 is still a judgement; the defaults for 4 are step 6's", () => {
    const { doc, report } = liftJson(card({ content: "a", extensions: { position: 0 } }, { content: "b", extensions: { position: 4 } }));
    expect(contents(doc)).toEqual(["@@position before_char\na", "@@depth 4\n@@role system\nb"]);
    expect(judgements(report).map((c) => c.path)).toEqual(["/data/character_book/entries/0"]);
  });
  test("no equivalent removes the field's line", () => {
    const { doc, report } = liftJson(card({ content: "a", position: "after_char", extensions: { position: 2 } }));
    expect(contents(doc)).toEqual(["a"]);
    expect(report.changes.find((c) => c.step === "appendix-f.sillytavern-entry")!.message).toMatch(/no V4 equivalent/);
  });
  test("a non-standard field reads as after_char", () => {
    const { doc } = liftJson(card({ content: "a", position: 1 }, { content: "b", position: "" }, { content: "c", position: "3" }));
    expect(contents(doc)).toEqual(["@@position after_char\na", "@@position after_char\nb", "@@position after_char\nc"]);
  });
  test("the author's own placement wins", () => {
    const { doc } = liftJson(card({ content: "@@depth 1\na", extensions: { position: 0 } }));
    expect(contents(doc)).toEqual(["@@depth 1\na"]);
  });
});

test("other settings: probability and word matching are §13.4 step 6's (mechanical); recursion and delay stay Appendix F judgements", () => {
  const { doc, report } = liftJson(card({
    content: "lore",
    extensions: { useProbability: true, probability: 40, exclude_recursion: true, prevent_recursion: true, match_whole_words: false, delay: 3 },
  }));
  expect(contents(doc)).toEqual(["@@probability 40\n@@match_partial_word\n@@no_recursive_search\n@@unrecursive\n@@activate_only_after 3\nlore"]);
  expect(report.changes.find((c) => c.step === "lorebook.st-settings" && c.kind === "mechanical")!.after).toEqual(["@@probability 40", "@@match_partial_word"]);
  const [j, ...more] = judgements(report);
  expect(more).toEqual([]);
  expect(j!.before).toBe("@@probability 40\n@@match_partial_word\nlore");
  expect(j!.message).toBe("SillyTavern's settings of this entry were read: exclude_recursion became @@no_recursive_search; prevent_recursion became @@unrecursive; delay became @@activate_only_after 3.");
});

test("a decorator the entry already has is not added again (§13.4 step 6: the entry's own line wins)", () => {
  const { doc, report } = liftJson(card({
    content: "@@probability 10\n@@match_full_word\nlore",
    extensions: { useProbability: true, probability: 40, match_whole_words: false },
  }));
  expect(contents(doc)).toEqual(["@@probability 10\n@@match_full_word\nlore"]);
  expect(judgements(report)).toEqual([]);
});

test("rejecting every judgement gives the §13 result; judgements are disjoint", () => {
  const input = card(
    { content: "lore", secondary_keys: ["a", "b"], selective: true, extensions: { selectiveLogic: 2, delay: 2 } },
    { content: "x", position: 3, extensions: { selectiveLogic: 1 } },
    { content: "y", extensions: { position: 4, role: 2, localizations: { fr: { secondary_keys: ["q"] } } }, secondary_keys: ["s"], selective: true },
    { content: "z", secondary_keys: ["s"], selective: true, extensions: { selectiveLogic: 1, localizations: { fr: { secondary_keys: ["q"] } } } },
  );
  const on = liftJson(input);
  const off = liftJson(input, { extras: false });
  expectDisjointJudgements(on.report);
  expect(applyGuesses(on.doc, on.report, "reject")).toEqual(off.doc);
});

describe("agreeing settings record nothing but the derived record (phase 8 §2), which the base path makes too", () => {
  test.each([
    ["position before_char with extensions.position 0", { content: "a", position: "before_char", extensions: { position: 0 } }, ["decorators"]],
    ["position after_char with extensions.position 1", { content: "a", position: "after_char", extensions: { position: 1 } }, ["decorators"]],
    ["selectiveLogic 3 with one second key", { content: "a", secondary_keys: ["k"], selective: true, extensions: { selectiveLogic: 3 } }, undefined],
  ])("%s", (_name, entry, derived) => {
    const on = liftJson(card(entry as JsonObject));
    const off = liftJson(card(entry as JsonObject), { extras: false });
    const ext = entriesOf(on.doc)[0]!.extensions as JsonObject;
    expect((ext.ccedit as JsonObject | undefined)?.derived).toEqual(derived);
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
    // `a/b` is no language tag, so the locale left is dropped and kept too (CHOICES "Step 3, schema").
    }))).toEqual({ "/extensions/localizations/a~1b/secondary_keys": ["q"], "/extensions/localizations/a~1b": {} });
  });
  test("keys from the entry's own localizations are pointed at there", () => {
    expect(originals(card({
      content: "l", secondary_keys: ["a"], selective: true, localizations: { fr: { additional_keys: ["q"] } },
      extensions: { selectiveLogic: 1 },
    }))).toEqual({ "/localizations/fr/additional_keys": ["q"] });
  });
});

test("an existing @@role: §13.4 step 6 adds only @@depth, mechanically, and nothing is derived", () => {
  const { doc, report } = liftJson(card({ content: "@@role user\nl", extensions: { position: 4 } }));
  expect(contents(doc)).toEqual(["@@role user\n@@depth 4\nl"]);
  expect(judgements(report)).toEqual([]);
  // the author's own @@role overrides the fields, so nothing is derived and no record is made (phase 8 §2)
  expect((entriesOf(doc)[0]!.extensions as JsonObject).ccedit).toBeUndefined();
});

// §13.4 reads these settings only as numbers (the base path); SillyTavern also writes them as numeric text, and
// with extras on ccedit offers SillyTavern's reading as an Appendix F judgement whose rejection gives the §13 result.
describe("SillyTavern settings written as numeric text (Appendix F judgements; §13.4 reads them as absent)", () => {
  const sel = (logic: string) => ({ content: "lore", secondary_keys: ["a", "b"], selective: true, extensions: { selectiveLogic: logic } });
  test.each([
    ["extensions.position \"4\"", { content: "lore", position: "before_char", extensions: { position: "4", depth: 2, role: 1 } },
      "@@depth 2\n@@role user\nlore", "@@position before_char\nlore"],
    ["depth \"3\"", { content: "lore", extensions: { position: 4, depth: "3" } }, "@@depth 3\n@@role system\nlore", "@@depth 4\n@@role system\nlore"],
    ["role \"1\"", { content: "lore", extensions: { position: 4, role: "1" } }, "@@depth 4\n@@role user\nlore", "@@depth 4\nlore"],
    ["probability \"50\"", { content: "lore", extensions: { useProbability: true, probability: "50" } }, "@@probability 50\nlore", "lore"],
    ["selectiveLogic \"1\"", sel("1"), "@@exclude_keys_all a,b\nlore", "@@additional_keys a,b\nlore"],
    ["selectiveLogic \"2\"", sel("2"), "@@exclude_keys a,b\nlore", "@@additional_keys a,b\nlore"],
    ["selectiveLogic \"3\"", sel("3"), "@@additional_keys a\n@@additional_keys b\nlore", "@@additional_keys a,b\nlore"],
  ])("%s", (_name, entry, on, off) => {
    const input = card(entry as JsonObject);
    const lifted = liftJson(input);
    const plain = liftJson(input, { extras: false });
    expect(contents(lifted.doc)).toEqual([on]);
    expect(contents(plain.doc)).toEqual([off]);
    expect(judgements(lifted.report)).toHaveLength(1);
    expect(applyGuesses(lifted.doc, lifted.report, "reject")).toEqual(plain.doc);
    // The spec's loss report is the base path's either way.
    expect(lifted.report.specLosses).toEqual(plain.report.specLosses);
  });
  test("selectiveLogic \"2\" merges into the author's @@exclude_keys and keeps a translation's second keys aside", () => {
    const input = card({ content: "@@exclude_keys calm\nlore", secondary_keys: ["a"], selective: true,
      extensions: { selectiveLogic: "2", localizations: { fr: { secondary_keys: ["q"], content: "fr" } } } });
    const lifted = liftJson(input);
    const entry = entriesOf(lifted.doc)[0]!;
    expect(entry.content).toBe("@@exclude_keys calm,a\nlore");
    expect(entry.localizations).toEqual({ fr: { content: "fr" } });
    expect(((entry.extensions as JsonObject).ccedit as JsonObject).original).toEqual({ "/extensions/localizations/fr/secondary_keys": ["q"] });
    const plain = liftJson(input, { extras: false });
    expect(entriesOf(plain.doc)[0]!.localizations).toEqual({ fr: { additional_keys: ["q"], content: "fr" } });
    expect(applyGuesses(lifted.doc, lifted.report, "reject")).toEqual(plain.doc);
  });
  test("text logic 1 vs the author's @@exclude_keys_all: the second keys are kept aside, the author's line stays", () => {
    const input = card({ content: "@@exclude_keys_all x\nlore", secondary_keys: ["b"], selective: true, extensions: { selectiveLogic: "1" } });
    const lifted = liftJson(input);
    const entry = entriesOf(lifted.doc)[0]!;
    expect(entry.content).toBe("@@exclude_keys_all x\nlore");
    expect(((entry.extensions as JsonObject).ccedit as JsonObject).original).toEqual({ "/secondary_keys": ["b"] });
    expect(judgements(lifted.report)).toHaveLength(1);
    const plain = liftJson(input, { extras: false });
    expect(contents(plain.doc)).toEqual(["@@exclude_keys_all x\n@@additional_keys b\nlore"]);
  });
  test.each([
    ["alone", { selectiveLogic: "1" }],
    ["with a derived setting", { selectiveLogic: "1", exclude_recursion: true }],
  ])("rejecting text logic 1 vs the author's @@exclude_keys_all restores the plain entry exactly (%s)", (_name, ext) => {
    const input = card({ content: "@@exclude_keys_all x\nbody", secondary_keys: ["b"], selective: true, use_regex: false,
      enabled: true, insertion_order: 0, extensions: ext });
    const lifted = liftJson(input);
    const plain = liftJson(input, { extras: false });
    expect(entriesOf(applyGuesses(lifted.doc, lifted.report, "reject"))[0]).toStrictEqual(entriesOf(plain.doc)[0]);
  });
  test("a delay written as text is read by Appendix F; §13.4 step 6 reports only a number as kept", () => {
    // packages/CHOICES.md, "Step 6, `kept`": `delay` when it is a number above 0 (phase 11 Task 3).
    const lifted = liftJson(card({ content: "lore", extensions: { delay: "2" } }));
    expect(contents(lifted.doc)).toEqual(["@@activate_only_after 2\nlore"]);
    expect(lifted.report.specLosses).toEqual([]);
    expect(liftJson(card({ content: "lore", extensions: { delay: 2 } })).report.specLosses)
      .toEqual([{ pointer: "/data/character_book/entries/0/extensions/delay", kind: "kept", rule: "§13.4 step 6" }]);
  });
});
