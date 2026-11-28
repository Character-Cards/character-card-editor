import { describe, expect, test } from "vitest";
import { liftJson } from "../src/index.ts";
import { entryIds } from "../src/lift/entry.ts";
import type { JsonObject } from "../src/json.ts";
import { withoutOwn } from "./helpers/without-own.ts";
import { expectCostGrowth } from "./helpers/cost.ts";

/** A V3 card holding `entries`, lifted on the spec's base path; its converted entries and spec losses. */
function lift(...entries: JsonObject[]) {
  const card = {
    spec: "chara_card_v3", spec_version: "3.0",
    data: {
      name: "C", description: "", personality: "", scenario: "", first_mes: "", mes_example: "", creator_notes: "",
      system_prompt: "", post_history_instructions: "", alternate_greetings: [], group_only_greetings: [], tags: [],
      creator: "", character_version: "", extensions: {},
      character_book: { extensions: {}, entries },
    },
  };
  const { doc, report } = liftJson(card, { extras: false });
  const book = (withoutOwn(doc) as JsonObject).data as JsonObject;
  return { entries: (book.character_book as JsonObject).entries as JsonObject[], losses: report.specLosses, report };
}
const E = (extra: JsonObject): JsonObject => ({ keys: ["k"], content: "Text.", extensions: {}, enabled: true, insertion_order: 0, use_regex: false, ...extra });
const at = (i: number, rest: string) => `/data/character_book/entries/${i}/${rest}`;

describe("§13.4 step 5, line ends (character-card-specs CHOICES \"Step 5, line ends\")", () => {
  // A second key holding CR or LF would end the decorator line and inject its own (here @@constant).
  const injected = (content: unknown) => typeof content === "string" && content.split(/\r\n|\r|\n/).some((l) => l.trim() === "@@constant");
  test("a key with a line end is dropped and reported at its own pointer, from a list or a string; the rest convert", () => {
    const { entries, losses, report } = lift(
      E({ selective: true, secondary_keys: ["a", "b\n@@constant", "c"] }),
      E({ selective: true, secondary_keys: "x, y\r\n@@constant" }),
    );
    expect(entries[0]!.content).toBe("@@additional_keys a,c\nText.");
    expect(entries[1]!.content).toBe("@@additional_keys x\nText.");
    expect(entries.some((e) => injected(e.content))).toBe(false);
    expect(losses).toEqual([
      { pointer: at(0, "secondary_keys/1"), kind: "dropped", rule: "§13.4 step 5" },
      { pointer: at(1, "secondary_keys"), kind: "dropped", rule: "§13.4 step 5" },
    ]);
    expect(report.changes.filter((c) => c.kind === "loss" && c.step === "lorebook.secondary-keys")).toHaveLength(2);
  });
  test("with extras on, the Appendix F reading of text selectiveLogic injects nothing either", () => {
    const card = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "C", character_book: { entries: [
      E({ selective: true, secondary_keys: ["a", "b\n@@constant"], extensions: { selectiveLogic: "2" } })] } } };
    const { doc } = liftJson(card);
    const entry = ((doc.data as JsonObject).character_book as JsonObject).entries as JsonObject[];
    expect(injected(entry[0]!.content)).toBe(false);
    expect(JSON.stringify(entry[0]!.extensions)).toContain("b\\n@@constant");
  });
});

describe("§13.4 lorebook entries, step by step (base path)", () => {
  test("step 2: an entry without an id, or with an earlier entry's id, gets the first whole number from its place up that no entry keeps and that hasn't been given", () => {
    const { entries, losses } = lift(E({ id: 5 }), E({}), E({ id: 5 }), E({ id: "1" }), E({ id: "x" }), E({}));
    expect(entries.map((e) => e.id)).toEqual([5, 2, 3, "1", "x", 6]);
    expect(losses).toEqual([]);
  });

  test("step 3: position before_char/after_char adds @@position, not when the entry's decorators already place it, not when extensions.position is 4; a removed position with no line is dropped", () => {
    const { entries, losses } = lift(
      E({ id: 0, position: "after_char", content: "@@scan_depth 2\nText." }),
      E({ id: 1, position: "before_char", content: "@@depth 2\nText." }),
      E({ id: 2, position: "before_char", content: "@@end\nText." }),
      E({ id: 3, position: "after_char", extensions: { position: 4 } }),
      E({ id: 4, position: "before_char" }),
    );
    expect(entries.map((e) => e.content)).toEqual([
      "@@scan_depth 2\n@@position after_char\nText.",
      "@@depth 2\nText.",
      "@@depth 0\nText.",
      "@@depth 4\n@@role system\nText.",
      "@@position before_char\nText.",
    ]);
    expect(entries.every((e) => !("position" in e))).toBe(true);
    expect(losses).toEqual([
      { pointer: at(1, "position"), kind: "dropped", rule: "§13.4 step 3" },
      { pointer: at(2, "position"), kind: "dropped", rule: "§13.4 step 3" },
      { pointer: at(3, "position"), kind: "dropped", rule: "§13.4 step 3" },
    ]);
  });

  test("step 4: use_regex true with a counted key not of the form /pattern/flags becomes false, and each /pattern/flags key is reported changed", () => {
    const { entries, losses, report } = lift(
      E({ id: 0, use_regex: true, keys: ["/eel(s)?/i", "otter"] }),
      E({ id: 1, use_regex: true, keys: ["/dock/i"] }),
      E({ id: 2, use_regex: true, keys: ["/rope/i"], selective: false, secondary_keys: ["knot"] }),
      E({ id: 3, use_regex: true, keys: ["/sail/i"], selective: true, secondary_keys: ["/wind/i", "mast"] }),
    );
    expect(entries.map((e) => e.use_regex)).toEqual([false, true, true, false]);
    expect(entries[3]!.content).toBe("@@additional_keys /wind/i,mast\nText.");
    expect(losses).toEqual([
      { pointer: at(0, "keys/0"), kind: "changed", rule: "§13.4 step 4" },
      { pointer: at(2, "secondary_keys"), kind: "dropped", rule: "§13.4 step 5" },
      { pointer: at(3, "keys/0"), kind: "changed", rule: "§13.4 step 4" },
      { pointer: at(3, "secondary_keys/0"), kind: "changed", rule: "§13.4 step 4" },
    ]);
    expect(report.changes.filter((c) => c.step === "lorebook.use-regex").map((c) => c.specRef)).toEqual(["§13.4 step 4", "§13.4 step 4"]);
  });

  test("step 5: second keys become decorator lines chosen by extensions.selectiveLogic, merge into the author's @@exclude_keys, lose to the author's @@exclude_keys_all, and are dropped otherwise", () => {
    const sel = (logic: number | string | undefined, extra: JsonObject = {}) =>
      E({ selective: true, secondary_keys: ["rain", "hail"], extensions: logic === undefined ? {} : { selectiveLogic: logic }, ...extra });
    const { entries, losses, report } = lift(
      sel(undefined, { id: 0 }), sel(1, { id: 1 }), sel(2, { id: 2 }), sel(3, { id: 3 }), sel("1", { id: 4 }),
      sel(2, { id: 5, content: "@@exclude_keys calm, sun\nText." }),
      sel(1, { id: 6, content: "@@exclude_keys_all calm\nText." }),
      sel(3, { id: 7, content: "@@depth 2\n@@additional_keys thunder\nText." }),
      sel(0, { id: 8, selective: false }),
      E({ id: 9, selective: true, secondary_keys: " a\\b , c,d" }),
    );
    expect(entries.map((e) => e.content)).toEqual([
      "@@additional_keys rain,hail\nText.",
      "@@exclude_keys_all rain,hail\nText.",
      "@@exclude_keys rain,hail\nText.",
      "@@additional_keys rain\n@@additional_keys hail\nText.",
      "@@additional_keys rain,hail\nText.",
      "@@exclude_keys calm,sun,rain,hail\nText.",
      "@@exclude_keys_all calm\nText.",
      "@@depth 2\n@@additional_keys rain\n@@additional_keys hail\n@@additional_keys thunder\nText.",
      "Text.",
      "@@additional_keys a\\\\b,c,d\nText.",
    ]);
    expect(entries.every((e) => !("selective" in e) && !("secondary_keys" in e))).toBe(true);
    expect(losses).toEqual([
      { pointer: at(6, "secondary_keys"), kind: "dropped", rule: "§13.4 step 5" },
      { pointer: at(8, "secondary_keys"), kind: "dropped", rule: "§13.4 step 5" },
    ]);
    expect(new Set(report.changes.filter((c) => c.step === "lorebook.secondary-keys").map((c) => c.specRef))).toEqual(new Set(["§13.4 step 5"]));
  });

  test("step 6: SillyTavern's at-depth, probability (below 0 gives 0) and whole-word settings add @@depth/@@role, @@probability, @@match_*; the entry's own line wins and the setting is kept; settings with no V4 form are kept", () => {
    const { entries, losses, report } = lift(
      E({ id: 0, extensions: { position: 4, depth: 2.7, role: 1, useProbability: true, probability: 40, match_whole_words: false } }),
      E({ id: 1, extensions: { position: 4, depth: -3, role: 7 } }),
      E({ id: 2, extensions: { position: 4, depth: "deep", role: null } }),
      E({ id: 3, content: "@@role user\n@@probability 10\n@@match_full_word\nText.",
        extensions: { position: 4, depth: 5, role: 2, useProbability: true, probability: 50, match_whole_words: false } }),
      E({ id: 4, content: "@@position after_desc\nText.", extensions: { position: 4, depth: 5 } }),
      E({ id: 5, extensions: { position: 2, useProbability: true, probability: 100, delay: 2, exclude_recursion: true, prevent_recursion: true } }),
      E({ id: 6, extensions: { position: 7, useProbability: false, probability: 10, delay: 0, exclude_recursion: false, match_whole_words: null } }),
      E({ id: 7, extensions: { useProbability: true, probability: -5 } }),
      E({ id: 8, extensions: { useProbability: true, probability: -0.5 } }),
    );
    expect(entries.map((e) => e.content)).toEqual([
      "@@depth 2\n@@role user\n@@probability 40\n@@match_partial_word\nText.",
      "@@depth 0\nText.",
      "@@depth 4\n@@role system\nText.",
      "@@role user\n@@probability 10\n@@match_full_word\n@@depth 5\nText.",
      "@@position after_desc\nText.",
      "Text.",
      "Text.",
      "@@probability 0\nText.",
      "Text.",
    ]);
    // The settings stay in extensions, as every unknown key does.
    expect(entries[0]!.extensions).toEqual({ position: 4, depth: 2.7, role: 1, useProbability: true, probability: 40, match_whole_words: false });
    expect(losses).toEqual([
      { pointer: at(3, "extensions/match_whole_words"), kind: "kept", rule: "§13.4 step 6" },
      { pointer: at(3, "extensions/probability"), kind: "kept", rule: "§13.4 step 6" },
      { pointer: at(3, "extensions/role"), kind: "kept", rule: "§13.4 step 6" },
      { pointer: at(3, "extensions/useProbability"), kind: "kept", rule: "§13.4 step 6" },
      { pointer: at(4, "extensions/depth"), kind: "kept", rule: "§13.4 step 6" },
      { pointer: at(4, "extensions/position"), kind: "kept", rule: "§13.4 step 6" },
      { pointer: at(5, "extensions/delay"), kind: "kept", rule: "§13.4 step 6" },
      { pointer: at(5, "extensions/exclude_recursion"), kind: "kept", rule: "§13.4 step 6" },
      { pointer: at(5, "extensions/position"), kind: "kept", rule: "§13.4 step 6" },
      { pointer: at(5, "extensions/prevent_recursion"), kind: "kept", rule: "§13.4 step 6" },
      { pointer: at(6, "extensions/position"), kind: "kept", rule: "§13.4 step 6" },
    ]);
    // Mechanical changes (not judgements), naming step 6; the kept settings are only information.
    const st = report.changes.filter((c) => c.step === "lorebook.st-settings");
    expect(st.filter((c) => c.kind === "mechanical").map((c) => c.path)).toEqual([0, 1, 2, 3, 7].map((i) => `/data/character_book/entries/${i}/content`));
    expect(new Set(st.map((c) => `${c.kind} ${c.specRef}`))).toEqual(new Set(["mechanical §13.4 step 6", "info §13.4 step 6"]));
  });

  test("step 6: a SillyTavern probability below 0 gives @@probability 0; 0 to 99 are kept; a value that isn't a whole number adds nothing", () => {
    const { entries, losses } = lift(...[-5, 0, 99, -0.5].map((probability, id) => E({ id, extensions: { useProbability: true, probability } })));
    expect(entries.map((e) => e.content)).toEqual(["@@probability 0\nText.", "@@probability 0\nText.", "@@probability 99\nText.", "Text."]);
    expect(entries[0]!.extensions).toEqual({ useProbability: true, probability: -5 });
    expect(losses).toEqual([]);
  });

  test("§13.2 step 2 with step 4: a null entry and a null key are read as absent, silently; loss pointers index the original input", () => {
    const { entries, losses, report } = lift(
      null as unknown as JsonObject,
      E({ id: 1, use_regex: true, keys: [null, "otter", "/eel(s)?/i"] as unknown as string[] }),
    );
    expect(entries.map((e) => [e.id, e.keys, e.use_regex])).toEqual([[1, ["otter", "/eel(s)?/i"], false]]);
    expect(losses).toEqual([{ pointer: at(1, "keys/2"), kind: "changed", rule: "§13.4 step 4" }]);
    expect(report.changes.filter((c) => c.kind === "loss")).toEqual([]);
  });

  test("step 7: extensions.localizations becomes localizations with secondary_keys renamed additional_keys; under selectiveLogic 1, 2 or 3 a locale's secondary_keys are dropped", () => {
    const loc = { fr: { keys: ["lampe"], secondary_keys: ["huile"], content: "Huile." } };
    const { entries, losses } = lift(
      E({ id: 0, extensions: { selectiveLogic: 0, localizations: loc } }),
      E({ id: 1, extensions: { selectiveLogic: 1, localizations: loc } }),
      E({ id: 2, extensions: { selectiveLogic: 3, localizations: loc } }),
      E({ id: 3, extensions: { localizations: loc } }),
    );
    expect(entries.map((e) => e.localizations)).toEqual([
      { fr: { keys: ["lampe"], additional_keys: ["huile"], content: "Huile." } },
      { fr: { keys: ["lampe"], content: "Huile." } },
      { fr: { keys: ["lampe"], content: "Huile." } },
      { fr: { keys: ["lampe"], additional_keys: ["huile"], content: "Huile." } },
    ]);
    expect(entries.every((e) => !("localizations" in (e.extensions as JsonObject)))).toBe(true);
    expect(losses).toEqual([
      { pointer: at(1, "extensions/localizations/fr/secondary_keys"), kind: "dropped", rule: "§13.4 step 7" },
      { pointer: at(2, "extensions/localizations/fr/secondary_keys"), kind: "dropped", rule: "§13.4 step 7" },
    ]);
  });

  test("step 8: the @@ lines before the first other non-empty line are the run; empty lines before and between them go; what follows the last of them is kept as it was", () => {
    const { entries, losses } = lift(
      E({ id: 0, content: "\n@@depth 2\n\n@@role user\n\nText.\n@@not_a_decorator stays." }),
      E({ id: 1, content: "@@scan_depth 3\nText.", position: "after_char" }),
      E({ id: 2, content: "Text first.\n@@depth 2", position: "before_char" }),
      E({ id: 3, content: "@@depth 1\n" }),
      E({ id: 4, content: "@@depth 1" }),
      E({ id: 5, content: "", position: "after_char" }),
    );
    expect(entries.map((e) => e.content)).toEqual([
      "@@depth 2\n@@role user\n\nText.\n@@not_a_decorator stays.",
      "@@scan_depth 3\n@@position after_char\nText.",
      "@@position before_char\nText first.\n@@depth 2",
      // A run that ends with a line end is written without it (packages/CHOICES.md, "Decorators: Writing").
      "@@depth 1",
      "@@depth 1",
      "@@position after_char",
    ]);
    expect(losses).toEqual([]);
  });

  test("step 9: @@end becomes @@depth 0, the later of @@end and @@depth deciding; @@priority N is removed and N becomes priority", () => {
    const { entries, losses } = lift(
      E({ id: 0, content: "@@end\nText." }),
      E({ id: 1, content: "@@depth 3\n@@role user\n@@end\nText." }),
      E({ id: 2, content: "@@end\n@@depth 3\nText." }),
      E({ id: 3, content: "@@priority 7\nText." }),
      E({ id: 4, content: "@@priority 9\nText.", priority: 3 }),
      E({ id: 5, content: "@@priority 4\nText.", priority: 4 }),
    );
    expect(entries.map((e) => e.content)).toEqual([
      "@@depth 0\nText.", "@@depth 0\n@@role user\nText.", "@@depth 3\nText.", "Text.", "Text.", "Text.",
    ]);
    expect(entries.map((e) => e.priority)).toEqual([undefined, undefined, undefined, 7, 9, 4]);
    expect(losses).toEqual([{ pointer: at(4, "priority"), kind: "dropped", rule: "§13.4 step 9" }]);
  });
});

describe("entryIds (§13.4 step 2 for a whole book)", () => {
  test("the ids given on a mixed book are the ones the place-by-place search gave", () => {
    const ids = [undefined, 1, "a", 1, undefined, 5, null, "7", undefined, 3.5, "2", 2, undefined, true, 0];
    expect(entryIds(ids.map((id, place) => ({ id, place }))))
      .toEqual([3, undefined, undefined, 4, 6, undefined, 8, undefined, 9, 10, undefined, 11, 12, 13, undefined]);
  });
  test("16,000 id-less entries before 16,000 with ids 0…15999 lift in linear time", { timeout: 60_000 }, () => {
    const bookOf = (n: number) => {
      const entries = Array.from({ length: 2 * n }, (_, i) => (i < n ? { keys: ["k"], content: "x" } : { id: i - n, keys: ["k"], content: "x" }));
      return { spec: "lorebook_v3", spec_version: "3.0", data: { entries } };
    };
    const books = new Map([4000, 16000].map((n) => [n, bookOf(n)]));
    let doc: JsonObject = {};
    // The search from each place is quadratic: about 6–7 s at 16,000; linear, about 0.15–0.3 s. 4,000 against 16,000
    // is the check (phase 19 final fix wave: a bare 3 s bound came within 2 times of failing at a load of 5 to 12).
    expectCostGrowth("liftJson", (n) => { doc = liftJson(books.get(n)!, { extras: false }).doc; }, 4000);
    const n = 16000;
    const out = (doc.data as JsonObject).entries as JsonObject[];
    expect(out.slice(0, 3).map((e) => e.id)).toEqual([16000, 16001, 16002]);
    expect(out[n - 1]!.id).toBe(31999);
    expect(out[n]!.id).toBe(0);
  });
});
