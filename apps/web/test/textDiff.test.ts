import { describe, expect, test } from "vitest";
import fc from "fast-check";
import { tokenize, wordDiff } from "../src/panels/textDiff.ts";

const join = (parts: ReturnType<typeof wordDiff>, kinds: string[]) => parts.filter((p) => kinds.includes(p.kind)).map((p) => p.text).join("");

describe("wordDiff", () => {
  test("tokens are words and the whitespace between them", () => {
    expect(tokenize("a  b\nc")).toEqual(["a", "  ", "b", "\n", "c"]);
    expect(tokenize("")).toEqual([]);
  });

  test("equal texts are one unchanged part", () => {
    expect(wordDiff("same text", "same text")).toEqual([{ kind: "same", text: "same text" }]);
    expect(wordDiff("", "")).toEqual([]);
  });

  test("a replaced word is a deletion then an insertion", () => {
    expect(wordDiff("the cat sat", "the dog sat")).toEqual([
      { kind: "same", text: "the " }, { kind: "del", text: "cat" }, { kind: "ins", text: "dog" }, { kind: "same", text: " sat" },
    ]);
  });

  test("insertions and deletions", () => {
    expect(wordDiff("a c", "a b c")).toEqual([{ kind: "same", text: "a " }, { kind: "ins", text: "b " }, { kind: "same", text: "c" }]);
    expect(wordDiff("a b c", "a c")).toEqual([{ kind: "same", text: "a " }, { kind: "del", text: "b " }, { kind: "same", text: "c" }]);
    expect(wordDiff("", "new")).toEqual([{ kind: "ins", text: "new" }]);
    expect(wordDiff("old", "")).toEqual([{ kind: "del", text: "old" }]);
  });

  test("past the size limit the middle is one deletion and one insertion", () => {
    expect(wordDiff("x a b y", "x c d y", 1)).toEqual([
      { kind: "same", text: "x " }, { kind: "del", text: "a b" }, { kind: "ins", text: "c d" }, { kind: "same", text: " y" },
    ]);
  });

  test("property: same+del rebuilds a, same+ins rebuilds b", () => {
    const text = fc.array(fc.constantFrom("a", "b", "c", " ", "\n", "dd"), { maxLength: 30 }).map((xs) => xs.join(""));
    fc.assert(fc.property(text, text, (a, b) => {
      const parts = wordDiff(a, b);
      expect(join(parts, ["same", "del"])).toBe(a);
      expect(join(parts, ["same", "ins"])).toBe(b);
    }));
  });
});
