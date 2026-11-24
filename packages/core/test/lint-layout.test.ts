import { describe, expect, test } from "vitest";
import { quickFix, RULES } from "../src/validate/index.ts";
import type { JsonObject } from "../src/json.ts";
import { book, card, entry, found, withEntries } from "./helpers/lint.ts";

const severity = (id: string) => RULES.find((r) => r.id === id)!.maxSeverity;

describe("entry-never-triggers (warning)", () => {
  const ID = "entry-never-triggers";
  test("an enabled entry with no keys and not constant", () => {
    expect(severity(ID)).toBe("warning");
    const doc = withEntries(entry({ id: "a", name: "The Keep", keys: [" ", ""], content: "A keep." }));
    expect(found(doc, ID)).toEqual([{ rule: ID, severity: "warning", path: "/data/character_book/entries/0",
      message: "This entry has no keys and isn't constant, so it never comes into the chat." }]);
    expect(quickFix(doc, "card", found(doc, ID)[0]!)).toEqual([{ op: "replace", path: "/data/character_book/entries/0/keys", value: ["The Keep"] }]);
  });
  test("comment when there is no name; neither → no fix", () => {
    const withComment = withEntries(entry({ id: "a", comment: "Old mill", content: "x" }));
    expect(quickFix(withComment, "card", found(withComment, ID)[0]!)).toEqual([{ op: "replace", path: "/data/character_book/entries/0/keys", value: ["Old mill"] }]);
    const bare = withEntries(entry({ id: "a", content: "x" }));
    expect(quickFix(bare, "card", found(bare, ID)[0]!)).toBeUndefined();
  });
  test("quiet: keys, constant, disabled, @@activate, @@additional_keys, vectorized", () => {
    for (const e of [
      entry({ id: "a", keys: ["k"] }), entry({ id: "b", constant: true }), entry({ id: "c", enabled: false }),
      entry({ id: "d", content: "@@activate\nx" }), entry({ id: "e", content: "@@additional_keys mill\nx" }),
      entry({ id: "f", extensions: { vectorized: true } }),
    ]) expect(found(withEntries(e), ID), JSON.stringify(e)).toEqual([]);
    expect(found(book(entry({ id: "g" })), ID, "lorebook")).toHaveLength(1);
  });
});

describe("entry-key-too-common (warning)", () => {
  const ID = "entry-key-too-common";
  test("common words and one-character Latin, digit or symbol keys (other two-character keys are quiet); one diagnostic per key", () => {
    expect(severity(ID)).toBe("warning");
    const doc = withEntries(entry({ id: "a", keys: ["I", "it", "%", "69", "The", "Ann", "城", "성곽", "castle", "x", "of", "PC", "tv", "PE", "Jo", "VF"] }));
    expect(found(doc, ID).map((d) => [d.path, d.message])).toEqual([
      ["/data/character_book/entries/0/keys/0", "The key \"I\" matches almost every message, so this entry comes in nearly all the time."],
      ["/data/character_book/entries/0/keys/1", "The key \"it\" matches almost every message, so this entry comes in nearly all the time."],
      ["/data/character_book/entries/0/keys/2", "The key \"%\" matches almost every message, so this entry comes in nearly all the time."],
      ["/data/character_book/entries/0/keys/4", "The key \"The\" matches almost every message, so this entry comes in nearly all the time."],
      ["/data/character_book/entries/0/keys/9", "The key \"x\" matches almost every message, so this entry comes in nearly all the time."],
      ["/data/character_book/entries/0/keys/10", "The key \"of\" matches almost every message, so this entry comes in nearly all the time."],
    ]);
  });

  test("one-emoji keys are not reported; other one-character symbols still are", () => {
    const doc = withEntries(entry({ id: "a", keys: ["💟", "❌", "+", "$", "="] }));
    expect(found(doc, ID).map((d) => d.path)).toEqual([
      "/data/character_book/entries/0/keys/2", "/data/character_book/entries/0/keys/3", "/data/character_book/entries/0/keys/4",
    ]);
  });
  test("quiet: regex entries, disabled and constant entries", () => {
    for (const e of [entry({ id: "a", keys: ["it"], use_regex: true }), entry({ id: "b", keys: ["it"], enabled: false }), entry({ id: "c", keys: ["it"], constant: true })]) {
      expect(found(withEntries(e), ID)).toEqual([]);
    }
  });
});

describe("examples-without-start (info)", () => {
  const ID = "examples-without-start";
  test("text with no <START> line; the fix puts one on top", () => {
    expect(severity(ID)).toBe("info");
    const doc = card({ mes_example: "{{char}}: Hello." });
    expect(found(doc, ID)).toEqual([{ rule: ID, severity: "info", path: "/data/mes_example",
      message: "SillyTavern reads example dialogue as blocks that each begin with <START>; this has none, so it's read as one block." }]);
    expect(quickFix(doc, "card", found(doc, ID)[0]!)).toEqual([{ op: "replace", path: "/data/mes_example", value: "<START>\n{{char}}: Hello." }]);
  });
  test("quiet: blank, <START> in any case, not a string", () => {
    for (const v of ["", "  \n", "<start>\n{{char}}: Hi", "intro\n  <START>  \nx", "a <START>{{user}}: hi", "<<START>>\nhi", 7]) expect(found(card({ mes_example: v }), ID)).toEqual([]);
  });
});

describe("greeting-empty (info)", () => {
  const ID = "greeting-empty";
  test("no first message and no alternate greeting", () => {
    expect(severity(ID)).toBe("info");
    expect(found(card({ first_mes: "  ", alternate_greetings: ["", " "] }), ID)).toEqual([{ rule: ID, severity: "info",
      path: "/data/first_mes", message: "The chat starts with no message from the character." }]);
    expect(found(card({ first_mes: "", alternate_greetings: ["Hi."] }), ID)).toEqual([]);
    expect(found(card({ first_mes: "Hi." }), ID)).toEqual([]);
    expect(found(book(), ID, "lorebook")).toEqual([]);
  });
});

describe("entry-empty (info)", () => {
  const ID = "entry-empty";
  test("no text after the decorator run", () => {
    expect(severity(ID)).toBe("info");
    const doc = withEntries(entry({ id: "a", keys: ["k"], content: "@@depth 2\n\n  " }), entry({ id: "b", keys: ["k"], content: "x" }), entry({ id: "c", keys: ["k"], content: "", enabled: false }));
    expect(found(doc, ID)).toEqual([{ rule: ID, severity: "info", path: "/data/character_book/entries/0/content", message: "This entry adds no text when it fires." }]);
  });
});

test("the six phase 9 rules on a 20,000-entry lorebook finish under 1,500 ms", () => {
  const entries: JsonObject[] = Array.from({ length: 20_000 }, (_, i) => entry({ id: `e${i}`, keys: [`key ${i}`, "it"], content: `{{User}} meets {char} ${i}` }));
  const doc = withEntries(...entries);
  const ids = ["macro-spelling", "entry-never-triggers", "entry-key-too-common", "examples-without-start", "greeting-empty", "entry-empty"];
  const start = performance.now();
  for (const id of ids) RULES.find((r) => r.id === id)!.check(doc, "card", {});
  expect(performance.now() - start).toBeLessThan(1500);
});
