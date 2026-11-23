import { describe, expect, test } from "vitest";
import fc from "fast-check";
import { basename, extname } from "node:path";
import { outputName } from "../src/names.ts";

describe("outputName", () => {
  test.each([
    ["kaylee.png", "card", "png", "kaylee.v4.png"],
    ["x.card.json", "card", "charx", "x.card.v4.charx"],
    ["/a/b/kaylee.png", "card", "png", "kaylee.v4.png"],
    ["anim.apng", "card", "png", "anim.v4.png"],
    ["world.json", "lorebook", "json", "world.v4.json"],
    ["world.png", "lorebook", "png", "world.v4.json"],
    ["noext", "card", "json", "noext.v4.json"],
    [".hidden", "card", "json", ".hidden.v4.json"],
    ["a.", "card", "json", "a.v4.json"],
  ] as const)("%s (%s, %s) → %s", (name, kind, format, expected) => {
    expect(outputName(name, kind, format)).toBe(expected);
  });
  test("the base is Node's basename(name, extname(name)), as the CLI had it", () => {
    fc.assert(
      fc.property(fc.string({ unit: fc.constantFrom("a", ".", "/", "b", " ") , maxLength: 8 }), (name) => {
        const last = name.slice(name.lastIndexOf("/") + 1);
        fc.pre(last !== "" && name.slice(-1) !== "/");
        expect(outputName(name, "card", "png")).toBe(`${basename(name, extname(name))}.v4.png`);
      }),
      { numRuns: 2000 },
    );
  });
});
