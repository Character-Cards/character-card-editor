import { describe, expect, test } from "vitest";
import fc from "fast-check";
import {
  decoratorName, decoratorValue, gatherV3, joinContent, joinList, splitList, splitV4, withoutDecorators,
} from "../src/decorators.ts";

describe("gatherV3 + joinContent (§13.4 step 8: what follows the run is kept as it was)", () => {
  test.each([[" "], ["\n\t"], ["  \n  "]])("whitespace-only content %j with no decorators is kept whole (every V3 entry, Voxta, Agnai and RisuAI alike)", (content) => {
    expect(gatherV3(content)).toEqual({ run: [], body: content });
  });
  const roundTrip = (content: string) => {
    const { run, body } = gatherV3(content);
    return joinContent(run, body);
  };
  test.each([
    ["@@depth 2\n\n@@role system\nText\n@@scan_depth 3", "@@depth 2\n@@role system\nText\n@@scan_depth 3"],
    ["\n\n@@activate\n@@@dont_activate\n  \nbody  ", "@@activate\n@@@dont_activate\n  \nbody  "],
    // packages/CHOICES.md, "Content": only a run line's final \r is removed; a line of spaces is text.
    ["@@depth 1   \r\nbody", "@@depth 1   \nbody"],
    ["@@depth 1\n   \n@@role user\nbody", "@@depth 1\n   \n@@role user\nbody"],
    ["@@depth \r\n\r\n@@role user\r\nbody", "@@depth\n@@role user\nbody"],
    ["@@depth 3", "@@depth 3"],
    // A run that ends with a line end is written without it ("Decorators: Writing").
    ["@@depth 3\n", "@@depth 3"],
    ["@@depth 3\n\nText", "@@depth 3\n\nText"],
    ["plain text", "plain text"],
    ["x\n@@depth 2", "x\n@@depth 2"],
  ])("%j", (input, expected) => expect(roundTrip(input)).toBe(expected));
});

describe("splitV4 (§9.1)", () => {
  test("only the unbroken run at the very start", () => {
    expect(splitV4("@@depth 2\n\n@@role system\nText")).toEqual({ run: ["@@depth 2"], body: "@@role system\nText" });
    expect(splitV4("Text\n@@depth 2")).toEqual({ run: [], body: "Text\n@@depth 2" });
  });
});

test("withoutDecorators", () => {
  expect(withoutDecorators("@@depth 1\n\n<BOT> voit")).toBe("<BOT> voit");
  expect(withoutDecorators("no run\n@@depth 1")).toBe("no run\n@@depth 1");
});

test("decorator lines", () => {
  expect(decoratorName("@@additional_keys a,b")).toBe("additional_keys");
  expect(decoratorValue("@@additional_keys a,b")).toBe("a,b");
  expect(decoratorName("@@activate")).toBe("activate");
  expect(decoratorValue("@@activate")).toBeUndefined();
  expect(decoratorName("@@@dont_activate")).toBeNull();
  expect(decoratorName("@@Bad")).toBeNull();
});

describe("lists", () => {
  test("escapes", () => {
    expect(splitList("a, b\\, c ,d\\\\")).toEqual(["a", "b, c", "d\\"]);
    expect(joinList(["tower, old", "back\\slash"])).toBe("tower\\, old,back\\\\slash");
  });
  test("round trip", () => {
    fc.assert(
      fc.property(fc.array(fc.string().map((s) => s.trim()).filter((s) => s !== "")), (items) => {
        expect(splitList(joinList(items))).toEqual(items);
      }),
    );
  });
});
