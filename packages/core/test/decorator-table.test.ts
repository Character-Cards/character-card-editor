import { describe, expect, test } from "vitest";
import {
  argProblem, EXCLUSIVE_PAIRS, FORCING_ORDER, isKnownDecorator, KNOWN_DECORATORS, knownDecorator, OPEN_ENUMS,
  PLACEMENT_ORDER, REPEATABLE,
} from "../src/decorator-table.ts";

/** Every decorator of V4 §9.3, in the order of its three tables. */
const SPEC_9_3 = [
  "activate", "dont_activate", "activate_only_after", "activate_only_every", "keep_activate_after_match",
  "dont_activate_after_match", "is_greeting", "is_user_icon", "additional_keys", "exclude_keys", "scan_depth",
  "instruct_scan_depth", "exclude_keys_all", "match_full_word", "match_partial_word", "probability", "recursive",
  "unrecursive", "no_recursive_search",
  "position", "depth", "reverse_depth", "instruct_depth", "reverse_instruct_depth", "role",
  "ignore_on_max_context", "disable_ui_prompt",
];

/** For each decorator: argument lists (as parseRun gives them) that are valid, and ones that are not. */
const SAMPLES: Record<string, { ok: string[][]; bad: string[][] }> = {
  activate: { ok: [[]], bad: [["1"]] },
  dont_activate: { ok: [[]], bad: [["true"]] },
  activate_only_after: { ok: [["4"]], bad: [[], ["four"], ["1.5"]] },
  activate_only_every: { ok: [["2"]], bad: [[], ["x"]] },
  keep_activate_after_match: { ok: [[]], bad: [["x"]] },
  dont_activate_after_match: { ok: [[]], bad: [["x"]] },
  is_greeting: { ok: [["0"], ["3"]], bad: [[], ["first"]] },
  is_user_icon: { ok: [["happy face"]], bad: [[], [" "]] },
  additional_keys: { ok: [["castle"], ["castle", "old, tower"]], bad: [[]] },
  exclude_keys: { ok: [["dream"], ["a", "b", ""], ["", "k"]], bad: [[], [""], ["", " "]] },
  scan_depth: { ok: [["3"]], bad: [["deep"]] },
  instruct_scan_depth: { ok: [["200"]], bad: [[]] },
  exclude_keys_all: { ok: [["a", "b"]], bad: [[]] },
  match_full_word: { ok: [[]], bad: [["yes"]] },
  match_partial_word: { ok: [[]], bad: [["yes"]] },
  probability: { ok: [["0"], ["100"], ["150"], ["-5"]], bad: [[], ["50%"]] },
  recursive: { ok: [[]], bad: [["1"]] },
  unrecursive: { ok: [[]], bad: [["1"]] },
  no_recursive_search: { ok: [[]], bad: [["1"]] },
  position: { ok: [["before_char"], ["scenario"], ["myapp_footer"]], bad: [[], [""]] },
  depth: { ok: [["0"], ["4"], ["-1"], [" 2 "]], bad: [[], ["2.5"], ["two"]] },
  reverse_depth: { ok: [["1"]], bad: [["x"]] },
  instruct_depth: { ok: [["100"]], bad: [["x"]] },
  reverse_instruct_depth: { ok: [["100"]], bad: [["x"]] },
  role: { ok: [["system"], ["user"], ["assistant"]], bad: [[], ["narrator"], ["System"]] },
  ignore_on_max_context: { ok: [[]], bad: [["1"]] },
  disable_ui_prompt: { ok: [["system_prompt"], ["post_history_instructions"], ["myapp_prompt"]], bad: [[]] },
};

describe("the known-decorator table (V4 §9.3)", () => {
  test("holds every decorator of §9.3, once each", () => {
    expect(KNOWN_DECORATORS.map((d) => d.name)).toEqual(SPEC_9_3);
  });
  test("shapes, values and groups", () => {
    const shape = Object.fromEntries(KNOWN_DECORATORS.map((d) => [d.name, d.shape]));
    expect(shape).toEqual({
      activate: "none", dont_activate: "none", activate_only_after: "int", activate_only_every: "int",
      keep_activate_after_match: "none", dont_activate_after_match: "none", is_greeting: "int", is_user_icon: "text",
      additional_keys: "list", exclude_keys: "list", scan_depth: "int", instruct_scan_depth: "int",
      exclude_keys_all: "list", match_full_word: "none", match_partial_word: "none", probability: "int",
      recursive: "none", unrecursive: "none", no_recursive_search: "none", position: "enum", depth: "int",
      reverse_depth: "int", instruct_depth: "int", reverse_instruct_depth: "int", role: "enum",
      ignore_on_max_context: "none", disable_ui_prompt: "enum",
    });
    expect(knownDecorator("position")?.values).toEqual(["before_char", "after_char", "before_desc", "after_desc", "personality", "scenario"]);
    expect(knownDecorator("role")?.values).toEqual(["system", "user", "assistant"]);
    expect(knownDecorator("disable_ui_prompt")?.values).toEqual(["system_prompt", "post_history_instructions"]);
    const group = (g: string) => KNOWN_DECORATORS.filter((d) => d.group === g).map((d) => d.name);
    expect(group("forcing")).toEqual(["activate", "dont_activate", "keep_activate_after_match", "dont_activate_after_match"]);
    expect(group("placement")).toEqual(["position", "depth", "reverse_depth", "instruct_depth", "reverse_instruct_depth", "role"]);
    expect(group("recursion")).toEqual(["recursive", "unrecursive", "no_recursive_search"]);
    expect(group("matching")).toEqual(["match_full_word", "match_partial_word"]);
    expect(group("keys")).toEqual(["additional_keys", "exclude_keys", "exclude_keys_all"]);
    for (const d of KNOWN_DECORATORS) {
      expect(d.specRef).toMatch(/^§9\.3/);
      expect(d.values !== undefined).toBe(d.shape === "enum");
    }
  });
  test("order rules", () => {
    expect(FORCING_ORDER).toEqual(["activate", "dont_activate", "dont_activate_after_match", "keep_activate_after_match"]);
    expect(PLACEMENT_ORDER).toEqual([["position"], ["depth", "instruct_depth"], ["reverse_depth", "reverse_instruct_depth"]]);
    expect(REPEATABLE).toEqual(["additional_keys"]);
    expect(OPEN_ENUMS).toEqual(["position", "disable_ui_prompt"]);
    expect(EXCLUSIVE_PAIRS).toEqual([["match_full_word", "match_partial_word"], ["recursive", "unrecursive"]]);
  });
  test("lookups", () => {
    expect(knownDecorator("depth")?.shape).toBe("int");
    expect(knownDecorator("myapp_delay")).toBeUndefined();
    expect(isKnownDecorator("role")).toBe(true);
    expect(isKnownDecorator("end")).toBe(false);
  });
  test("every decorator has samples", () => expect(Object.keys(SAMPLES).sort()).toEqual([...SPEC_9_3].sort()));
  for (const name of SPEC_9_3) {
    test(`argument shape of @@${name}`, () => {
      const d = knownDecorator(name)!;
      for (const args of SAMPLES[name]!.ok) expect(argProblem(d, args), JSON.stringify(args)).toBeUndefined();
      for (const args of SAMPLES[name]!.bad) expect(argProblem(d, args), JSON.stringify(args)).toMatch(new RegExp(`^@@${name} takes`));
    });
  }
});
